#!/usr/bin/env node
/**
 * check-inventory.mjs: proves no legacy file or command was lost since the pre-spine freeze.
 *
 * What this is: a set comparison between the legacy baseline and this working tree. It reads two lists: the
 *   frozen 202-row docs/3-reference/PRE-SPINE-INVENTORY.md, and docs/3-reference/BASELINE-TREE.json, which is every
 *   path git holds at the baseline commit, with a disposition for each file that left its old path.
 * Why it exists: "we kept everything" is a claim until a script names every row it can still see.
 * How to use it: node scripts/check-inventory.mjs [--root .]. After a file leaves its old path, add its row to the
 *   dispositions in BASELINE-TREE.json, then run with --refresh-baseline to re-read the file list from git.
 * Next step: restore the first missing file it prints, or move the row into a dated retirement note.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const INVENTORY = path.join("docs", "3-reference", "PRE-SPINE-INVENTORY.md");
const MOVE_MAP = path.join("docs", "3-reference", "SCHEMA-MOVE-MAP.json");
const BASELINE_TREE = path.join("docs", "3-reference", "BASELINE-TREE.json");
const DOC_KEYS = new Set(["description", "$id", "title", "$comment"]);

/**
 * The validation meaning of a JSON schema as a sha256: every keyword that changes what passes, with prose
 * (description, title, $id, $comment) removed and keys sorted. A field named "description" under properties is kept.
 */
export function schemaSemantics(schema) {
  const strip = (value, inProps) => {
    if (Array.isArray(value)) return value.map((item) => strip(item, false));
    if (!value || typeof value !== "object") return value;
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (!inProps && DOC_KEYS.has(key)) continue;
      out[key] = strip(value[key], !inProps && ["properties", "patternProperties", "$defs", "definitions"].includes(key));
    }
    return out;
  };
  return crypto.createHash("sha256").update(JSON.stringify(strip(schema, false))).digest("hex");
}

/** git output for a repo, or null when git or the object is not there. */
function gitOut(root, args) {
  try {
    return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 26 });
  } catch {
    return null;
  }
}

/** Problems with the baseline tree: a lost path, a bad disposition, a misrouted move, or a list that disagrees with git. */
export function baselineProblems(root) {
  const file = path.join(root, BASELINE_TREE);
  if (!fs.existsSync(file)) return { problems: [`${BASELINE_TREE} is missing, so the baseline file set cannot be compared. Fix: restore it.`], notes: [] };
  const tree = JSON.parse(fs.readFileSync(file, "utf8"));
  const problems = [];
  const notes = [];
  const paths = tree.paths || {};
  const dispositions = tree.dispositions || {};
  if (Object.keys(paths).length !== tree.count) problems.push(`${BASELINE_TREE} says ${tree.count} paths but lists ${Object.keys(paths).length}. Fix: regenerate it from git.`);
  // When git holds the baseline commit, the list must be exactly what git says. A hand-edited list fails here.
  const listing = gitOut(root, ["ls-tree", "-r", tree.commit]);
  if (listing === null) notes.push(`baseline commit ${String(tree.commit).slice(0, 8)} is not in this clone, so the list was not re-read from git`);
  else {
    const fromGit = {};
    for (const line of listing.trim().split("\n")) {
      const [meta, rel] = line.split("\t");
      fromGit[rel] = meta.split(" ")[2];
    }
    for (const [rel, blob] of Object.entries(fromGit)) if (paths[rel] !== blob) problems.push(`${rel} is in baseline ${tree.commit.slice(0, 8)} as blob ${blob.slice(0, 12)}, but ${BASELINE_TREE} records ${paths[rel] ? paths[rel].slice(0, 12) : "nothing"}. Fix: regenerate the list from git; never edit it by hand.`);
    for (const rel of Object.keys(paths)) if (!(rel in fromGit)) problems.push(`${rel} is listed in ${BASELINE_TREE} but is not in baseline ${tree.commit.slice(0, 8)}. Fix: regenerate the list from git.`);
    const pkg = gitOut(root, ["show", `${tree.commit}:package.json`]);
    if (pkg !== null && JSON.stringify(Object.keys(JSON.parse(pkg).scripts || {})) !== JSON.stringify(tree.npm)) problems.push(`the npm command list in ${BASELINE_TREE} is not the baseline package.json's. Fix: regenerate it from git.`);
  }
  let moved = 0;
  let retired = 0;
  for (const rel of Object.keys(paths)) {
    if (fs.existsSync(path.join(root, rel))) continue;
    const row = dispositions[rel];
    if (!row) {
      problems.push(`${rel} was in the baseline but is gone, and ${BASELINE_TREE} gives it no disposition. Fix: restore it, or record where it moved or why it was retired.`);
      continue;
    }
    if (row.kind === "moved") {
      if (!row.to || !fs.existsSync(path.join(root, row.to))) {
        problems.push(`${rel} is recorded as moved to ${row.to || "nowhere"}, but that file does not exist. Fix: restore the file or correct the target.`);
        continue;
      }
      if (row.semantic) {
        let actual = "";
        try {
          actual = schemaSemantics(JSON.parse(fs.readFileSync(path.join(root, row.to), "utf8")));
        } catch (error) {
          actual = `unreadable (${error.message})`;
        }
        if (actual !== row.semantic) problems.push(`${rel} is recorded as moved to ${row.to}, but that schema no longer validates the same way (meaning ${actual.slice(0, 12)}, baseline ${row.semantic.slice(0, 12)}). A move must not change what passes. Fix: point the move at the right file, or restore the schema's rules.`);
      }
      moved += 1;
    } else if (row.kind === "retired") {
      const missing = ["reason", "role", "date", "evidence"].filter((key) => !row[key]);
      if (missing.length) problems.push(`${rel} is retired without ${missing.join(", ")}. Fix: a retirement names its reason, accountable role, date and a git pointer.`);
      const match = String(row.evidence || "").match(/^git:([0-9a-f]{7,40}):(.+)$/);
      if (!match) problems.push(`${rel} is retired, but its evidence "${row.evidence}" is not a git:<commit>:<path> pointer. Fix: point at the commit that still holds the file.`);
      else {
        const blob = gitOut(root, ["rev-parse", `${match[1]}:${match[2]}`]);
        if (blob === null && listing !== null) problems.push(`${rel} is retired with pointer ${row.evidence}, but git cannot find that file at that commit. Fix: point at a commit and path that hold the baseline file.`);
        else if (blob !== null && blob.trim() !== paths[rel]) problems.push(`${rel} is retired with pointer ${row.evidence}, but git holds blob ${blob.trim().slice(0, 12)} there, not the baseline blob ${String(paths[rel]).slice(0, 12)}. Fix: point at the baseline file.`);
      }
      retired += 1;
    } else problems.push(`${rel} has disposition kind "${row.kind}". Fix: use moved or retired.`);
  }
  for (const rel of Object.keys(dispositions)) if (!(rel in paths)) problems.push(`${BASELINE_TREE} gives a disposition for ${rel}, which is not a baseline path. Fix: remove the row.`);
  return { problems, notes, count: Object.keys(paths).length, moved, retired, npm: tree.npm || [] };
}

function parseArgs(argv) {
  let root = process.cwd();
  let refresh = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") root = path.resolve(argv[++i] || ".");
    else if (argv[i] === "--refresh-baseline") refresh = true;
    else throw new Error(`unknown argument ${argv[i]}. Fix: use --root <dir> or --refresh-baseline.`);
  }
  return { root, refresh };
}

/**
 * Rewrites the file list and npm list in BASELINE-TREE.json from git, keeping the dispositions people wrote. A moved
 * schema gets its meaning hash from the baseline blob, so a later edit to the moved file cannot rewrite its own proof.
 */
export function refreshBaseline(root) {
  const file = path.join(root, BASELINE_TREE);
  const tree = JSON.parse(fs.readFileSync(file, "utf8"));
  const listing = gitOut(root, ["ls-tree", "-r", tree.commit]);
  if (listing === null) throw new Error(`git does not have baseline commit ${tree.commit}, so the list cannot be re-read. Fix: fetch that commit first.`);
  const paths = {};
  for (const line of listing.trim().split("\n")) {
    const [meta, rel] = line.split("\t");
    paths[rel] = meta.split(" ")[2];
  }
  const npm = Object.keys(JSON.parse(gitOut(root, ["show", `${tree.commit}:package.json`])).scripts || {});
  const dispositions = tree.dispositions || {};
  for (const [rel, row] of Object.entries(dispositions)) {
    if (row.kind === "moved" && rel.endsWith(".schema.json")) row.semantic = schemaSemantics(JSON.parse(gitOut(root, ["show", `${tree.commit}:${rel}`])));
  }
  const gone = Object.keys(paths).filter((rel) => !fs.existsSync(path.join(root, rel)) && !dispositions[rel]);
  if (gone.length) throw new Error(`${gone.length} baseline file(s) are gone with no disposition: ${gone.slice(0, 5).join(", ")}. Fix: add a moved or retired row for each to ${BASELINE_TREE}, then run this again.`);
  const out = { _about: tree._about, commit: tree.commit, count: Object.keys(paths).length, npm, paths, dispositions };
  fs.writeFileSync(file, `${JSON.stringify(out, null, 1)}\n`);
  return out;
}

/** Rows look like: | `path` | hash | state | under the "## Files" heading. */
export function inventoryRows(text) {
  const files = [];
  const commands = [];
  let section = "";
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) section = line.slice(3).trim();
    if (section.startsWith("npm commands")) {
      const match = line.match(/^- `([^`]+)`/);
      if (match) commands.push(match[1]);
    }
    if (section.startsWith("Files")) {
      const match = line.match(/^\| `([^`]+)` \|/);
      if (match) files.push(match[1]);
    }
  }
  return { files, commands };
}

function main() {
  const { root, refresh } = parseArgs(process.argv.slice(2));
  if (refresh) {
    const out = refreshBaseline(root);
    console.log(`check-inventory: rewrote ${BASELINE_TREE} from git (${out.count} paths, ${out.npm.length} npm commands, ${Object.keys(out.dispositions).length} dispositions)`);
    return;
  }
  const file = path.join(root, INVENTORY);
  if (!fs.existsSync(file)) {
    console.error(`check-inventory: ${INVENTORY} is missing, so nothing can be compared. Fix: restore the frozen inventory.`);
    process.exit(1);
  }
  const { files, commands } = inventoryRows(fs.readFileSync(file, "utf8"));
  const moves = fs.existsSync(path.join(root, MOVE_MAP)) ? JSON.parse(fs.readFileSync(path.join(root, MOVE_MAP), "utf8")).moves || [] : [];
  const movedTo = new Map(moves.map((row) => [row.from, row.to]));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const problems = [];
  let moved = 0;
  for (const rel of files) {
    if (fs.existsSync(path.join(root, rel))) continue;
    const to = movedTo.get(rel);
    if (to && fs.existsSync(path.join(root, to))) { moved += 1; continue; }
    problems.push(`${rel} is in the frozen inventory but is gone. Fix: restore it, or record the move in ${MOVE_MAP}.`);
  }
  for (const name of commands) if (!(name in (pkg.scripts || {}))) problems.push(`npm script "${name}" is in the frozen inventory but package.json no longer has it. Fix: restore the command.`);
  for (const rel of files) {
    if (!rel.endsWith(".mjs")) continue;
    if (!fs.existsSync(path.join(root, rel))) continue;
    try {
      execFileSync(process.execPath, ["--check", path.join(root, rel)], { stdio: ["ignore", "ignore", "pipe"] });
    } catch (error) {
      problems.push(`${rel} no longer parses: ${String(error.stderr || "").trim().split("\n")[0]}. Fix: correct the syntax.`);
    }
  }
  const baseline = baselineProblems(root);
  problems.push(...baseline.problems);
  for (const name of baseline.npm || []) if (!(name in (pkg.scripts || {}))) problems.push(`npm script "${name}" is in the baseline commit but package.json no longer has it. Fix: restore the command.`);
  if (problems.length) {
    for (const problem of problems) console.error(`check-inventory: ${problem}`);
    process.exit(1);
  }
  const note = baseline.notes.length ? `; ${baseline.notes.join("; ")}` : "";
  console.log(`check-inventory: pass (${files.length} files, ${moved} moved with a recorded target, ${commands.length} npm commands still present; baseline tree ${baseline.count} paths, ${baseline.moved} moved, ${baseline.retired} retired, ${baseline.npm.length} npm commands${note})`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`check-inventory: ${error.message}`);
    process.exit(error.exitCode || 1);
  }
}

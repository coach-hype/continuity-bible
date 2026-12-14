#!/usr/bin/env node
/**
 * check-generated.mjs: the gate that compares each generated file with a fresh build of it.
 *
 * What this is: the gate that checks every generated file still equals the build that generated it now.
 * Why it exists: a page made by a script can be edited by hand. It then says one thing and the script says another,
 *   and nothing fails. One list of files and the commands that write them closes that hole.
 * How to use it: node scripts/check-generated.mjs [--check] [--resolve-merge] [--root <dir>] [--config <file>].
 *   The list is scripts/generated.config.json. --check is the default. --resolve-merge rebuilds and keeps the new
 *   bytes, which is the one move after a merge that touched a generated file.
 * Next step: run --resolve-merge, then commit the rebuilt files with the change that caused them.
 *
 * Terms, each with its concept page in the continuity bible:
 *   gate: docs/4-explanation/concepts/GATE.md
 *   stale docs (why a generated page is checked): docs/4-explanation/concepts/STALE-DOCS.md
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CONFIG = path.join("scripts", "generated.config.json");
const SCHEMA = "continuity/generated@1";

const sha256 = (buffer) => crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 16);

/** The config, read from disk. A missing schema line is a failure, not a default. */
export function loadConfig(root, configPath = DEFAULT_CONFIG) {
  const file = path.resolve(root, configPath);
  if (!fs.existsSync(file)) throw new Error(`${configPath}: no file here. Fix: add the generated-file list, or pass --config <file>.`);
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  if (config.schema !== SCHEMA) throw new Error(`${configPath}: schema is ${config.schema || "missing"}, expected ${SCHEMA}. Fix: correct the header.`);
  if (!Array.isArray(config.entries)) throw new Error(`${configPath}: entries is not a list. Fix: write it as a list of { path, command }.`);
  return config;
}

/** The bytes of a file, or null when it is not there. */
const bytesOf = (file) => (fs.existsSync(file) ? fs.readFileSync(file) : null);

/** Text with every declared volatile part removed, so a build time does not count as a change. */
export function stableText(buffer, volatile = []) {
  let text = buffer.toString("utf8");
  for (const pattern of volatile) text = text.replace(new RegExp(pattern, "g"), "<volatile>");
  return text.replace(/\r\n/g, "\n");
}

/**
 * Run one entry's command from the root and compare the file it writes.
 * Returns { ok, problem, line }. A problem names the file, both hashes and the command that writes it.
 */
export function checkEntry({ root, entry, resolve = false, run = runCommand }) {
  const file = path.resolve(root, entry.path);
  const before = bytesOf(file);
  if (before === null && !resolve) {
    return { ok: false, problem: `[MISSING] ${entry.path}: this file is listed as generated and is not here. Fix: run \`${entry.command}\` and commit the file, or delete its row from ${DEFAULT_CONFIG}.`, line: null };
  }
  const result = run({ root, command: entry.command });
  if (!result.ok) {
    return { ok: false, problem: `${entry.path}: the command \`${entry.command}\` failed, so the file could not be rebuilt. Its output: ${result.output.slice(-600) || "(nothing)"}. Fix: run the command by hand and read the first error.`, line: null };
  }
  const after = bytesOf(file);
  if (after === null) {
    return { ok: false, problem: `${entry.path}: \`${entry.command}\` did not write the file. Fix: the command must write ${entry.path}, or the row names the wrong path.`, line: null };
  }
  if (before === null) return { ok: true, problem: null, line: `[CREATED] ${entry.path}: written by \`${entry.command}\` (sha256 ${sha256(after)}). Commit it.` };
  const same = stableText(before, entry.volatile) === stableText(after, entry.volatile);
  if (same) return { ok: true, problem: null, line: `[CURRENT] ${entry.path}: equals what \`${entry.command}\` writes (sha256 ${sha256(after)}).` };

  if (resolve) return { ok: true, problem: null, line: `[REBUILT] ${entry.path}: rewritten by \`${entry.command}\` (sha256 ${sha256(before)} -> ${sha256(after)}). Commit it.` };

  // --check never leaves a rewrite behind: the working copy goes back to the bytes that were committed.
  fs.writeFileSync(file, before);
  return {
    ok: false,
    problem: `[STALE] ${entry.path}: the file on disk is not what \`${entry.command}\` writes (sha256 ${sha256(before)} on disk, ${sha256(after)} rebuilt). Someone edited a generated file, or a generator changed without its page. Fix: run node scripts/check-generated.mjs --resolve-merge, read the diff, and commit it.`,
    line: null,
  };
}

/** Run one shell command from the root. Its output comes back for the failure line. */
export function runCommand({ root, command, timeout = 180_000 }) {
  try {
    const output = execFileSync("bash", ["-c", command], { cwd: root, encoding: "utf8", timeout, stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true, output };
  } catch (error) {
    const output = `${error.stdout || ""}${error.stderr || ""}${error.message || ""}`;
    return { ok: false, output };
  }
}

/**
 * Check every entry. Returns { ok, problems, lines, excluded }.
 * An excluded row is printed with its reason, so a file left out is never a silent gap.
 */
export function checkGenerated({ root = process.cwd(), config, resolve = false, run = runCommand } = {}) {
  const list = config || loadConfig(root);
  const problems = [];
  const lines = [];
  for (const entry of list.entries) {
    if (!entry || typeof entry.path !== "string" || typeof entry.command !== "string") {
      problems.push(`${DEFAULT_CONFIG}: an entry needs a path and a command. Fix: write it as { "path": "...", "command": "..." }.`);
      continue;
    }
    const result = checkEntry({ root, entry, resolve, run });
    if (result.problem) problems.push(result.problem);
    if (result.line) lines.push(result.line);
  }
  const excluded = (list.excluded || []).map((row) => `[EXCLUDED] ${row.path}: ${row.reason} (its command: \`${row.command}\`).`);
  return { ok: problems.length === 0, problems, lines, excluded };
}

/** Command line. Exit 0 when every generated file matches its build, 1 on any failure, 2 on bad usage. */
function main(argv) {
  const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const known = ["--check", "--resolve-merge", "--root", "--config"];
  const unknown = argv.filter((a, i) => a.startsWith("--") && !known.includes(a) && !(i > 0 && ["--root", "--config"].includes(argv[i - 1])));
  if (unknown.length) {
    console.error(`check-generated: unknown argument ${unknown.join(" ")}. Fix: use --check, --resolve-merge, --root <dir> or --config <file>.`);
    return 2;
  }
  const root = path.resolve(flag("--root") || process.cwd());
  const resolve = argv.includes("--resolve-merge");
  try {
    const { ok, problems, lines, excluded } = checkGenerated({ root, config: loadConfig(root, flag("--config") || DEFAULT_CONFIG), resolve });
    for (const line of [...lines, ...excluded]) console.log(`  ${line}`);
    for (const problem of problems) console.error(`  ${problem}`);
    if (!ok) {
      console.error("check-generated: FAILED. A generated file does not match its build. Fix each line marked above.");
      return 1;
    }
    console.log(`check-generated: ${lines.length} generated file(s) match their build; ${excluded.length} listed as excluded, each with a reason.`);
    return 0;
  } catch (error) {
    console.error(`check-generated: ERROR: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) process.exit(main(process.argv.slice(2)));

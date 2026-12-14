#!/usr/bin/env node
/**
 * check-approval-gates.mjs: the gate that finds an approval gate that was invented, and names the line to rewrite.
 *
 * What this is: a scan of the files an agent reads before acting, for words that tell it to stop and wait for a person.
 * Why it exists: work stops when a script, a prompt or a rule file says to wait for approval nobody asked for. The words
 *   are the evidence, and the fix is to write the action where the waiting was.
 * How to use it: node scripts/check-approval-gates.mjs [--write-baseline] [--json].
 *   The words, the files and the skips are in scripts/approval-phrases.json. Old hits wait in
 *   scripts/approval-baseline.json, a shrink-only list: the same line may not appear again, and the count may not rise.
 * Next step: on a hit, change the line so it says what to do, then run --write-baseline to drop the old row.
 *
 * Terms, each with its concept page in the continuity bible:
 *   shrink-only list (baseline): docs/4-explanation/concepts/SHRINK-ONLY-LIST.md
 *   gate: docs/4-explanation/concepts/GATE.md
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
export const CONFIG_REL = path.join("scripts", "approval-phrases.json");
export const BASELINE_REL = path.join("scripts", "approval-baseline.json");
const SCHEMA = "continuity/approval-phrases@1";

/** The config, read from disk. A wrong schema is a failure, never a quiet default. */
export function loadConfig(root = ROOT, configRel = CONFIG_REL) {
  const file = path.join(root, configRel);
  if (!fs.existsSync(file)) throw new Error(`${configRel}: no such file. Fix: restore the phrase list.`);
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  if (config.schema !== SCHEMA) throw new Error(`${configRel}: schema is ${config.schema || "missing"}, expected ${SCHEMA}. Fix: correct the header.`);
  if (!Array.isArray(config.phrases) || !config.phrases.length) throw new Error(`${configRel}: phrases is empty. Fix: list the words that mean a gate.`);
  return config;
}

/** Every file under the configured folders, following the extension list. */
export function filesUnder({ root = ROOT, config }) {
  const found = [];
  const walk = (rel) => {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) return;
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(full).sort()) if (!name.startsWith(".") && name !== "node_modules") walk(path.join(rel, name));
      return;
    }
    if (config.extensions.some((ext) => rel.endsWith(ext))) found.push(rel.split(path.sep).join("/"));
  };
  for (const rel of config.scope) walk(rel);
  return found;
}

/** Every hit in one file, as { file, line, phrase, text }. */
export function hitsIn({ root = ROOT, file, text, phrases }) {
  const skip = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const lower = line.toLowerCase();
    for (const phrase of phrases) {
      if (lower.includes(phrase.toLowerCase())) skip.push({ file, line: index + 1, phrase, text: line.trim() });
    }
  });
  return skip;
}

/**
 * Scan the scope. Returns { ok, hits, problems, baseline } where hits are new and baseline is the full count per file.
 * A file left out by the skip list is printed, so nothing disappears without a reason.
 */
export function scan({ root = ROOT, config = loadConfig(root), baseline } = {}) {
  const skipped = new Set((config.skip || []).map((row) => row.path));
  const hits = [];
  const counts = {};
  for (const file of filesUnder({ root, config })) {
    if (skipped.has(file)) continue;
    const found = hitsIn({ root, file, text: fs.readFileSync(path.join(root, file), "utf8"), phrases: config.phrases });
    if (!found.length) continue;
    counts[file] = found.length;
    hits.push(...found);
  }
  const allowed = baseline || readBaseline(root);
  const new_ = [];
  const seen = {};
  for (const hit of hits) {
    // The same file may hold as many hits as its baseline row allows. A row that is not there is zero.
    seen[hit.file] = (seen[hit.file] || 0) + 1;
    if (seen[hit.file] > (allowed[hit.file] || 0)) new_.push(hit);
  }
  const problems = new_.map((hit) => `${hit.file}:${hit.line}: "${hit.phrase}" reads as an invented approval gate. The line is: ${hit.text} Fix: say what to do instead, then run node scripts/check-approval-gates.mjs --write-baseline.`);
  return { ok: problems.length === 0, hits: new_, problems, counts, skipped: [...skipped] };
}

/** The old hits, as file -> count. A missing baseline reads as empty, so the first run shows every hit. */
export function readBaseline(root = ROOT, rel = BASELINE_REL) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) return {};
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  return parsed.files || {};
}

/**
 * Write the current counts as the baseline. Two doors, and only two:
 *   --init-baseline writes the file once, and refuses if it is already there.
 *   --write-baseline only lowers a row. A file with no row must have no hits, so nothing new can slip in.
 */
export function writeBaseline({ root = ROOT, counts, rel = BASELINE_REL, init = false }) {
  const file = path.join(root, rel);
  const exists = fs.existsSync(file);
  if (init && exists) throw new Error(`${rel} is already there. Fix: use --write-baseline, which only lowers a row.`);
  if (!init && !exists) throw new Error(`${rel} is not there. Fix: run --init-baseline once, in the commit that starts the gate.`);
  const was = exists ? readBaseline(root, rel) : {};
  const rose = Object.entries(counts).filter(([key, value]) => value > (was[key] || 0));
  if (!init && rose.length) {
    throw new Error(`--write-baseline would raise ${rose.map(([key, value]) => `${key} to ${value}`).join(", ")}. Fix: clear the new hit first. A baseline only goes down.`);
  }
  const body = {
    _about: {
      what: "The old lines that read as an invented approval gate, one count per file, written by --write-baseline.",
      why: "Old lines wait so the gate can start today. The same file may hold no more than this, and a clean file leaves the list.",
      how: "Do not edit it by hand. Run node scripts/check-approval-gates.mjs --write-baseline after you clear a hit.",
      next: "Pick a file from this list, rewrite its lines, and run the write again.",
    },
    files: Object.fromEntries(Object.entries(counts).filter(([, value]) => value > 0).sort(([a], [b]) => a.localeCompare(b))),
  };
  fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
  return body.files;
}

/** Command line. Exit 0 when every hit is known, 1 on a new one, 2 on bad usage. */
function main(argv) {
  const known = ["--json", "--write-baseline", "--init-baseline", "--help"];
  const unknown = argv.filter((a) => a.startsWith("--") && !known.includes(a));
  if (unknown.length) {
    console.error(`check-approval-gates: unknown argument ${unknown.join(" ")}. Fix: use --json, --init-baseline or --write-baseline.`);
    return 2;
  }
  try {
    const init = argv.includes("--init-baseline");
    if (init || argv.includes("--write-baseline")) {
      const config = loadConfig(ROOT);
      const { counts } = scan({ root: ROOT, config });
      const files = writeBaseline({ root: ROOT, counts, init });
      console.log(`check-approval-gates: baseline ${init ? "written" : "lowered"} with ${Object.keys(files).length} file(s).`);
      return 0;
    }
    const result = scan({ root: ROOT });
    if (argv.includes("--json")) {
      console.log(JSON.stringify({ ok: result.ok, problems: result.problems, hits: result.hits, counts: result.counts }, null, 2));
      return result.ok ? 0 : 1;
    }
    for (const problem of result.problems) console.error(`  ${problem}`);
    if (!result.ok) {
      console.error(`check-approval-gates: FAILED. ${result.problems.length} new invented approval gate(s). Fix each line above.`);
      return 1;
    }
    console.log(`check-approval-gates: ok (${Object.keys(result.counts).length} file(s) hold only the known lines; ${result.skipped.length} file(s) skipped by the config, each with a reason)`);
    return 0;
  } catch (error) {
    console.error(`check-approval-gates: ERROR: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) process.exit(main(process.argv.slice(2)));

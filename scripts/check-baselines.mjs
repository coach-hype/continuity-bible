#!/usr/bin/env node
/**
 * check-baselines.mjs: the gate that stops a shrink-only baseline from going up.
 *
 * What this is: the check that reads scripts/baselines.json and refuses a baseline that grew.
 * Why it exists: a baseline holds known defects so a gate fails only on new ones. Edited by hand, any agent could raise
 *   a count and the gate would go quiet. Now a raise needs the owner to type approval at a terminal.
 * How to use it: node scripts/check-baselines.mjs [--staged] [--against <ref>] [--list].
 *   --staged (the default) compares each staged baseline with HEAD, which is what the commit hook wants.
 *   --against <ref> compares the files on disk with that ref, which is what a pipeline wants (--against origin/main).
 *   A count that falls always passes. Exit 0 is pass, 1 is a raise with no approval, 2 is bad usage.
 * Next step: on a raise, put the number back and fix the defect instead. Only the owner may raise one, at a keyboard.
 *
 * Terms, each with its concept page in the continuity bible:
 *   shrink-only list (baseline): docs/4-explanation/concepts/SHRINK-ONLY-LIST.md
 *   gate: docs/4-explanation/concepts/GATE.md
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ownerApproval, NO_APPROVAL } from "../core/owner-approval.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_LIST = path.join("scripts", "baselines.json");
const SCHEMA = "continuity/baselines@1";

/** Every number in a JSON value, as "a > b > c" -> number. */
export function numbers(value, prefix = [], out = new Map()) {
  if (typeof value === "number") out.set(prefix.join(" > ") || "(root)", value);
  else if (Array.isArray(value)) value.forEach((item, i) => numbers(item, [...prefix, String(i)], out));
  else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) numbers(item, [...prefix, key], out);
  return out;
}

/** Every string key in a JSON value, as "a > b" -> the key itself. An entry list grows by gaining a key. */
export function keys(value, prefix = [], out = new Set()) {
  if (Array.isArray(value)) value.forEach((item, i) => keys(item, [...prefix, String(i)], out));
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      out.add([...prefix, key].join(" > "));
      keys(item, [...prefix, key], out);
    }
  }
  return out;
}

/**
 * The raises between two readings of one baseline.
 *   kind "counts": any number that went up.
 *   kind "entries": any key that is new (an entry list may lose rows, never gain one).
 * A removed key always passes, and a parse failure is a raise, so a broken file cannot slip through.
 */
export function raisesBetween({ before, after, kind, file }) {
  if (after === undefined) return []; // the file is not in this reading: nothing to compare
  if (after === null) return [`${file}: the file is not valid JSON, so a rise cannot be ruled out. Fix: restore it.`];
  // A first reading is not a rise: there is nothing to compare it with. It happens once, when a baseline is created,
  // and the list entry that names it is reviewed like any other record. Every later reading is compared.
  if (before === undefined) return [];
  const was = before || {};
  const rises = [];
  if (kind === "entries") {
    const known = keys(was);
    for (const key of keys(after)) if (!known.has(key)) rises.push(`${file}: new entry ${key}`);
    return rises;
  }
  const old = numbers(was);
  for (const [key, value] of numbers(after)) {
    const previous = old.get(key) ?? 0;
    if (value > previous) rises.push(`${file}: ${key} ${previous} -> ${value}`);
  }
  return rises;
}

/** Read one JSON file from a git ref, or undefined when the path is not there. null means it is not valid JSON. */
export function readAtRef({ root, ref, file }) {
  try {
    const text = execFileSync("git", ["show", `${ref}:${file}`], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  } catch {
    return undefined;
  }
}

/** Read one file from the index, or undefined when it is not staged. */
export function readStaged({ root, file }) {
  try {
    const text = execFileSync("git", ["show", `:${file}`], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  } catch {
    return undefined;
  }
}

/** Read one JSON file from the working tree, or undefined when the path is not there. null means not valid JSON. */
export function readOnDisk({ root, file }) {
  try {
    return JSON.parse(fs.readFileSync(path.resolve(root, file), "utf8"));
  } catch (error) {
    if (error && error.code === "ENOENT") return undefined;
    return null;
  }
}

/** The list of baselines. A missing file or a wrong schema is a hard error, never an empty pass. */
export function loadList(root, listPath = DEFAULT_LIST) {
  const file = path.resolve(root, listPath);
  if (!fs.existsSync(file)) throw new Error(`${listPath}: no such file. Fix: restore the baseline list.`);
  const list = JSON.parse(fs.readFileSync(file, "utf8"));
  if (list.schema !== SCHEMA) throw new Error(`${listPath}: schema is ${list.schema || "missing"}, expected ${SCHEMA}. Fix: correct the header.`);
  if (!Array.isArray(list.baselines)) throw new Error(`${listPath}: baselines is not a list. Fix: write it as a list of { path, kind, why }.`);
  for (const row of list.baselines) {
    if (!row?.path || !["counts", "entries"].includes(row?.kind)) throw new Error(`${listPath}: ${JSON.stringify(row)} needs a path and a kind of "counts" or "entries". Fix: add both.`);
  }
  return list;
}

/**
 * Compare every baseline in the list. Returns { raises, read }.
 * read(row) returns the reading to compare; the caller picks staged or a git ref.
 */
export function checkBaselines({ root = process.cwd(), list, read }) {
  const raises = [];
  let read_ = 0;
  for (const row of (list || loadList(root)).baselines) {
    const before = read({ ref: "HEAD", file: row.path });
    const after = read({ staged: row.path, file: row.path });
    const found = raisesBetween({ before, after, kind: row.kind, file: row.path });
    if (after !== undefined) read_ += 1;
    raises.push(...found);
  }
  return { raises, read: read_ };
}

/** Command line. Exit 0 when nothing rose, 1 when something did and no owner approval was typed, 2 on bad usage. */
function main(argv) {
  const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const known = ["--staged", "--against", "--config", "--list", "--show", "--help"];
  const unknown = argv.filter((a, i) => a.startsWith("--") && !known.includes(a) && !["--against", "--config"].includes(argv[i - 1]));
  if (unknown.length) {
    console.error(`check-baselines: unknown argument ${unknown.join(" ")}. Fix: use --staged, --against <ref>, --config <file>, --list or --show.`);
    return 2;
  }
  const root = process.cwd();
  const against = flag("--against");
  const config = flag("--config") || DEFAULT_LIST;
  try {
    const list = loadList(root, config);
    // --list and --show are the same switch: print the baselines in the list and stop. Neither takes a path.
    if (argv.includes("--list") || argv.includes("--show")) {
      for (const row of list.baselines) console.log(`  ${row.kind.padEnd(7)} ${row.path} — ${row.why}`);
      console.log(`check-baselines: ${list.baselines.length} baseline(s) in ${config}.`);
      return 0;
    }
    // --staged: HEAD versus the index, which is what the commit hook wants.
    // --against <ref>: that ref versus the files on disk, which is what a pipeline wants.
    // The reader must answer for both halves of the pair, so each mode reads its own two sources.
    const read = against
      ? ({ ref, file }) => (ref ? readAtRef({ root, ref: against, file }) : readOnDisk({ root, file }))
      : ({ staged, file }) => (staged !== undefined ? readStaged({ root, file: staged }) : readAtRef({ root, ref: "HEAD", file }));

    const { raises, read: count } = checkBaselines({ root, list, read });
    if (!raises.length) {
      console.log(`check-baselines: ok (${count} baseline(s) compared with ${against || "HEAD"}; none rose)`);
      return 0;
    }
    for (const rise of raises) console.error(`  RAISED ${rise}`);
    const words = ownerApproval("check-baselines", `this change raises ${raises.length} baseline count(s) listed above`);
    if (words) {
      console.log(`check-baselines: the owner approved at the terminal: "${words}"`);
      return 0;
    }
    console.error(`check-baselines: FAILED. A baseline only goes down. Put the number back and fix the defect. Refused: ${NO_APPROVAL}.`);
    return 1;
  } catch (error) {
    console.error(`check-baselines: ERROR: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) process.exit(main(process.argv.slice(2)));

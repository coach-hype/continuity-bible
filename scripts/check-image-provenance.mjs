#!/usr/bin/env node
/**
 * check-image-provenance.mjs: writes and checks the record of what made each picture in a live slot.
 *
 * What this is: the command that keeps one image provenance record per slot, and fails when a file changed behind a
 *   slot or a fact went back to unknown.
 * Why it exists: an approved picture can be swapped for another with the same name, and nothing else in the bible
 *   notices. A record with a hash and a source closes that, and the unknown count may only fall.
 * How to use it: node scripts/check-image-provenance.mjs [--check] [--write] [--write-baseline] [--root <dir>].
 * Next step: after --write, read the changed records with git diff and fill any fact you actually know. Leave the rest
 *   unknown: a guess here is worse than a gap.
 *
 * Terms, each with its concept page in the continuity bible:
 *   provenance: docs/4-explanation/concepts/PROVENANCE.md
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validate } from "../core/registry.mjs";
import {
  UNKNOWN, EPOCH, hashOf, liveSlots, makeRecord, baselineOf, checkAll, raisesUnknown,
} from "../core/image-provenance.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const CONFIG_REL = path.join("scripts", "image-provenance.config.json");
const SCHEMA = "continuity/image-provenance@1";

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** The config, with every path it names made absolute from the project root. */
export function loadConfig({ root = ROOT, file = CONFIG_REL } = {}) {
  const config = readJson(path.join(root, file));
  if (config.schema !== SCHEMA) throw new Error(`${file}: schema is ${config.schema || "missing"}, expected ${SCHEMA}. Fix: correct the header of the config.`);
  for (const key of ["slots", "records", "baseline", "schemaFile"]) {
    if (typeof config[key] !== "string" || !config[key].trim()) throw new Error(`${file}: ${key} is missing. Fix: name the file for ${key}.`);
  }
  return config;
}

/** The day a file first entered git, as YYYY-MM-DD, or null when git cannot say. */
export function firstCommitDay({ root, file }) {
  try {
    const out = execFileSync("git", ["log", "--diff-filter=A", "--follow", "--format=%ad", "--date=short", "--", file], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const line = out.split("\n").map((s) => s.trim()).filter(Boolean).pop();
    return line && /^\d{4}-\d{2}-\d{2}$/.test(line) ? line : null;
  } catch {
    return null;
  }
}

/** Rebuild every record from the slots, keeping the facts already recorded for each slot. */
export function writeRecords({ root, config }) {
  const slots = readJson(path.join(root, config.slots));
  const live = liveSlots(slots.slots);
  const recordsPath = path.join(root, config.records);
  const old = fs.existsSync(recordsPath) ? readJson(recordsPath) : { records: {} };
  const records = {};
  for (const [id, file] of Object.entries(live)) {
    const full = path.join(root, file);
    if (!fs.existsSync(full)) throw new Error(`${config.slots}: slot "${id}" shows ${file}, which is not on disk. Fix: add the file, or take the slot out, because a slot with no picture is not live.`);
    const bytes = fs.readFileSync(full);
    records[id] = makeRecord({
      slot: id,
      file: file,
      sha256: hashOf(bytes),
      bytes: bytes.length,
      known: old.records?.[id] || {},
      date: firstCommitDay({ root, file: file }),
      dateSource: "git-first-commit",
    });
  }
  const data = {
    _about: {
      what: "The image provenance records: one per live slot, saying what made the picture that slot shows now.",
      why: "It is written by a script, never by hand, so the hash and the size are facts about the bytes on disk.",
      how: "Run node scripts/check-image-provenance.mjs --write, then fill the facts you know. Unknown stays unknown.",
      next: "Run node scripts/check-image-provenance.mjs --check before you commit.",
    },
    records: records,
  };
  fs.writeFileSync(recordsPath, `${JSON.stringify(data, null, 2)}\n`);
  return { path: config.records, slots: Object.keys(records).length };
}

/** The command line. Exit 0 is pass, 1 is a problem, 2 is bad usage. */
function main(argv) {
  const known = ["--check", "--write", "--write-baseline", "--root", "--help"];
  const unknownArg = argv.filter((a, i) => a.startsWith("--") && !known.includes(a) && argv[i - 1] !== "--root");
  if (unknownArg.length) {
    console.error(`check-image-provenance: unknown argument ${unknownArg.join(" ")}. Fix: use --check, --write, --write-baseline or --root <dir>.`);
    return 2;
  }
  const rootIndex = argv.indexOf("--root");
  const root = rootIndex >= 0 ? path.resolve(argv[rootIndex + 1] || ".") : ROOT;
  try {
    const config = loadConfig({ root });

    if (argv.includes("--write")) {
      const written = writeRecords({ root, config });
      console.log(`check-image-provenance: wrote ${written.slots} record(s) to ${written.path}.`);
      return 0;
    }

    const recordsPath = path.join(root, config.records);
    const slotsPath = path.join(root, config.slots);
    if (!fs.existsSync(recordsPath)) {
      console.error(`check-image-provenance: ${config.records} is not there. Fix: run node scripts/check-image-provenance.mjs --write, because a slot with no record hides what made it.`);
      return 1;
    }
    const records = readJson(recordsPath);
    const live = liveSlots(readJson(slotsPath).slots);
    const baseline = fs.existsSync(path.join(root, config.baseline)) ? readJson(path.join(root, config.baseline)) : { unknown: {} };

    if (argv.includes("--write-baseline")) {
      const fresh = baselineOf(records.records);
      fs.writeFileSync(path.join(root, config.baseline), `${JSON.stringify({ _about: { what: "The image provenance baseline: how many facts each slot may leave unknown.", why: "The count may fall and never rise, so a new picture cannot quietly arrive with no record.", how: "Written by node scripts/check-image-provenance.mjs --write-baseline.", next: "Fill a fact, then lower the number here by hand in the same commit." }, ...fresh }, null, 2)}\n`);
      console.log(`check-image-provenance: baseline holds ${fresh.total} unknown fact(s) across ${Object.keys(fresh.unknown).length} slot(s).`);
      return 0;
    }

    const schema = readJson(path.join(root, config.schemaFile));
    const shape = validate(schema, records, "$", schema);
    if (shape.length) {
      console.error(`check-image-provenance: ${config.records} does not match its schema:\n${shape.map((line) => `  ${line}`).join("\n")}`);
      return 1;
    }

    const exists = (file) => fs.existsSync(path.join(root, file));
    const hash = (file) => hashOf(fs.readFileSync(path.join(root, file)));
    const { problems, raised, unknown } = checkAll({ records: records.records, live, baseline, exists, hash });

    for (const problem of problems) console.error(`check-image-provenance: ${problem.slot}: ${problem.detail} (${problem.kind}). Fix: run --write if the change is wanted, or put the file back.`);
    for (const row of raised) console.error(`check-image-provenance: slot "${row.slot}" leaves ${row.now} fact(s) unknown; the baseline allows ${row.was}. Fix: fill one fact from a real record, or do not add the slot yet.`);
    if (problems.length || raised.length) {
      console.error(`check-image-provenance: fail (${problems.length} file problem(s), ${raised.length} raised). Rules: docs/4-explanation/concepts/PROVENANCE.md`);
      return 1;
    }
    console.log(`check-image-provenance: pass. ${Object.keys(live).length} slot(s), ${unknown.total} unknown fact(s) at or below the baseline.`);
    return 0;
  } catch (error) {
    console.error(`check-image-provenance: ${error.message}`);
    return error.exitCode || 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) process.exit(main(process.argv.slice(2)));

#!/usr/bin/env node
/**
 * g36-production-state.mjs: the production state gate. It checks one scene's shot and picture state.
 *
 * What this is: a gate over registry/production-state.json, the one state record for a scene.
 * Why it exists: a hand-typed prompt, a rejected reference or a verbal yes must not become accepted work.
 * How to use it: run node scripts/gates/g36-production-state.mjs, or add --test to prove the gate itself.
 * Next step: fix the first line it prints, then run it again.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validate } from "../../core/registry.mjs";
import { checkProductionRecord } from "../../core/production-state.mjs";
import { open } from "../../core/spine.mjs";
import { parseArgs, report, selfTest, requireSpine } from "./record-gate-lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The first existing file from a list, or the first path when none exists. */
function firstExisting(candidates) {
  return candidates.find((file) => fs.existsSync(file)) || candidates[0];
}

/** The production state config file path for this repo or a pinned copy. */
export function configPath(root, here = HERE) {
  return firstExisting([
    path.join(root, "scripts", "production-state.config.json"),
    path.join(root, "scripts", "continuity-bible", "production-state.config.json"),
    path.join(here, "..", "production-state.config.json"),
    path.join(here, "..", "..", "production-state.config.json"),
  ]);
}

/** The production state schema file path for this repo or a pinned copy. */
export function schemaPath(root, here = HERE) {
  return firstExisting([
    path.join(root, "schemas", "continuity", "production-state.v1.schema.json"),
    path.join(root, "scripts", "continuity-bible", "production-state.v1.schema.json"),
    path.join(here, "..", "..", "schemas", "continuity", "production-state.v1.schema.json"),
    path.join(here, "..", "..", "production-state.v1.schema.json"),
  ]);
}

/** Read the config and plain error message when it is missing. */
export function loadProductionConfig(root, here = HERE) {
  const file = configPath(root, here);
  if (!fs.existsSync(file)) throw new Error(`production-state: config file is missing. Tried ${file}. Fix: restore scripts/production-state.config.json.`);
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  if (config.schema_version !== "production-state.config.v1") throw new Error(`production-state: config schema_version is ${config.schema_version || "missing"}. Fix: use production-state.config.v1.`);
  return config;
}

/** Read one file inside the repo, never outside it. */
export function readRepoFile(root, rel) {
  const full = path.resolve(root, rel);
  const inside = full === path.resolve(root) || full.startsWith(path.resolve(root) + path.sep);
  if (!inside || !fs.existsSync(full)) return null;
  return fs.readFileSync(full);
}

/** Check one opened spine snapshot. */
export function run(spine) {
  requireSpine(spine);
  const record = spine.snapshots?.production;
  if (!record) return { problems: ["production-state: registry/production-state.json is missing. Fix: add one record for the scene."], checked: 0 };
  const config = loadProductionConfig(spine.root);
  const schemaFile = schemaPath(spine.root);
  if (!fs.existsSync(schemaFile)) return { problems: [`production-state: schema file is missing (${schemaFile}). Fix: restore schemas/continuity/production-state.v1.schema.json.`], checked: 0 };
  const schema = JSON.parse(fs.readFileSync(schemaFile, "utf8"));
  const shape = validate(schema, record, "$", schema).map((problem) => `production-state: ${problem}. Fix: match schemas/continuity/production-state.v1.schema.json.`);
  const problems = checkProductionRecord(record, {
    config,
    schemaProblems: shape,
    readBytes: (rel) => readRepoFile(spine.root, rel),
  });
  return { problems, checked: Object.keys(record.shots || {}).length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseArgs();
    if (options.test) selfTest("g36-production-state", run, /decision\.sha256|rejected|not approved|missing/);
    report("g36-production-state", run(open(options.root, { allowPartial: true })), options.json);
  } catch (error) {
    console.error(`g36-production-state: ${error.message}`);
    process.exit(error.exitCode || 1);
  }
}

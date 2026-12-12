/**
 * What this is: the tests for the art ledger's judge rule (check-art-ledger.mjs).
 * Why it exists: the ledger schema used to refuse the maker and judge fields that the maker-judge gate (G04) needs.
 *   Now a graded try names its judge, the judge is not the maker, and old tries stay UNVERIFIED on a shrink-only list.
 * How to use it: node --test test/art-ledger-judge.test.mjs, or npm test.
 * Next step: if a new way to hide who graded a picture shows up, add it here as a failing case.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appendProblems, checkLedger, fixtures, loadSchema, readAdapters, readUnjudged, unverifiedTries } from "../scripts/check-art-ledger.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const schema = loadSchema();
const base = () => structuredClone(fixtures(schema).find((item) => item.name === "verified row").data);

/** An old ledger: every graded try lost its judge, as tries logged before the field existed. */
function oldLedger() {
  const data = base();
  for (const item of data["plate-01"].history) delete item.judge;
  return data;
}

test("the schema accepts maker and judge on a try", () => {
  const data = base();
  data["plate-01"].history[1].maker = "picture-maker";
  assert.deepEqual(checkLedger(data, schema), []);
});

test("an old graded try with no judge fails unless it is on the unjudged list", () => {
  const data = oldLedger();
  assert.match(checkLedger(data, schema).join("\n"), /names no judge/);
  const unjudged = ["plate-01#1", "plate-01#2"];
  assert.deepEqual(checkLedger(data, schema, { unjudged }), []);
  assert.deepEqual(unverifiedTries(data, { unjudged }), unjudged);
});

test("the unjudged list only shrinks: a judged or missing try on it fails", () => {
  const judged = base();
  assert.match(checkLedger(judged, schema, { unjudged: ["plate-01#2"] }).join("\n"), /still sits on the unjudged list/);
  assert.match(checkLedger(oldLedger(), schema, { unjudged: ["plate-01#1", "plate-01#2", "plate-09#1"] }).join("\n"), /names plate-09#1/);
});

test("a planted maker equal to the judge fails, also through the row model", () => {
  const data = base();
  data["plate-01"].history[1].maker = "maker-x";
  data["plate-01"].history[1].judge = "maker-x";
  assert.match(checkLedger(data, schema).join("\n"), /"maker-x" made and judged this try/);
  const viaModel = base();
  viaModel["plate-01"].history[1].judge = viaModel["plate-01"].model;
  assert.match(checkLedger(viaModel, schema).join("\n"), /made and judged/);
});

test("adapter ids come from config: unknown ids, wrong roles and one family fail", () => {
  const adapters = { "picture-maker": { role: "maker", family: "family-a" }, "picture-judge": { role: "judge", family: "family-b" } };
  assert.deepEqual(checkLedger(base(), schema, { adapters }), []);
  assert.match(checkLedger(base(), schema, { adapters: { ...adapters, "picture-judge": { role: "judge", family: "family-a" } } }).join("\n"), /share family "family-a"/);
  assert.match(checkLedger(base(), schema, { adapters: { ...adapters, "picture-judge": { role: "maker" } } }).join("\n"), /not judge/);
  assert.match(checkLedger(base(), schema, { adapters: { "picture-maker": adapters["picture-maker"] } }).join("\n"), /not an adapter id in the config/);
});

test("append-only mode refuses a new graded try with no judge", () => {
  const before = base();
  before["plate-01"].history = before["plate-01"].history.slice(0, 1);
  const after = base();
  delete after["plate-01"].history[1].judge;
  assert.match(appendProblems(before, after).join("\n"), /try 2 is new and graded pass, but names no judge/);
  assert.deepEqual(appendProblems(before, base()), []);
});

test("bad list and config files are named, not ignored", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "art-judge-"));
  fs.writeFileSync(path.join(dir, "list.json"), JSON.stringify({ tries: ["Plate One"] }));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ adapters: { "picture-judge": { role: "grader" } } }));
  assert.match(readUnjudged(path.join(dir, "list.json")).problem, /plate#attempt/);
  assert.match(readAdapters(path.join(dir, "config.json")).problem, /role/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the command reports the UNVERIFIED count from the list beside the ledger", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "art-judge-"));
  fs.writeFileSync(path.join(dir, "art-ledger.json"), JSON.stringify(oldLedger()));
  const fail = spawnSync(process.execPath, ["scripts/check-art-ledger.mjs", path.join(dir, "art-ledger.json")], { cwd: ROOT, encoding: "utf8" });
  assert.equal(fail.status, 1, fail.stdout);
  fs.writeFileSync(path.join(dir, "art-ledger.unjudged.json"), JSON.stringify({ tries: ["plate-01#1", "plate-01#2"] }));
  const pass = spawnSync(process.execPath, ["scripts/check-art-ledger.mjs", path.join(dir, "art-ledger.json")], { cwd: ROOT, encoding: "utf8" });
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(pass.stdout, /2 UNVERIFIED tries graded before judges were recorded/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("the gate fixture that G04 reads now also passes the ledger check", () => {
  const file = path.join(ROOT, "proposals", "gates-phase-3", "fixtures", "clean", "data", "art-ledger.json");
  assert.deepEqual(checkLedger(JSON.parse(fs.readFileSync(file, "utf8")), schema), []);
});

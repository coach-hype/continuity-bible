/**
 * What this is: the tests for image provenance, core/image-provenance.mjs and scripts/check-image-provenance.mjs.
 * Why it exists: a record that invents a value, or a check that passes a swapped file, is worse than no record. These
 *   cases hold the line on both.
 * How to use it: node --test test/image-provenance.test.mjs (also part of npm run verify).
 * Next step: when a field joins FIELDS, add a case here that shows it counted as unknown.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import {
  UNKNOWN, EPOCH, FIELDS, hashOf, liveSlots, unknownFields, unknownMap, baselineOf,
  raisesUnknown, makeRecord, fileMismatches, fileProblems, checkAll,
} from "../core/image-provenance.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

const record = (over = {}) => ({
  slot: "a", file: "img/a.png", sha256: "0".repeat(64), bytes: 3,
  prompt: "asked for a key", model: "a model", tool: "a tool", date: "2026-01-02", date_source: "record",
  source: "approved", evidence: [], ...over,
});

test("a slot is live only when it names a file", () => {
  assert.deepEqual(liveSlots({ _about: "note", a: { src: "img/a.png" }, b: { status: "placeholder" }, c: { src: "  " } }), { a: "img/a.png" });
});

test("the unknown count names the fields nobody filled in", () => {
  assert.deepEqual(unknownFields(record()), []);
  assert.deepEqual(unknownFields(record({ prompt: UNKNOWN, tool: "", model: undefined })), ["prompt", "model", "tool"]);
  assert.deepEqual(unknownFields(record({ date: EPOCH })), ["date"]);
  assert.equal(unknownFields(undefined).length, FIELDS.length, "a slot with no record leaves every fact unknown");
});

test("the baseline holds the count per slot and the total", () => {
  const records = { a: record(), b: record({ slot: "b", model: UNKNOWN, tool: UNKNOWN }) };
  assert.deepEqual(baselineOf(records), { total: 2, unknown: { a: 0, b: 2 } });
  assert.deepEqual(unknownMap(records), { a: 0, b: 2 });
});

test("a count may fall and never rise, and a new slot is a rise", () => {
  const records = { a: record({ prompt: UNKNOWN }), b: record({ slot: "b", prompt: UNKNOWN }) };
  assert.deepEqual(raisesUnknown({ a: record() }, { unknown: { a: 1 } }), [], "a filled fact is not a rise");
  assert.deepEqual(raisesUnknown(records, { unknown: { a: 1, b: 0 } }), [{ slot: "b", was: 0, now: 1 }]);
  assert.equal(raisesUnknown(records, { unknown: { a: 1 } }).length, 1, "a slot the baseline never saw is a rise");
});

test("a record keeps the facts it was given and invents nothing else", () => {
  const made = makeRecord({ slot: "a", file: "img/a.png", sha256: hashOf(Buffer.from("abc")), bytes: 3, known: { prompt: "asked for a key" }, date: "2026-11-04", dateSource: "git-first-commit" });
  assert.equal(made.prompt, "asked for a key");
  assert.equal(made.model, UNKNOWN);
  assert.equal(made.date, "2026-11-04");
  assert.equal(made.date_source, "git-first-commit");
  assert.equal(makeRecord({ slot: "b", file: "img/b.png", sha256: "x", bytes: 1 }).date, EPOCH, "no date on disk means the epoch, never today");
});

test("records and slots must name each other", () => {
  const problems = fileMismatches({ records: { a: record(), gone: record({ slot: "gone" }) }, live: { a: "img/other.png", b: "img/b.png" } });
  assert.deepEqual(problems.map((p) => p.kind).sort(), ["moved", "no-record", "no-slot"]);
});

test("a swapped file and a missing file are both problems", () => {
  const exists = (file) => file !== "img/gone.png";
  const hash = () => "f".repeat(64);
  const problems = fileProblems({ records: { a: record(), b: record({ slot: "b", file: "img/gone.png" }) }, live: { a: "img/a.png", b: "img/gone.png" }, exists, hash });
  assert.deepEqual(problems.map((p) => p.kind).sort(), ["changed", "missing"]);
});

test("checkAll carries the file problems and the raised count together", () => {
  const { problems, raised, unknown } = checkAll({
    records: { a: record({ prompt: UNKNOWN }) },
    live: { a: "img/a.png" },
    baseline: { unknown: { a: 0 } },
    exists: () => true,
    hash: () => "0".repeat(64),
  });
  assert.equal(problems.length, 0);
  assert.equal(raised.length, 1);
  assert.equal(unknown.total, 1);
});

test("the real project passes its own check", () => {
  const result = spawnSync("node", ["scripts/check-image-provenance.mjs", "--check"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /pass\./);
});

/** A small project with one slot, so the command can be shown failing for the right reason. */
function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "provenance-"));
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(dir, "schemas"), { recursive: true });
  fs.mkdirSync(path.join(dir, "img"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "schemas", "image-provenance.v1.schema.json"), path.join(dir, "schemas", "image-provenance.v1.schema.json"));
  fs.copyFileSync(path.join(ROOT, "scripts", "image-provenance.config.json"), path.join(dir, "scripts", "image-provenance.config.json"));
  fs.writeFileSync(path.join(dir, "img", "a.svg"), "<svg/>");
  fs.writeFileSync(path.join(dir, "examples-slots.json"), JSON.stringify({ slots: { a: { src: "img/a.svg" } } }));
  fs.writeFileSync(path.join(dir, "scripts", "image-provenance.config.json"), JSON.stringify({
    schema: "continuity/image-provenance@1",
    slots: "examples-slots.json",
    records: "records.json",
    baseline: "unknown-baseline.json",
    schemaFile: "schemas/image-provenance.v1.schema.json",
  }));
  return dir;
}

test("the command writes a record and then passes once the baseline holds its unknowns", () => {
  const dir = fixture();
  const write = spawnSync("node", [path.join(ROOT, "scripts", "check-image-provenance.mjs"), "--write", "--root", dir], { cwd: ROOT, encoding: "utf8" });
  assert.equal(write.status, 0, write.stderr);
  const baseline = spawnSync("node", [path.join(ROOT, "scripts", "check-image-provenance.mjs"), "--write-baseline", "--root", dir], { cwd: ROOT, encoding: "utf8" });
  assert.equal(baseline.status, 0, baseline.stderr);
  const check = spawnSync("node", [path.join(ROOT, "scripts", "check-image-provenance.mjs"), "--check", "--root", dir], { cwd: ROOT, encoding: "utf8" });
  assert.equal(check.status, 0, check.stderr);
});

test("a new slot the baseline never saw is refused, so a picture cannot arrive with no record", () => {
  const dir = fixture();
  spawnSync("node", [path.join(ROOT, "scripts", "check-image-provenance.mjs"), "--write", "--root", dir], { cwd: ROOT, encoding: "utf8" });
  const check = spawnSync("node", [path.join(ROOT, "scripts", "check-image-provenance.mjs"), "--check", "--root", dir], { cwd: ROOT, encoding: "utf8" });
  assert.equal(check.status, 1);
  assert.match(check.stderr, /slot "a" leaves 5 fact\(s\) unknown/);
});

test("the command fails a file that changed behind its slot", () => {
  const dir = fixture();
  spawnSync("node", [path.join(ROOT, "scripts", "check-image-provenance.mjs"), "--write", "--root", dir], { cwd: ROOT, encoding: "utf8" });
  spawnSync("node", [path.join(ROOT, "scripts", "check-image-provenance.mjs"), "--write-baseline", "--root", dir], { cwd: ROOT, encoding: "utf8" });
  fs.writeFileSync(path.join(dir, "img", "a.svg"), "<svg><!-- swapped --></svg>");
  const check = spawnSync("node", [path.join(ROOT, "scripts", "check-image-provenance.mjs"), "--check", "--root", dir], { cwd: ROOT, encoding: "utf8" });
  assert.equal(check.status, 1);
  assert.match(check.stderr, /a: img\/a\.svg hashed .* \(changed\)/);
});

test("the command fails a slot whose file is not there", () => {
  const dir = fixture();
  spawnSync("node", [path.join(ROOT, "scripts", "check-image-provenance.mjs"), "--write", "--root", dir], { cwd: ROOT, encoding: "utf8" });
  fs.unlinkSync(path.join(dir, "img", "a.svg"));
  const check = spawnSync("node", [path.join(ROOT, "scripts", "check-image-provenance.mjs"), "--check", "--root", dir], { cwd: ROOT, encoding: "utf8" });
  assert.equal(check.status, 1);
  assert.match(check.stderr, /a: img\/a\.svg is not on disk.*\(missing\)/s);
});

test("--write refuses a live slot whose file does not exist", () => {
  const dir = fixture();
  fs.writeFileSync(path.join(dir, "examples-slots.json"), JSON.stringify({ slots: { a: { src: "img/nope.svg" } } }));
  const write = spawnSync("node", [path.join(ROOT, "scripts", "check-image-provenance.mjs"), "--write", "--root", dir], { cwd: ROOT, encoding: "utf8" });
  assert.equal(write.status, 1);
  assert.match(write.stderr, /slot "a" shows img\/nope\.svg, which is not on disk/);
});

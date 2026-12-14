/**
 * What this is: the tests for the scanner that finds an invented approval gate.
 * Why it exists: the scanner must catch a new gate, allow a known old one up to its count, and never hide a file.
 * How to use it: node --test test/approval-gates.test.mjs (also part of npm run verify).
 * Next step: when a new way of writing the same gate shows up, add it to the phrase list and add its case here.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { scan, writeBaseline, readBaseline } from "../scripts/check-approval-gates.mjs";

/** A small repo with one file that holds a phrase and one that does not. */
function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "approval-"));
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  for (const [rel, text] of Object.entries(files)) fs.writeFileSync(path.join(root, rel), text);
  const config = {
    schema: "continuity/approval-phrases@1",
    phrases: ["wait for approval", "requires sign-off"],
    scope: ["scripts"],
    extensions: [".mjs"],
    skip: [{ path: "scripts/skipped.mjs", why: "it is quoted on purpose" }],
  };
  return { root, config };
}

test("a new hit fails and the message names the file, the line and the words", () => {
  const { root, config } = fixture({ "scripts/run.mjs": "// start\n// wait for approval first\n" });
  const result = scan({ root, config, baseline: {} });
  assert.equal(result.ok, false);
  assert.match(result.problems[0], /scripts\/run\.mjs:2: "wait for approval".*Fix: say what to do instead/s);
});

test("a known count allows the same file and a clean file is silent", () => {
  const { root, config } = fixture({ "scripts/run.mjs": "// wait for approval first\n", "scripts/clean.mjs": "// do the work\n" });
  const result = scan({ root, config, baseline: { "scripts/run.mjs": 1 } });
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.counts), ["scripts/run.mjs"]);
});

test("more hits than the baseline allows is a failure", () => {
  const { root, config } = fixture({ "scripts/run.mjs": "// wait for approval\n// wait for approval\n" });
  const result = scan({ root, config, baseline: { "scripts/run.mjs": 1 } });
  assert.equal(result.ok, false);
  assert.equal(result.problems.length, 1);
});

test("a skipped file is left out and the skip is reported", () => {
  const { root, config } = fixture({ "scripts/skipped.mjs": "// wait for approval\n" });
  const result = scan({ root, config, baseline: {} });
  assert.equal(result.ok, true);
  assert.deepEqual(result.skipped, ["scripts/skipped.mjs"]);
});

test("the baseline is written once from the current counts, and may only go down after that", () => {
  const { root, config } = fixture({ "scripts/run.mjs": "// wait for approval\n" });
  const configFile = path.join(root, "scripts", "approval-phrases.json");
  fs.writeFileSync(configFile, JSON.stringify(config));
  const first = writeBaseline({ root, counts: scan({ root, config, baseline: {} }).counts, init: true });
  assert.deepEqual(first, { "scripts/run.mjs": 1 });
  assert.deepEqual(readBaseline(root), { "scripts/run.mjs": 1 });
  assert.throws(() => writeBaseline({ root, counts: { "scripts/run.mjs": 1 }, init: true }), /already there/);
  assert.throws(() => writeBaseline({ root, counts: { "scripts/run.mjs": 2 } }), /only goes down/);
  assert.deepEqual(writeBaseline({ root, counts: {} }), {});
});

test("a row that was never written cannot be added later", () => {
  const { root, config } = fixture({ "scripts/run.mjs": "// wait for approval\n" });
  fs.writeFileSync(path.join(root, "scripts", "approval-phrases.json"), JSON.stringify(config));
  assert.throws(() => writeBaseline({ root, counts: { "scripts/run.mjs": 1 } }), /is not there.*--init-baseline/s);
});

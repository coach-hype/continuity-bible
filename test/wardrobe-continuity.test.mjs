/**
 * What this is: tests for the wardrobe continuity gate, the clothes check.
 * Why it exists: it proves a coat cannot change in one day unseen, even when other people's scenes sit between.
 * How to use it: run node --test test/wardrobe-continuity.test.mjs.
 * Next step: add a test when you add a clothes rule.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkWardrobeContinuity } from "../scripts/gates/check-wardrobe-continuity.mjs";

const GATE = fileURLToPath(new URL("../scripts/gates/check-wardrobe-continuity.mjs", import.meta.url));
const lead = (outer, extra = {}) => ({ story_day: "day-1", layers: { lead: { outer } }, ...extra });
const friend = { story_day: "day-1", layers: { friend: { outer: "grey jacket" } } };
const check = (matrix, options = {}) =>
  checkWardrobeContinuity({ wardrobe: { story_day_matrix: matrix }, editions: [{ order: Object.keys(matrix) }], ...options });
const change = { character: "lead", layer: "outer", from: "tan coat", to: "blue coat", why: "The tan coat got soaked." };

test("a coat change is caught across another person's scenes", () => {
  const result = check({ gate: lead("tan coat"), a: friend, b: friend, train: lead("blue coat") });
  assert.equal(result.ok, false);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /^train changes outer for lead from "tan coat" to "blue coat"\. It was last seen in gate/);
});

test("the same coat passes, and a new day may start in new clothes", () => {
  assert.equal(check({ gate: lead("tan coat"), train: lead("tan coat"), next: lead("blue coat", { story_day: "day-2" }) }).ok, true);
});

test("a layer a scene does not state is skipped, then compared with the last one that did", () => {
  const unstated = { story_day: "day-1", layers: { lead: { footwear: "boots" } } };
  assert.equal(check({ gate: lead("tan coat"), a: unstated, train: lead("tan coat") }).ok, true);
  assert.equal(check({ gate: lead("tan coat"), a: unstated, train: lead("blue coat") }).ok, false);
});

test("a recorded change passes only with a why and the right garments", () => {
  const withRecord = (record) => check({ gate: lead("tan coat"), train: lead("blue coat", { wardrobe_changes: [record] }) });
  assert.equal(withRecord(change).ok, true);
  assert.match(withRecord({ ...change, why: " " }).errors[0], /with no why/);
  assert.equal(withRecord({ ...change, from: "red coat" }).errors.length, 2);
});

test("a record for a change that never happens is refused", () => {
  const result = check({ gate: lead("tan coat"), train: lead("tan coat", { wardrobe_changes: [change] }) });
  assert.match(result.errors[0], /no edition shows/);
});

test("a free-text reason is weak, and its limit may only go down", () => {
  const matrix = { gate: lead("tan coat"), train: lead("blue coat", { wardrobe_transition_reason: "Riding home in a coat." }) };
  assert.match(check(matrix).errors[0], /the limit is 0/);
  assert.equal(check(matrix, { weakLimit: 1 }).ok, true);
  assert.match(check(matrix, { weakLimit: 2 }).errors[0], /lower the limit to 1/);
});

test("every reading order is checked, and one change is reported once", () => {
  const matrix = { gate: lead("tan coat"), dream: lead("blue coat", { story_day: "day-2" }), train: lead("blue coat") };
  const run = (editions) => checkWardrobeContinuity({ wardrobe: { story_day_matrix: matrix }, editions });
  assert.equal(run([{ order: ["dream", "train"] }]).ok, true);
  assert.equal(run([{ order: ["dream", "train"] }, { order: ["gate", "train"] }]).errors.length, 1);
  assert.equal(run([{ order: ["gate", "train"] }, { order: ["gate", "dream", "train"] }]).errors.length, 1);
});

test("clothes with no story day are refused, so they cannot slip past", () => {
  assert.match(check({ gate: lead("tan coat", { story_day: "" }) }).errors[0], /no story_day/);
});

test("the command exits 0, 1 or 2", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wardrobe-"));
  try {
    const write = (name, data) => {
      const file = path.join(dir, name);
      fs.writeFileSync(file, JSON.stringify(data));
      return file;
    };
    const edition = write("edition.json", { order: ["gate", "train"] });
    const run = (...args) => spawnSync(process.execPath, [GATE, ...args], { encoding: "utf8" }).status;
    const good = write("good.json", { story_day_matrix: { gate: lead("tan coat"), train: lead("tan coat") } });
    const bad = write("bad.json", { story_day_matrix: { gate: lead("tan coat"), train: lead("blue coat") } });
    assert.equal(run("--wardrobe", good, "--edition", edition), 0);
    assert.equal(run("--wardrobe", bad, "--edition", edition), 1);
    assert.equal(run("--wardrobe", write("empty.json", {}), "--edition", edition), 2);
    assert.equal(run("--wardrobe", good), 2);
    assert.equal(run("--wardrobe", good, "--edition", edition, "--weak-limit", "x"), 2);
    assert.equal(run("--test"), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

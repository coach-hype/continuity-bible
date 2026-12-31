/**
 * What this is: tests for the amnesiac check: headers, dead pointers, error fixes and baselines.
 * Why it exists: a file with no header or an error with no fix must fail, or the rule is only a promise.
 * How to use it: node --test test/amnesiac.test.mjs. npm run verify runs it too.
 * Next step: add a case here when the amnesiac check learns a new rule.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { run } from "../scripts/check-amnesiac.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const SELF = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/self-explaining.config.json"), "utf8"));
const AMN = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/amnesiac.config.json"), "utf8"));
const HEAD = "/**\n * What this is: a widget helper.\n * Why it exists: widgets need one helper.\n * How to use it: import makeWidget from this file.\n * Next step: run the widget test.\n */\n";

function tempRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "amnesiac-"));
  const self = structuredClone(SELF);
  self.scope = { include: ["src/"], skip_dirs: [] };
  self.exempt = {};
  self.parts_map = undefined;
  delete self.scope_baseline;
  delete self.scope_baseline_about;
  self.baseline = "scripts/self-base.json";
  const amn = structuredClone(AMN);
  amn.scan = ["src/"];
  amn.extensions = [".mjs"];
  amn.skip = {};
  amn.baseline = "scripts/amn-base.json";
  amn.pointer_baseline = "scripts/amn-ptr-base.json";
  const all = { "scripts/self-explaining.config.json": JSON.stringify(self), "scripts/amnesiac.config.json": JSON.stringify(amn), ...files };
  for (const [rel, text] of Object.entries(all)) {
    fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

test("a planted file with no header fails the amnesiac check", () => {
  const dir = tempRepo({ "src/widget.mjs": "export const x = 1;\n" });
  const { problems } = run(dir);
  assert.ok(problems.some((p) => p.startsWith("src/widget.mjs:") && p.includes('"What this is"')), problems.join("\n"));
});

test("an error that never says the fix fails, and adding Fix passes", () => {
  const dir = tempRepo({ "src/widget.mjs": `${HEAD}export function makeWidget() { throw new Error("widget failed badly"); }\n` });
  const bad = run(dir);
  assert.ok(bad.problems.some((p) => p.includes("src/widget.mjs:7: an error never says the fix")), bad.problems.join("\n"));
  fs.writeFileSync(path.join(dir, "src/widget.mjs"), `${HEAD}export function makeWidget() { throw new Error("widget failed badly. Fix: pass a widget name."); }\n`);
  assert.deepEqual(run(dir).problems, []);
});

test("a header that names a missing file fails, and a real file passes", () => {
  const missing = HEAD.replace("a widget helper.", "a widget helper that reads data/missing.json.");
  const dir = tempRepo({ "src/widget.mjs": missing });
  const bad = run(dir);
  assert.ok(bad.problems.some((p) => p.includes("its header names data/missing.json")), bad.problems.join("\n"));
  fs.mkdirSync(path.join(dir, "data"), { recursive: true });
  fs.writeFileSync(path.join(dir, "data/missing.json"), "{}\n");
  assert.deepEqual(run(dir).problems, []);
});

test("old errors and pointers sit in shrink-only baselines that fail a new one", () => {
  const dir = tempRepo({ "src/widget.mjs": `${HEAD}export function makeWidget() { throw new Error("widget failed badly"); }\n` });
  assert.deepEqual(run(dir, { mode: "write" }).problems, []);
  assert.deepEqual(run(dir).problems, []);
  fs.writeFileSync(path.join(dir, "src/other.mjs"), `${HEAD.replace(/widget/g, "gadget")}export function makeGadget() { throw new Error("gadget failed badly"); }\n`);
  const bad = run(dir);
  assert.ok(bad.problems.some((p) => p.startsWith("src/other.mjs:")), bad.problems.join("\n"));
});

/**
 * What this is: the tests for the pipeline entry point, scripts/ci.mjs.
 * Why it exists: the fast lane must only pick steps out of verify. These cases prove a step that is not in verify is
 *   refused, so the two lists can never drift apart.
 * How to use it: node --test test/ci.test.mjs (also part of npm run verify).
 * Next step: when a new check joins verify and the fast lane, add it to the fixture here.
 */
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { verifySteps, fastSteps, planFor, readStatus, runStep } from "../scripts/ci.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const pkg = { scripts: { verify: "node a.mjs && node b.mjs && node --test --test-concurrency=1" } };
const config = { schema: "continuity/ci@1", fast: ["node a.mjs"] };

test("the steps of verify are read in order", () => {
  assert.deepEqual(verifySteps(pkg), ["node a.mjs", "node b.mjs", "node --test --test-concurrency=1"]);
});

test("a verify step that is missing is an error, never an empty pass", () => {
  assert.throws(() => verifySteps({ scripts: {} }), /verify step is missing or empty/);
});

test("the fast lane keeps only steps that are in verify, in verify order", () => {
  assert.deepEqual(fastSteps({ pkg, config }), ["node a.mjs"]);
});

test("a fast step that is not in verify is refused, with the fix in the message", () => {
  assert.throws(() => fastSteps({ pkg, config: { schema: "continuity/ci@1", fast: ["node nope.mjs"] } }), /not a step of npm run verify.*Fix:/s);
});

test("a config with the wrong schema is refused", () => {
  assert.throws(() => fastSteps({ pkg, config: { schema: "other", fast: [] } }), /expected continuity\/ci@1/);
});

test("the plan names what it will run and why", () => {
  assert.equal(planFor({ pkg, config }).steps.length, 3);
  assert.match(planFor({ pkg, config }).why, /every step of verify/);
  assert.equal(planFor({ pkg, config, fast: true }).steps.length, 1);
  assert.match(planFor({ pkg, config, fast: true }).why, /taken from verify/);
});

test("the index is current only when status says stale is false", () => {
  assert.deepEqual(readStatus('{"stale":false,"why":null}'), { stale: false, why: null });
  assert.equal(readStatus('{"stale":true,"why":"the inputs changed"}').why, "the inputs changed");
  assert.equal(readStatus("not json").stale, true);
});

test("a step reports its own exit code and output", () => {
  const ok = runStep({ root: ROOT, step: "exit 0" });
  assert.equal(ok.ok, true);
  const bad = runStep({ root: ROOT, step: "echo boom && exit 3" });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 3);
  assert.match(bad.output, /boom/);
});

test("the CLI lists its steps and exits 0", () => {
  const result = spawnSync("node", ["scripts/ci.mjs", "--list"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /step\(s\): every step of verify/);
});

test("the CLI refuses an unknown argument with exit 2", () => {
  const result = spawnSync("node", ["scripts/ci.mjs", "--nope"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(result.status, 2);
});

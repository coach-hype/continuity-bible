// What this is: tests for the production state core, gate and command.
// Why it exists: the spine record must reject stale files, rejected references and a maker who judges its own work.
// How to use it: run node --test test/production-state.test.mjs.
// Next step: run npm run verify before you commit.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validate } from "../core/registry.mjs";
import { open } from "../core/spine.mjs";
import { applyMutation } from "../core/store.mjs";
import { checkProductionRecord, compiledJob, compiledPromptHash, nextState, resolveRequiredReferences, sha256Hex } from "../core/production-state.mjs";
import { run as productionGate, loadProductionConfig } from "../scripts/gates/g36-production-state.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURE = path.join(ROOT, "scripts/fixtures/gates/g36-production-state");
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/production-state.config.json"), "utf8"));
const SCHEMA = JSON.parse(fs.readFileSync(path.join(ROOT, "schemas/continuity/production-state.v1.schema.json"), "utf8"));

function copyFixture(kind = "valid") {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "production-state-")));
  fs.cpSync(path.join(FIXTURE, kind), dir, { recursive: true });
  return dir;
}

function readRecord(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, "registry/production-state.json"), "utf8"));
}

function writeRecord(dir, record) {
  fs.writeFileSync(path.join(dir, "registry/production-state.json"), `${JSON.stringify(record, null, 2)}\n`);
}

function problemsFor(dir, record = readRecord(dir)) {
  const shape = validate(SCHEMA, record, "$", SCHEMA);
  return checkProductionRecord(record, { config: CONFIG, schemaProblems: shape, readBytes: (rel) => fs.readFileSync(path.join(dir, rel)) });
}

test("the state machine allows only the configured moves", () => {
  assert.equal(nextState("planned", "compile", CONFIG), "prompt_ready");
  assert.equal(nextState("rendered", "accept", CONFIG), "accepted");
  assert.equal(nextState("held", "compile", CONFIG), "prompt_ready");
  assert.throws(() => nextState("planned", "accept", CONFIG), /cannot accept from planned/);
  assert.throws(() => nextState("rejected", "accept", CONFIG), /cannot accept from rejected/);
});

test("the valid fixture passes and the invalid fixture fails on the decision hash", () => {
  const valid = copyFixture("valid");
  const invalid = copyFixture("invalid");
  try {
    assert.deepEqual(problemsFor(valid), []);
    assert.ok(problemsFor(invalid).some((p) => /decision\.sha256/.test(p)));
  } finally {
    fs.rmSync(valid, { recursive: true, force: true });
    fs.rmSync(invalid, { recursive: true, force: true });
  }
});

test("the gate reads the opened spine and ignores a later file swap", () => {
  const dir = copyFixture("valid");
  try {
    const spine = open(dir, { allowPartial: true });
    assert.deepEqual(productionGate(spine).problems, []);
    const decoy = readRecord(dir);
    decoy.shots["01"].decision.sha256 = "0".repeat(64);
    writeRecord(dir, decoy);
    assert.deepEqual(productionGate(spine).problems, [], "the injected spine must keep the old record");
    assert.ok(productionGate(open(dir, { allowPartial: true })).problems.length > 0, "a fresh open sees the changed record");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a changed picture, plan or derived file fails the gate", () => {
  const dir = copyFixture("valid");
  try {
    fs.appendFileSync(path.join(dir, "assets/shot-01-v1.png"), "x");
    assert.ok(problemsFor(dir).some((p) => /file .*hashes/.test(p)));
    fs.appendFileSync(path.join(dir, "scene-plan.json"), "\n");
    assert.ok(problemsFor(dir).some((p) => /plan file .*hashes/.test(p)));
    fs.appendFileSync(path.join(dir, "review.html"), "<p>stale</p>\n");
    assert.ok(problemsFor(dir).some((p) => /file review\.html hashes/.test(p)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a rejected or held picture cannot be used as a reference", () => {
  const dir = copyFixture("valid");
  try {
    const record = readRecord(dir);
    record.references["ref-identity"].state = "rejected";
    record.references["ref-identity"].reason = "wrong person";
    assert.ok(resolveRequiredReferences(record, "01").problems.some((p) => /not approved/.test(p)));
    const held = readRecord(dir);
    held.shots["01"].state = "held";
    assert.ok(resolveRequiredReferences(held, "02").problems.some((p) => /not accepted/.test(p)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an illegal history jump, too many attempts, and a maker who checks its own work fail", () => {
  const dir = copyFixture("valid");
  try {
    const jump = readRecord(dir);
    jump.shots["01"].history[1].from = "planned";
    assert.ok(problemsFor(dir, jump).some((p) => /from is planned, but the state is prompt_ready/.test(p)));

    const over = readRecord(dir);
    over.shots["01"].attempts = CONFIG.max_attempts + 1;
    assert.ok(problemsFor(dir, over).some((p) => /above the limit/.test(p)));

    const same = readRecord(dir);
    same.shots["01"].current.maker = "independent-checker";
    assert.ok(problemsFor(dir, same).some((p) => /maker and checker are the same/.test(p)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the compiled job hash changes when the plan or a reference changes", () => {
  const dir = copyFixture("valid");
  try {
    const record = readRecord(dir);
    const job = compiledJob(record, "02");
    assert.deepEqual(job.problems, []);
    assert.equal(record.shots["01"].current.refs[0].role, "identity");
    const before = compiledPromptHash(record, "01").hash;
    const changed = structuredClone(record);
    changed.references["ref-identity"].role = "style";
    assert.notEqual(compiledPromptHash(changed, "01").hash, before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the store refuses a bad production state change and restores the file", async () => {
  const dir = copyFixture("valid");
  const file = path.join(dir, "registry/production-state.json");
  const original = fs.readFileSync(file);
  try {
    const bad = readRecord(dir);
    bad.shots["01"].decision.sha256 = "0".repeat(64);
    await assert.rejects(
      () => applyMutation({ root: dir, op: "production-test", author: "agent:test", reason: "prove the store refuses a bad acceptance", changes: [{ path: "registry/production-state.json", value: bad }] }),
      /decision\.sha256|refused/,
    );
    assert.equal(Buffer.compare(fs.readFileSync(file), original), 0, "the store must restore the bytes after a refusal");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the command reports status, checks, and compiles a job", () => {
  const cli = path.join(ROOT, "scripts/production-state.mjs");
  const status = JSON.parse(execFileSync(process.execPath, [cli, "status", "--root", ROOT, "--json"], { encoding: "utf8" }));
  assert.equal(status.ok, true);
  assert.equal(status.scene_id, "example-room");
  const job = JSON.parse(execFileSync(process.execPath, [cli, "compile", "--root", ROOT, "--shot", "02", "--json"], { encoding: "utf8" }));
  assert.match(job.prompt_sha256, /^[a-f0-9]{64}$/);
  assert.equal(job.refs[0].role, "shot_output");
  const check = spawnSync(process.execPath, [cli, "check", "--root", ROOT], { encoding: "utf8" });
  assert.equal(check.status, 0, check.stderr);
  const gateTest = spawnSync(process.execPath, [path.join(ROOT, "scripts/gates/g36-production-state.mjs"), "--root", ROOT, "--test"], { encoding: "utf8" });
  assert.equal(gateTest.status, 0, gateTest.stderr);
});

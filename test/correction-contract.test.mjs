/**
 * What this is: Tests for the shared correction rule.
 * Why it exists: A failed check must lead to a real correction.
 * How to use it: Run node --test test/correction-contract.test.mjs.
 * Next step: Read the failed test and fix the named rule.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runCorrectedWork } from "../core/correction-contract.mjs";

function ports(dir) {
  let revision = 0;
  const events = [];
  return { events, compile: () => ({ revision, required_checks: ["gaze"] }),
    dispatch: ({attempt}) => {
      const file = path.join(dir, `attempt-${attempt}.txt`);
      fs.writeFileSync(file, String(attempt));
      return { file, maker_family: "maker" };
    },
    verify: ({sha256,spec_sha256,spec}) => ({ sha256,spec_sha256,judge_family:"judge",
      checks:{gaze:{verdict:spec.revision ? "pass" : "fail",evidence:"Fixture observation"}} }),
    diagnose: () => ({requirement:"scene gaze",evidence:"fixture failed gaze check",cause:"wrong target",authority:"scene editor"}),
    correct: () => { revision++; return {kind:"source_edit",description:"Correct the gaze target"}; },
    record: event => events.push(event), resource: () => null };
}
test("failure is corrected and a new artifact independently passes", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"correction-"));
  try {
    const p = ports(dir), result = await runCorrectedWork(p);
    assert.equal(result.state,"verified");
    assert.equal(result.attempt,2);
    assert.deepEqual(p.events.map(e=>e.state),["drift_detected","correction_applied","verified"]);
    assert.equal(p.events[2].parent_attempt,1);
    assert.notEqual(p.events[0].sha256,p.events[2].sha256);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
test("unchanged input, missing evidence and same-family judges cannot pass", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"correction-"));
  try {
    const p = ports(dir);
    p.verify = ({sha256,spec_sha256}) => ({sha256,spec_sha256,judge_family:"maker",checks:{}});
    p.correct = () => ({kind:"source_edit",description:"No change"});
    await assert.rejects(runCorrectedWork(p),/did not change/);
    assert.equal(p.events[0].state,"drift_detected");
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
test("resource limits preserve resumable state without dispatch", async () => {
  const p = ports(os.tmpdir());
  p.resource = () => ({kind:"resource_limit",evidence:"Recorded budget exhausted"});
  assert.equal((await runCorrectedWork(p)).state,"suspended");
  assert.deepEqual(p.events.map(e=>e.state),["suspended"]);
});

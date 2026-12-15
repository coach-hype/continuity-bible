/**
 * What this is: Tests for the spatial shot check.
 * Why it exists: A wrong view or action must fail the check.
 * How to use it: Run node --test test/shot-spatial.test.mjs.
 * Next step: Read the failed test and fix the named rule.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileSpatialScene, project, spatialPrompt } from "../core/shot-spatial.mjs";
import { checkShotSpatial } from "../scripts/gates/check-shot-spatial.mjs";

const fixture = JSON.parse(fs.readFileSync(new URL("../examples/continuity/spatial-scene.json", import.meta.url)));
const copy = () => structuredClone(fixture);

test("action state, projection, hidden chair and motivated POV return", () => {
  const c = compileSpatialScene(copy());
  assert.deepEqual(c.errors, []);
  assert.equal(c.shots[0].state.b.seat, undefined);
  assert.equal(c.shots[1].state.b.seat, "chair-b");
  assert.equal(c.shots[1].state.a.gaze_target, "phone");
  assert.equal(c.shots[2].camera_side, "positive");
  assert.equal(c.shots[3].camera_side, "negative");
  assert.match(spatialPrompt(c.shots[1]), /a looking at phone/);
  assert.ok(project([-1, 0], {position:[0,-3],target:[0,0]}).x < 0);
});

test("reject unexplained crossing, missing return, moved fixed chair and contradictory gaze", () => {
  for (const mutate of [
    s => { delete s.shots[2].pov_of; },
    s => { s.shots.pop(); },
    s => { s.shots[0].action.effects.push({entity:"chair-a",field:"position",value:[4,0]}); },
    s => { s.shots[1].evidence[0].relation.object = "b"; },
    s => { s.shots[1].evidence[0].visibility = "out-of-frame"; },
    s => { s.shots[0].action.requires[0].equals = "chair-b"; }
  ]) {
    const s = copy(); mutate(s);
    assert.equal(compileSpatialScene(s).ok, false);
  }
});

test("inspection binds actual file, contract, judge and required evidence", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spatial-test-"));
  const file = path.join(dir, "image.png"); fs.writeFileSync(file, "fixture");
  const adapter = ({sha256,question}) => ({question_id:question.id,question_version:question.version,
    image_sha256:sha256,model_id:"judge",answer:{verdict:"pass",contract_sha256:question.context.contract_sha256,evidence:"fixture observation"}});
  try {
    const input = {scene:copy(),shotId:"share",file,adapter,makerFamily:"maker",judgeFamily:"judge-family",judgeModel:"judge"};
    assert.equal((await checkShotSpatial(input)).ok, true);
    assert.equal((await checkShotSpatial({...input,judgeFamily:"maker"})).ok, false);
    assert.equal((await checkShotSpatial({...input,adapter: x => ({...adapter(x),image_sha256:"0".repeat(64)})})).ok, false);
    assert.equal((await checkShotSpatial({...input,adapter: x => ({...adapter(x),answer:{verdict:"unknown"}})})).ok, false);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test("a close view may hide a chair but cannot hide a required wrist", () => {
  const s = copy(), shot = s.shots[1];
  s.entities.wrist = { position: [0.8, 0], mobility: "movable" };
  shot.action.during.push({ entity: "a", field: "contact", value: "wrist", reason: "The hand touches the wrist." });
  shot.evidence.push({ id: "wrist-contact", relation: { subject: "a", predicate: "touches", object: "wrist" },
    visibility: "out-of-frame", required: true });
  assert.equal(compileSpatialScene(s).ok, false);
  shot.evidence.at(-1).required = false;
  const result = compileSpatialScene(s);
  assert.equal(result.ok, true);
  assert.ok(result.shots[1].questions.every(q => !q.id.includes("chair") && q.id !== "wrist-contact"));
});

// shot-list.test.mjs: tests for the shot list check (scripts/check-shot-list.mjs) and the MOUTH and SOUND prompt lines.
// What this is: the proof that the shot list check passes the worked music video example and fails each kind of gap.
// Why it exists: a check that never fails proves nothing. Each test leaves out one required field and expects the message.
// How to use it: run node --test test/shot-list.test.mjs. npm test runs it too.
// Next step: when you add a field to scripts/shot-list-profiles.v1.json, add a test here that leaves it out.
import test from "node:test";
import assert from "node:assert/strict";
import { readJson } from "../scripts/lib.mjs";
import { checkShotList, resolveProfile, PROFILES_FILE } from "../scripts/check-shot-list.mjs";
import { checkVoiceMap } from "../scripts/check-vocal.mjs";
import { mouthLines } from "../scripts/compile-shot.mjs";

const DIR = "examples/music-video";
const map = () => structuredClone(readJson(`${DIR}/voice-map.json`));
const sheet = () => structuredClone(readJson(`${DIR}/shot-sheet.json`));
const shot = (s, id) => s.scenes.song.shots.find((x) => x.id === id);
const found = (s, m = map()) => checkShotList(s, { map: m }).problems.join("\n");

test("the worked example fills every field of the music video profile", () => {
  assert.deepEqual(checkShotList(sheet(), { map: map() }).problems, []);
});

test("the music video profile keeps every film field and adds its own", () => {
  const p = resolveProfile(readJson(PROFILES_FILE), "music-video");
  const fields = p.shot.map((f) => f.field);
  for (const f of ["size", "camera.elevation_deg", "camera.lens_equiv_mm", "camera.camera_move", "action", "purpose", "vocal.mouth"]) assert.ok(fields.includes(f), f);
  assert.deepEqual(p.scene.map((f) => f.field), ["location", "lighting"]);
});

test("a sheet with no profile is told to set one", () => {
  const s = sheet();
  delete s.profile;
  assert.match(found(s), /no profile/);
});

test("a shot with no lens or no movement fails", () => {
  const s = sheet();
  delete shot(s, "2").camera.lens_equiv_mm;
  delete shot(s, "3").camera.camera_move;
  const f = found(s);
  assert.match(f, /shot 2: Lens \(camera\.lens_equiv_mm\) is empty/);
  assert.match(f, /shot 3: Movement \(camera\.camera_move\) is empty/);
});

test("a performance shot needs a subject, a mood shot does not", () => {
  const s = sheet();
  assert.equal(shot(s, "1").characters, undefined);
  shot(s, "2").characters = [];
  delete shot(s, "2").vocal;
  const f = found(s);
  assert.match(f, /shot 2: Subject \(characters\) is empty/);
  assert.doesNotMatch(f, /shot 1: Subject/);
});

test("a scene with no light fails", () => {
  const s = sheet();
  delete s.scenes.song.lighting;
  assert.match(found(s), /scene song: Lighting \(lighting\) is empty/);
});

test("every part of the song needs a shot", () => {
  const m = map();
  m.sections.push({ id: "bridge", kind: "bridge", start_s: 19, end_s: 20 });
  const s = sheet();
  shot(s, "5").vocal.song_out_s = 18;
  assert.match(found(s, m), /section bridge \(bridge, 19-20 s\) has no shot/);
  delete m.sections;
  assert.match(found(s, m), /voice map: no sections/);
});

test("song sections must not overlap", () => {
  const m = map();
  m.sections[1].start_s = 5;
  assert.match(checkVoiceMap(m).join("\n"), /section verse-1: starts at 5 s, before the section above it ends at 6 s/);
});

test("a shot with a vocal block gets MOUTH and SOUND lines, a shot without gets none", () => {
  const lines = mouthLines(shot(sheet(), "5").vocal);
  assert.match(lines[0], /^MOUTH: Lips stay closed/);
  assert.match(lines[1], /^SOUND: Give the maker no sound/);
  assert.deepEqual(mouthLines(undefined), []);
});

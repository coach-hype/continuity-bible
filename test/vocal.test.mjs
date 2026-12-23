// vocal.test.mjs: tests for the vocal check (scripts/check-vocal.mjs) and the voice map page (scripts/voice-map-page.mjs).
// What this is: the proof that the vocal check passes the worked music video example and fails each kind of wrong mouth.
// Why it exists: a check that never fails proves nothing. Each test breaks one rule and expects the matching message.
// How to use it: run node --test test/vocal.test.mjs. npm test runs it too.
// Next step: when you add a rule to scripts/check-vocal.mjs, add a test here that breaks it.
import test from "node:test";
import assert from "node:assert/strict";
import { readJson } from "../scripts/lib.mjs";
import { checkVoiceMap, checkVocalShots, guardFor, heardBetween } from "../scripts/check-vocal.mjs";
import { buildPage } from "../scripts/voice-map-page.mjs";

const DIR = "examples/music-video";
const map = () => structuredClone(readJson(`${DIR}/voice-map.json`));
const sheet = () => structuredClone(readJson(`${DIR}/shot-sheet.json`));
const shot = (s, id) => s.scenes.song.shots.find((x) => x.id === id);
const problems = (m, s) => [...checkVoiceMap(m), ...checkVocalShots(m, s).problems];

test("the worked example passes", () => {
  assert.deepEqual(problems(map(), sheet()), []);
});

test("a shot hears the voices sung inside its song times", () => {
  assert.deepEqual(heardBetween(map(), 9, 12).voices, { low: 4 });
  assert.deepEqual(heardBetween(map(), 0, 6).voices, {});
});

test("a line needs one voice id per word, from the map", () => {
  const m = map();
  m.lines[0].word_voices.pop();
  m.lines[1].word_voices[0] = "choir";
  const found = checkVoiceMap(m).join("\n");
  assert.match(found, /4 words but 3 voice ids/);
  assert.match(found, /names voice "choir", which is not in voices/);
});

test("a face that mouths a voice nobody sings in its shot is phantom lip motion", () => {
  const s = sheet();
  shot(s, "2").vocal.voice = "low";
  assert.match(problems(map(), s).join("\n"), /phantom lip motion/);
});

test("the wrong face singing a voice fails", () => {
  const s = sheet();
  Object.assign(shot(s, "2").vocal, { performer: "{{alex-rivera}}" });
  shot(s, "2").characters = ["{{alex-rivera}}"];
  assert.match(problems(map(), s).join("\n"), /wrong-speaker error/);
});

test("a performer must be in the shot", () => {
  const s = sheet();
  shot(s, "2").characters = [];
  assert.match(problems(map(), s).join("\n"), /is not in the shot's characters/);
});

test("a closed mouth while a voice is heard must not give the maker sound", () => {
  const s = sheet();
  shot(s, "5").vocal.generator_audio = "full";
  assert.match(problems(map(), s).join("\n"), /set generator_audio to none/);
});

test("a singing shot needs a way to match the mouth", () => {
  const s = sheet();
  shot(s, "2").vocal.sync_pass = "none";
  assert.match(problems(map(), s).join("\n"), /nothing matches the mouth to the voice/);
});

test("every sung line needs a shot that says what the mouths do", () => {
  const s = sheet();
  delete shot(s, "3").vocal;
  assert.match(problems(map(), s).join("\n"), /voice map line 2 .* falls in no shot/);
});

test("guard lines are positive and name the performer", () => {
  const g = guardFor(shot(sheet(), "2").vocal);
  assert.match(g.prompt[0], /\{\{jordan-lee\}\} sings/);
  const closed = guardFor(shot(sheet(), "5").vocal);
  assert.ok(closed.prompt.every((p) => !/\bno (singing|talking|lip)/i.test(p)), "closed-mouth lines must say what the mouth does, not what it must not do");
});

test("the tagging page carries every line and voice of the map", () => {
  const html = buildPage(map());
  for (const l of map().lines) assert.ok(html.includes(JSON.stringify(l.words[0]).slice(1, -1)), `line ${l.id} is on the page`);
  assert.match(html, /Low voice/);
  assert.doesNotMatch(html, /<script src=/, "the page loads nothing from the web");
});

test("the tagging page explains itself and has a brush for every voice", () => {
  const m = map();
  const html = buildPage(m);
  for (const h of ["What this is", "Why it exists", "How to use it", "Next step"]) assert.match(html, new RegExp(`<dt>${h}</dt>`), `the page says ${h}`);
  assert.equal((html.match(/class="brush v\d+"/g) || []).length, Object.keys(m.voices).length, "one brush per voice in the map");
  assert.match(html, /Not sure/);
  assert.doesNotMatch(html, /<link [^>]*href="https?:/, "no web fonts or styles, so it works offline");
});

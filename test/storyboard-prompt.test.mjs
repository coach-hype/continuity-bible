/**
 * storyboard-prompt.test.mjs: tests for scripts/storyboard-prompt.mjs.
 *
 * What this is: the tests for the one prompt that has a picture maker draw a whole storyboard.
 * Why it exists: the prompt must carry every shot and every style rule, or the storyboard drifts from the plan.
 * How to use it: run node --test test/storyboard-prompt.test.mjs, or npm run verify for every check.
 * Next step: if the example prompt is stale, run node scripts/storyboard-prompt.mjs examples/music-video.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildStoryboardPrompt, barBeat, STYLES_FILE, PROMPT_FILE } from "../scripts/storyboard-prompt.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const EX = path.join(ROOT, "examples", "music-video");
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const sheet = () => read(path.join(EX, "shot-sheet.json"));
const map = () => read(path.join(EX, "voice-map.json"));
const style = () => read(STYLES_FILE).styles["doll-diorama"];

test("the prompt explains itself, then carries every style rule and every shot in song order", () => {
  const text = buildStoryboardPrompt(sheet(), map(), style());
  for (const h of ["What this is:", "Why it exists:", "How to use it:", "Next step:"]) assert.ok(text.includes(h), `the prompt says ${h}`);
  for (const r of style().rules) assert.ok(text.includes(r), "every style rule is in the prompt");
  const shots = [...text.matchAll(/^\d+\. Shot (\S+), /gm)].map((m) => m[1]);
  const total = Object.values(sheet().scenes).reduce((n, s) => n + s.shots.length, 0);
  assert.equal(shots.length, total, "one line per shot");
  assert.doesNotMatch(text, /\{\{/, "every character token is turned into a name");
});

test("style rules say what the picture shows", () => {
  for (const r of style().rules) assert.doesNotMatch(r, /\b(never|don't|do not|no human)\b/i, `positive rule: ${r}`);
});

test("bar and beat come from the voice map's tempo", () => {
  const song = { bpm: 120, beats_per_bar: 4, first_downbeat_s: 6 };
  assert.equal(barBeat(song, 6), "bar 1, beat 1");
  assert.equal(barBeat(song, 8.5), "bar 2, beat 2");
  assert.equal(barBeat({}, 8), "");
});

test("the example prompt is current", () => {
  assert.equal(fs.readFileSync(path.join(EX, PROMPT_FILE), "utf8"), buildStoryboardPrompt(sheet(), map(), style()));
});

// music-video-maker.test.mjs: tests for the music video maker (scripts/music-video-core.mjs and scripts/music-video-maker.mjs).
// What this is: the proof that the maker's output passes the same checks a hand-made voice map and shot sheet must pass.
// Why it exists: the maker page and the command line both run the core, so one wrong rule here would put a wrong
//   mouth or a missing field into every music video made with it.
// How to use it: run node --test test/music-video-maker.test.mjs. npm test runs it too.
// Next step: when you add a step or rule to scripts/music-video-core.mjs, add a test here that would catch it breaking.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readJson } from "../scripts/lib.mjs";
import * as core from "../scripts/music-video-core.mjs";
import { checkVoiceMap, checkVocalShots, GUARDS_FILE } from "../scripts/check-vocal.mjs";
import { checkShotList, resolveProfile, PROFILES_FILE } from "../scripts/check-shot-list.mjs";
import { buildMakerPage, buildFolder, checkFolder, PAGE_FILE } from "../scripts/music-video-maker.mjs";

const SAMPLE = "examples/music-video/sample-project.json";
const project = () => Object.assign(core.emptyProject(), structuredClone(readJson(SAMPLE)));
const quiet = { log: () => {} };

test("timed lyrics are read from LRC, subtitles, CSV and plain lines", () => {
  const lrc = core.parseTimedLyrics("[ti:x]\n[00:04.00]Sun comes up\n[00:08.50]I keep walking\n[00:13.00]\n", { duration_s: 20 });
  assert.deepEqual(lrc.lines, [{ start_s: 4, end_s: 8.5, text: "Sun comes up" }, { start_s: 8.5, end_s: 13, text: "I keep walking" }]);
  const srt = core.parseTimedLyrics("1\n00:00:04,000 --> 00:00:08,000\nSun comes up\n\n2\n00:00:08,500 --> 00:00:12,000\nI keep\nwalking\n");
  assert.deepEqual(srt.lines.map((l) => [l.start_s, l.end_s, l.text]), [[4, 8, "Sun comes up"], [8.5, 12, "I keep walking"]]);
  const csv = core.parseTimedLyrics('start,end,text\n4,8,"Sun, comes up"\n0:08.5,0:12,I keep walking');
  assert.deepEqual(csv.lines.map((l) => l.text), ["Sun, comes up", "I keep walking"]);
  const plain = core.parseTimedLyrics("0:04 Sun comes up\n0:08.5-0:12 I keep walking\nno time here", { duration_s: 20 });
  assert.deepEqual(plain.lines.map((l) => [l.start_s, l.end_s]), [[4, 8.5], [8.5, 12]]);
  assert.deepEqual(plain.skipped, ["no time here"]);
});

test("the sample project builds a voice map and shot sheet that pass every check", () => {
  const p = project();
  const map = core.buildVoiceMap(p);
  const sheet = core.buildShotSheet(p, map);
  assert.deepEqual(checkVoiceMap(map), []);
  assert.deepEqual(checkVocalShots(map, sheet).problems, []);
  assert.deepEqual(checkShotList(sheet, { map }).problems, []);
});

test("a fresh plan for any cast passes every check", () => {
  const p = project();
  p.people = [{ name: "Ana" }, { name: "Bo" }, { name: "Cy" }];
  p.lines = p.lines.map((l, i) => ({ ...l, voice: ["ana", "bo", "everyone", "cy"][i % 4], word_voices: undefined }));
  p.places = [{ name: "a beach", light: "day-hard", from: "behind them" }];
  p.parts = [];
  const map = core.buildVoiceMap(p);
  p.shots = core.planShots(map, { places: core.placesOf(p.places), max_s: 5 });
  assert.ok(p.shots.every((s) => s.out_s - s.in_s <= 5 + 1e-9), "no shot is longer than max_s");
  const sheet = core.buildShotSheet(p, map);
  assert.deepEqual([...checkVocalShots(map, sheet).problems, ...checkShotList(sheet, { map }).problems], []);
  assert.deepEqual(map.sections.map((s) => s.kind), ["intro", "verse", "outro"]);
});

test("the mouth rule: the owner of the voice you hear sings; everyone else keeps lips closed", () => {
  const map = core.buildVoiceMap(project());
  const line = map.lines[1];
  const owner = map.voices[line.word_voices[0]].performers[0].slice(2, -2);
  const other = core.castOf(project().people).map((c) => c.id).find((id) => id !== owner);
  assert.equal(core.mouthFor(map, { in_s: line.start_s, out_s: line.end_s, on_screen: [owner] }).mouth, "sings");
  assert.equal(core.mouthFor(map, { in_s: line.start_s, out_s: line.end_s, on_screen: [owner] }).sync_pass, "after");
  assert.deepEqual(core.mouthFor(map, { in_s: line.start_s, out_s: line.end_s, on_screen: [other] }), { mouth: "closed", generator_audio: "none", sync_pass: "none" });
  assert.equal(core.mouthFor(map, { in_s: line.start_s, out_s: line.end_s, on_screen: [] }).mouth, "unseen");
  assert.equal(core.mouthFor(map, { in_s: line.start_s, out_s: line.end_s, on_screen: [owner], override: "closed" }).mouth, "closed");
});

test("the shot list's columns are the profile's columns", () => {
  const p = project();
  const map = core.buildVoiceMap(p);
  const profile = resolveProfile(readJson(PROFILES_FILE), "music-video");
  const head = core.shotListCsv(core.buildShotSheet(p, map), map, profile).split("\n")[0].split(",");
  for (const f of [...profile.shot, ...profile.scene]) assert.ok(head.includes(f.column), `${f.column} is a column`);
});

test("every prompt has the mouth and sound lines from the vocal guards", () => {
  const p = project();
  const map = core.buildVoiceMap(p);
  const sheet = core.buildShotSheet(p, map);
  const text = core.promptsText(sheet, map, readJson(GUARDS_FILE));
  const blocks = text.split("=== SHOT ").slice(1);
  assert.equal(blocks.length, core.shotsInOrder(sheet).length);
  for (const b of blocks) for (const part of ["CAMERA:", "CHARACTER:", "ACTION:", "SETTING:", "LIGHT:", "MOUTH:", "SOUND:"]) assert.ok(b.includes(part), `${part} in shot ${b.split(" ")[0]}`);
});

test("build and check: the command line makes the same files the page makes, twice in a row", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mv-maker-"));
  assert.deepEqual(buildFolder(SAMPLE, dir, quiet), []);
  const first = Object.fromEntries(["voice-map.json", "shot-sheet.json", "shot-list.csv", "prompts.txt"].map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]));
  assert.deepEqual(checkFolder(dir, quiet), []);
  assert.deepEqual(buildFolder(SAMPLE, dir, quiet), []);
  for (const [f, text] of Object.entries(first)) assert.equal(fs.readFileSync(path.join(dir, f), "utf8"), text, `${f} is the same the second time`);
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "mv-example-"));
  for (const f of ["voice-map.json", "shot-sheet.json"]) fs.copyFileSync(path.join("examples/music-video", f), path.join(copy, f));
  assert.deepEqual(checkFolder(copy, quiet), [], "the hand-made worked example passes too");
});

test("the maker page is current, works offline and carries the core", () => {
  const page = buildMakerPage();
  assert.equal(fs.readFileSync(PAGE_FILE, "utf8"), page, "run node scripts/music-video-maker.mjs page");
  assert.ok(!/<script[^>]+src=|<link[^>]+href=["']https?:/.test(page), "the page loads nothing from the web");
  assert.ok(!/^export /m.test(page), "the core's export words are dropped");
  assert.ok(page.includes("function mouthFor"), "the page runs the same mouth rule");
});

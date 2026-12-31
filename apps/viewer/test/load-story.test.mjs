/**
 * What this is: the tests for the viewer's story loader.
 * Why it exists: the window must never show a guess, hide a changed picture or read outside the story folder.
 * How to use it: node --test apps/viewer/test/load-story.test.mjs. It needs no window and no packages.
 * Next step: a new check in the loader gets a failing case here first.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadStory } from "../lib/load-story.mjs";

const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");
const PIC = "story/art/the-call.png";
function story(t, edit = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "viewer-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = {
    "story.layout.json": { story: "s", registry: "story/registry.json", scenes: { file: "story/scenes.json", key: "scenes" }, editions: "story/editions", places: "story/places", cards: "story/cards.json", provenance: "story/pictures.json", art: { groups: [{ master: "story/art/{name}" }] } },
    "story/registry.json": { characters: { rowan: { name: "Rowan", kind: "person" } } },
    "story/scenes.json": { scenes: { "the-call": { title: "{{rowan}} calls", characters: ["{{rowan}}"], story_day: "day-1", place: "flat", art: ["the-call.png"] } } },
    "story/editions/main.json": { order: ["the-call"] },
    "story/places/flat.json": { name: "The flat" },
    "story/cards.json": { story_days: { "day-1": { label: "Monday" } }, cards: { rowan: { "day-1": { wardrobe: "grey coat" } } } },
    "story/pictures.json": { records: { [PIC]: { slot: "the-call", file: PIC, sha256: sha("one"), source: "approved" } } },
  };
  edit(files);
  for (const [rel, value] of Object.entries(files)) { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof value === "string" ? value : JSON.stringify(value, null, 1)); }
  fs.mkdirSync(path.join(dir, "story/art"), { recursive: true }); fs.writeFileSync(path.join(dir, PIC), "one");
  return dir;
}
const broken = (s) => s.checks.filter((c) => c.level === "break");

test("a whole story loads with names, clothes, place and an approved picture", (t) => {
  const s = loadStory(story(t)), [scene] = s.scenes;
  assert.equal(scene.title, "Rowan calls"); assert.equal(scene.placeName, "The flat"); assert.equal(scene.people[0].wears, "grey coat");
  assert.equal(scene.pictures[0].status, "approved"); assert.deepEqual(broken(s), []);
});
test("a missing day and place are reported as gaps and never filled in", (t) => {
  const s = loadStory(story(t, (f) => { delete f["story/scenes.json"].scenes["the-call"].story_day; delete f["story/scenes.json"].scenes["the-call"].place; }));
  assert.equal(s.scenes[0].day, null); assert.equal(s.scenes[0].placeName, null);
  assert.deepEqual(s.checks.filter((c) => ["day", "place"].includes(c.kind)).map((c) => c.level), ["gap", "gap"]);
});
test("a picture that changed after approval loses its approval", (t) => {
  const dir = story(t); fs.writeFileSync(path.join(dir, PIC), "two, changed");
  const s = loadStory(dir); assert.equal(s.scenes[0].pictures[0].status, "changed"); assert.equal(broken(s).length, 1);
});
test("someone who only speaks in a scene still counts as in it", (t) => {
  const s = loadStory(story(t, (f) => { f["story/registry.json"].characters.ash = { name: "Ash", kind: "person" }; f["story/scenes.json"].scenes["the-call"].dialogue = [{ speaker: "{{ash}}", text: "Hello?" }]; }));
  assert.deepEqual(s.cast.find((c) => c.id === "ash").scenes, ["the-call"]);
});
test("an unknown character is a break, not a guess", (t) => {
  const s = loadStory(story(t, (f) => { f["story/scenes.json"].scenes["the-call"].characters.push("{{nobody}}"); }));
  assert.match(broken(s)[0].title, /"nobody" is not in the registry/);
});
test("a broken file names itself and its line", (t) => {
  assert.throws(() => loadStory(story(t, (f) => { f["story/scenes.json"] = '{\n "scenes": {\n  "a": oops }}'; })), (e) => e.file === "story/scenes.json" && /broken/.test(e.why));
});
test("a path or a link that leaves the folder is never offered to the window", (t) => {
  assert.throws(() => loadStory(story(t, (f) => { f["story.layout.json"].registry = "../../outside.json"; })), /leaves the story folder/);
  const dir = story(t), away = path.join(os.tmpdir(), `away-${process.pid}.png`); fs.writeFileSync(away, "one"); t.after(() => fs.rmSync(away, { force: true }));
  fs.rmSync(path.join(dir, PIC)); fs.symlinkSync(away, path.join(dir, PIC));
  const s = loadStory(dir); assert.deepEqual(s.files, []); assert.equal(s.scenes[0].pictures[0].there, false);
});

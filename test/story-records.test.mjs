/**
 * What this is: tests for the records a story layout names: the period lock, the credit, the picture history and the verdicts.
 * Why it exists: each of these rules must refuse a bad case, or a story could drift and still pass.
 * How to use it: node --test test/story-records.test.mjs
 * Next step: if you add a record key to scripts/story-records.mjs, add its bad case here first.
 */
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { applyMutation } from "../core/store.mjs";
import { compilePanel } from "../scripts/compile-panel.mjs";
import { checkRegistry, loadRegistry, readJson, validate } from "../scripts/lib.mjs";
import { layoutAddPicture, layoutCommit, loadLayout, loadLayoutStory } from "../scripts/mutate.mjs";
import { neverFor } from "../scripts/story-records.mjs";

const GATE = path.resolve("scripts", "mutate.mjs");
const PANEL = path.resolve("scripts", "compile-panel.mjs");
const SHOT = path.resolve("scripts", "compile-shot.mjs");
const PRONOUNS = { subject: "she", object: "her", possessive: "her", possessive_pronoun: "hers", reflexive: "herself", source: "canon.md" };
const LAYOUT = {
  story: "s",
  scenes: { file: "story/scenes.json", key: "scenes" },
  editions: "story/editions",
  parked: { file: "story/parked.json", list: "parked", key: "file" },
  wardrobe: "story/wardrobe.json",
  layouts: { single: {} },
  art: { file: "^[\\w.-]+\\.(png|webp)$", groups: [{ name: "scenes", master: "story/art/{name}", copies: [] }] },
  log: { scope: "s", time_zone: "UTC" },
  places: "story/places",
  setting: "story/setting.json",
  provenance: "story/image-provenance.json",
  rules: { agents: "AGENTS.md", art: "ART.md" },
  credit: { creator: "Example Studio", line: "Art: example.com", url: "https://example.com/", rights: "All rights reserved.", rights_url: "https://example.com/rights", ai_made: true },
};
const SETTING = {
  schema: "setting.v1",
  period: { label: "Late 2020s city life", from: 2026, to: 2029 },
  home_place: "city-flat",
  must_fit: ["smartphones"],
  never: ["flip phones", "vintage cars"],
  exceptions: [{ thing: "vintage cars", why: "A restored classic car", scenes: ["the-drive"] }],
};
const SCENES = {
  "the-call": { layout: "single", characters: ["{{rowan-thorne}}"], picture: "A kitchen at night." },
  "the-drive": { layout: "single", characters: ["{{rowan-thorne}}"], picture: "Two vintage cars on a coast road." },
};
const write = (dir, rel, value) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof value === "string" ? value : `${JSON.stringify(value, null, 2)}\n`); return f; };
const read = (dir, rel) => JSON.parse(fs.readFileSync(path.join(dir, rel), "utf8"));
const sha = (dir, rel) => crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, rel))).digest("hex");

/** A temp story repo that names every record, with one new picture not yet recorded. */
function fixture(t, { layout = {}, setting = SETTING, scenes = SCENES } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "story-records-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  write(dir, "character-registry.json", { characters: { "rowan-thorne": { name: "Rowan", kind: "person", story: "s", role: "lead", pronouns: PRONOUNS } } });
  write(dir, "story/scenes.json", { scenes });
  write(dir, "story/editions/main.json", { order: Object.keys(scenes) });
  write(dir, "story/parked.json", { parked: [] });
  write(dir, "story/wardrobe.json", { characters: {} });
  write(dir, "story/places/city-flat.json", { id: "city-flat" });
  write(dir, "story/setting.json", setting);
  write(dir, "AGENTS.md", "# Rules\n");
  write(dir, "ART.md", "# Look\n");
  write(dir, "story/art/the-call-v1.png", "first picture");
  write(dir, "layout.json", { ...LAYOUT, ...layout });
  return dir;
}
const gate = (dir, ...args) => spawnSync(process.execPath, [GATE, ...args, "--layout", "layout.json"], { cwd: dir, encoding: "utf8" });
const PIC = "story/art/the-call-v1.png";
const BOOK = "story/image-provenance.json";
const addArgs = (file = PIC) => ["add-picture", "--file", file, "--slug", "the-call", "--prompt", "A kitchen at night.", "--tool", "image-tool", "--model", "m1", "--author", "agent:maker", "--reason", "first try"];
const judgeArgs = (verdict, author, file = PIC) => ["judge-picture", "--file", file, "--verdict", verdict, "--author", author, "--reason", "matches the card"];
function ok(r) { assert.equal(r.status, 0, r.stdout + r.stderr); return r; }
function refused(dir, args, pattern, code = 1) {
  const files = ["story/scenes.json", BOOK, "logs/story-mutations.jsonl"];
  const now = () => files.map((f) => (fs.existsSync(path.join(dir, f)) ? sha(dir, f) : null));
  const before = now();
  const r = gate(dir, ...args);
  assert.equal(r.status, code, r.stdout + r.stderr);
  assert.match(r.stderr, pattern);
  assert.deepEqual(now(), before, "a refused change writes nothing");
}

// ---- the layout keys ----

test("a layout may name every record, and verify passes a sound story", (t) => {
  ok(gate(fixture(t), "verify"));
});

test("a named record that is missing or broken fails verify", (t) => {
  const cases = [
    [{ cards: "story/cards.json" }, /story\/cards\.json is missing \(cards in the layout\)/],
    [{ locks: "story/none.json" }, /story\/none\.json is missing \(locks in the layout\)/],
    [{ places: "story/nowhere" }, /story\/nowhere is missing \(places in the layout\)/],
    [{ rules: { art: "LOOK.md" } }, /LOOK\.md is missing \(rules\.art in the layout\)/],
    [{ locks: "story/parked.json" }, /story\/parked\.json: .*missing schema/],
  ];
  for (const [layout, message] of cases) {
    const r = gate(fixture(t, { layout }), "verify");
    assert.equal(r.status, 1, JSON.stringify(layout));
    assert.match(r.stderr, message);
  }
});

test("a layout path that leaves the repo, and a half-filled credit, are usage errors", (t) => {
  const cases = [
    [{ setting: "../setting.json" }, /"setting" must be a path inside the repo/],
    [{ places: "/etc" }, /"places" must be a path inside the repo/],
    [{ rules: { art: "a/../../ART.md" } }, /"rules\.art" must be a path inside the repo/],
    [{ rules: { look: "ART.md" } }, /"rules" has unknown key\(s\) look/],
    [{ credit: { creator: "Me" } }, /"credit": .*missing line/],
    [{ credit: { ...LAYOUT.credit, url: "http://example.com" } }, /"credit": .*url/],
    [{ credit: { ...LAYOUT.credit, ai_made: "yes" } }, /"credit": .*ai_made/],
  ];
  for (const [layout, message] of cases) refused(fixture(t, { layout }), ["verify"], message, 2);
});

// ---- the period lock ----

test("verify fails on each way a period lock can be wrong", (t) => {
  const cases = [
    [{ setting: { ...SETTING, era: "now" } }, /setting\.json: .*unknown field era/],
    [{ setting: { ...SETTING, period: { label: "x", from: 2029, to: 2026 } } }, /period starts in 2029 and ends in 2026/],
    [{ setting: { ...SETTING, home_place: "castle" } }, /home_place "castle" has no file/],
    [{ setting: { ...SETTING, exceptions: [{ thing: "horse carts", why: "x", scenes: ["the-drive"] }] } }, /"horse carts" is not in never/],
    [{ setting: { ...SETTING, exceptions: [{ thing: "vintage cars", why: "x", scenes: ["the-gone"] }] } }, /names scene "the-gone", which is not in the story/],
    [{ setting: { ...SETTING, exceptions: [{ thing: "vintage cars", scenes: ["the-drive"] }] } }, /missing why/],
    [{ setting: { ...SETTING, exceptions: [] } }, /the-drive: picture shows "vintage cars"/],
    [{ scenes: { ...SCENES, "the-call": { ...SCENES["the-call"], picture: "A Flip Phone on a table." } } }, /the-call: picture shows "flip phones"/],
  ];
  for (const [options, message] of cases) {
    const r = gate(fixture(t, options), "verify");
    assert.equal(r.status, 1, String(message));
    assert.match(r.stderr, message);
  }
});

test("never joins the avoid list of a panel prompt, and an exception lifts it in its own scene only", (t) => {
  assert.deepEqual(neverFor(SETTING, "the-call"), ["flip phones", "vintage cars"]);
  assert.deepEqual(neverFor(SETTING, "the-drive"), ["flip phones"]);
  assert.deepEqual(neverFor(null, "the-call"), []);
  assert.equal(compilePanel({ scene: "the-call", setting: SETTING }).assembled_negative_prompt, "flip phones, vintage cars");
  const dir = fixture(t);
  const run = (...args) => spawnSync(process.execPath, [PANEL, "--scene", "the-drive", "--manifest", "story/scenes.json", ...args], { cwd: dir, encoding: "utf8" });
  assert.equal(JSON.parse(ok(run("--setting", "story/setting.json")).stdout).assembled_negative_prompt, "flip phones");
  write(dir, "story/setting.json", { schema: "setting.v1" });
  for (const file of ["story/setting.json", "story/gone.json"]) {
    const r = run("--setting", file);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, "", "a broken period lock never yields a prompt");
  }
});

test("never joins the AVOID line of a shot prompt", (t) => {
  const setting = write(fixture(t), "shot-setting.json", { ...SETTING, exceptions: [] });
  const r = ok(spawnSync(process.execPath, [SHOT, "13-the-porch", "--setting", setting], { encoding: "utf8" }));
  assert.match(r.stdout, /^AVOID: .*flip phones/m);
  assert.doesNotMatch(ok(spawnSync(process.execPath, [SHOT, "13-the-porch"], { encoding: "utf8" })).stdout, /flip phones/);
});

test("a scene with no story day gets an empty day and a gap line, never a made-up one", (t) => {
  const dir = fixture(t);
  const run = () => ok(spawnSync(process.execPath, [PANEL, "--scene", "the-call", "--manifest", "story/scenes.json"], { cwd: dir, encoding: "utf8" }));
  let r = run();
  assert.equal(JSON.parse(r.stdout).continuity.story_day, "");
  assert.match(r.stderr, /gap: scene "the-call" has no story_day/);
  write(dir, "story/scenes.json", { scenes: { "the-call": { ...SCENES["the-call"], story_day: "day-4" } } });
  r = run();
  assert.equal(JSON.parse(r.stdout).continuity.story_day, "day-4");
  assert.equal(r.stderr, "");
});

test("a version 2 registry checks a surface's style lock", (t) => {
  const dir = fixture(t);
  const surfaceFailures = (page) => {
    const file = write(dir, "v2.json", { registry_version: 2, characters: {}, render_surfaces: { page } });
    return checkRegistry(loadRegistry(file)).failures.filter((f) => /page/.test(f));
  };
  assert.deepEqual(surfaceFailures({ name: "Page", style_lock: "ink and wash" }), []);
  assert.match(surfaceFailures({ name: "Page", style_lock: 7 }).join("\n"), /style_lock.*expected string/);
  assert.match(surfaceFailures({ style_lock: "ink" }).join("\n"), /missing name/);
});

// ---- stale writes ----

test("--expect refuses a change when the file is not the one that was read", (t) => {
  const dir = fixture(t);
  const patch = write(dir, "patch.json", { title: "The call" });
  const update = (hash) => ["update-scene", "--slug", "the-call", "--patch", patch, "--author", "agent:a", "--reason", "a title", "--expect", hash];
  const first = sha(dir, "story/scenes.json");
  refused(dir, update("0".repeat(64)), /story\/scenes\.json changed since you read it/);
  refused(dir, update("nope"), /--expect must be a sha256/, 2);
  const done = ok(gate(dir, ...update(first)));
  assert.match(done.stdout, new RegExp(`mutate: hash story/scenes\\.json sha256:${sha(dir, "story/scenes.json")}`), "the new hash is printed for the next change");
  write(dir, "patch.json", { mood: "calm" });
  refused(dir, update(first), /changed since you read it/);
  ok(gate(dir, ...update(`sha256:${sha(dir, "story/scenes.json")}`)));
});

test("--expect works for a story folder too", (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "story-folder-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  fs.cpSync(path.resolve("examples", "story"), path.join(dir, "story"), { recursive: true });
  fs.copyFileSync("character-registry.json", path.join(dir, "character-registry.json"));
  write(dir, "logs/story-mutations.jsonl", "");
  const slug = Object.keys(read(dir, "story/scenes.json").scenes)[0];
  const patch = write(dir, "patch.json", { footnote: "A calm evening." });
  const run = (hash) => spawnSync(process.execPath, [GATE, "update-scene", "story", "--slug", slug, "--patch", patch, "--author", "agent:a", "--reason", "r", "--expect", hash], { cwd: dir, encoding: "utf8" });
  const bad = run("0".repeat(64));
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /scenes\.json changed since you read it/);
  const good = ok(run(sha(dir, "story/scenes.json")));
  assert.match(good.stdout, new RegExp(`mutate: hash story/scenes\\.json sha256:${sha(dir, "story/scenes.json")}`));
});

test("a file changed between the read and the write is never overwritten", async (t) => {
  const dir = fixture(t);
  const story = loadLayoutStory(loadLayout(path.join(dir, "layout.json")));
  const flags = { file: PIC, slug: "the-call", prompt: "p", tool: "t", author: "agent:maker", reason: "r" };
  const plan = layoutAddPicture(story, flags);
  const other = { records: {}, note: "another writer got here first" };
  write(dir, BOOK, other);
  await assert.rejects(layoutCommit({ story, ...plan, flags, command: "add-picture" }), /changed while this change was being made/);
  assert.deepEqual(read(dir, BOOK), other);
  assert.equal(fs.existsSync(path.join(dir, "logs/story-mutations.jsonl")), false);
  await assert.rejects(
    applyMutation({ root: dir, op: "x", author: "agent:a", reason: "r", changes: [{ path: BOOK, value: {}, expect: null }], story: { files: [BOOK] } }),
    /changed while this change was being made/,
  );
});

// ---- pictures and verdicts ----

test("add-picture records a new picture as a draft with its hash, prompt and tool", (t) => {
  const dir = fixture(t);
  ok(gate(dir, ...addArgs()));
  const record = read(dir, BOOK).records[PIC];
  assert.equal(record.source, "draft");
  assert.equal(record.sha256, sha(dir, PIC));
  assert.deepEqual([record.slot, record.file, record.prompt, record.tool, record.model, record.maker], ["the-call", PIC, "A kitchen at night.", "image-tool", "m1", "agent:maker"]);
  assert.deepEqual(validate(readJson(path.resolve("schemas", "image-provenance.v1.schema.json")), read(dir, BOOK)), []);
  ok(gate(dir, "verify"));
});

test("add-picture refuses a missing, foreign, repeated or unnamed picture", (t) => {
  const dir = fixture(t);
  const swap = (flag, value) => addArgs().map((a, i, all) => (all[i - 1] === flag ? value : a));
  const outside = write(fs.mkdtempSync(path.join(os.tmpdir(), "outside-")), "far.png", "far");
  t.after(() => fs.rmSync(path.dirname(outside), { recursive: true, force: true }));
  fs.symlinkSync(outside, path.join(dir, "story/art/link.png"));
  refused(dir, addArgs("story/art/none.png"), /story\/art\/none\.png is not there/);
  refused(dir, addArgs("../far.png"), /is outside the repo/);
  refused(dir, addArgs("story/art/link.png"), /is outside the repo/);
  refused(dir, addArgs("story/scenes.json"), /is not a picture/);
  refused(dir, swap("--slug", "the-gone"), /the-gone is not a scene/);
  refused(dir, addArgs().filter((a, i, all) => a !== "--prompt" && all[i - 1] !== "--prompt"), /needs --prompt or --prompt-file/, 2);
  refused(dir, addArgs().filter((a, i, all) => a !== "--tool" && all[i - 1] !== "--tool"), /needs --tool/, 2);
  ok(gate(dir, ...addArgs()));
  refused(dir, addArgs(), /is already recorded/);
  write(dir, PIC, "swapped bytes");
  refused(dir, addArgs(), /is already recorded.*save it under a new name/s);
  write(dir, "story/art/copy.png", "first picture");
  refused(dir, addArgs("story/art/copy.png"), /is the same picture as story\/art\/the-call-v1\.png/);
  const bare = fixture(t, { layout: { provenance: undefined } });
  refused(bare, addArgs(), /the layout names no "provenance" file/, 2);
});

test("only someone else can judge a picture", (t) => {
  const dir = fixture(t);
  refused(dir, judgeArgs("approved", "agent:checker"), /has no record/);
  ok(gate(dir, ...addArgs()));
  for (const self of ["agent:maker", "agent:Maker", "human:maker"]) refused(dir, judgeArgs("approved", self), /the maker never judges its own picture/);
  refused(dir, judgeArgs("maybe", "agent:checker"), /--verdict must be approved or rejected/, 2);
  ok(gate(dir, ...judgeArgs("rejected", "agent:checker")));
  assert.equal(read(dir, BOOK).records[PIC].source, "rejected");
  ok(gate(dir, ...judgeArgs("approved", "human:owner")));
  const record = read(dir, BOOK).records[PIC];
  assert.equal(record.source, "approved");
  assert.deepEqual([record.verdict.result, record.verdict.by, record.verdict.sha256, record.verdict.note], ["approved", "human:owner", sha(dir, PIC), "matches the card"]);
  refused(dir, judgeArgs("approved", "human:owner"), /already holds this verdict/);
  ok(gate(dir, "verify"));
});

test("a changed file voids its approval, and a forged approval fails verify", (t) => {
  const dir = fixture(t);
  ok(gate(dir, ...addArgs()));
  ok(gate(dir, ...judgeArgs("approved", "human:owner")));
  write(dir, PIC, "swapped bytes");
  let r = gate(dir, "verify");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the-call-v1\.png changed after it was recorded, so its approved mark is void/);
  refused(dir, judgeArgs("rejected", "agent:checker"), /changed after it was recorded/);
  write(dir, PIC, "first picture");
  const forge = (edit) => { const book = read(dir, BOOK); edit(book.records[PIC]); write(dir, BOOK, book); r = gate(dir, "verify"); assert.equal(r.status, 1); };
  forge((record) => { record.verdict.by = "agent:maker"; });
  assert.match(r.stderr, /the maker never judges its own picture/);
  forge((record) => { delete record.verdict; });
  assert.match(r.stderr, /is marked approved with no matching verdict/);
  fs.rmSync(path.join(dir, PIC));
  assert.match(gate(dir, "verify").stderr, /the-call-v1\.png is not there/);
});

test("picture commands need a layout story", () => {
  const r = spawnSync(process.execPath, [GATE, "add-picture", "examples/story", "--file", "x.png"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /add-picture is for a story given by --layout/);
});

test("an agent never overturns a person's verdict", (t) => {
  const dir = fixture(t);
  ok(gate(dir, ...addArgs()));
  ok(gate(dir, ...judgeArgs("rejected", "human:owner")));
  refused(dir, judgeArgs("approved", "agent:checker"), /never overturns a person's verdict/);
});

test("a scene change that brings in a never thing is refused and put back", (t) => {
  const dir = fixture(t);
  const add = (picture) => ["add-scene", "--slug", "new-one", "--payload", write(dir, "p.json", { layout: "single", characters: ["{{rowan-thorne}}"], picture }), "--author", "agent:a", "--reason", "r"];
  refused(dir, add("She opens a flip phone."), /new-one: picture shows "flip phones"/);
  ok(gate(dir, ...add("She opens a door.")));
});

test("a picture history from before the log is refused with a way forward, and scene changes still work", (t) => {
  const dir = fixture(t);
  const patch = (key) => ["update-scene", "--slug", "the-call", "--patch", write(dir, "patch.json", { [key]: "x" }), "--author", "agent:a", "--reason", "r"];
  ok(gate(dir, ...patch("one")));
  write(dir, BOOK, { records: {} });
  refused(dir, addArgs(), /was not made by this gate.*name a new file/s);
  ok(gate(dir, ...patch("two")));
});

test("scene and picture changes follow each other in one log", (t) => {
  const dir = fixture(t);
  ok(gate(dir, ...addArgs()));
  ok(gate(dir, "update-scene", "--slug", "the-call", "--patch", write(dir, "patch.json", { mood: "calm" }), "--author", "agent:a", "--reason", "r"));
  ok(gate(dir, ...judgeArgs("approved", "human:owner"), "--expect", sha(dir, BOOK)));
  assert.equal(fs.readFileSync(path.join(dir, "logs/story-mutations.jsonl"), "utf8").trim().split("\n").length, 3);
});

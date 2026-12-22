/**
 * What this is: the fixture test for the approved locks check and lock tool.
 * Why it exists: a check that cannot fail looks the same as one that passes. Each loss case must be caught.
 * How to use it: run node --test test/approved-locks.test.mjs. It works on a temp copy and changes nothing here.
 * Next step: when a new kind of loss is found, add a case here first and watch it fail.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = [path.join(HERE, "check-approved-locks.mjs"), path.resolve(HERE, "../scripts/check-approved-locks.mjs")].find((file) => fs.existsSync(file));
const LOCKER = [path.join(HERE, "lock-look.mjs"), path.resolve(HERE, "../scripts/lock-look.mjs")].find((file) => fs.existsSync(file));
const FIXTURE = [path.join(HERE, "examples/approved-locks"), path.resolve(HERE, "../examples/approved-locks")].find((file) => fs.existsSync(file));

function copyFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "approved-locks-"));
  fs.cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
const readJson = (root, rel) => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
const writeJson = (root, rel, data) => fs.writeFileSync(path.join(root, rel), JSON.stringify(data));
const run = (root) => spawnSync(process.execPath, [ENGINE, "--root", root, "--config", "approved-locks.config.json"], { encoding: "utf8" });
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

test("the untouched example story passes with every lock intact", () => {
  const dir = copyFixture();
  try {
    const r = run(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /PASS — 2 locked pictures unchanged, 4 scenes and 1 beats present/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const cases = [
  ["a locked prompt is reworded", "story/locked-looks.json", (d) => { d.locks.find((l) => l.prompt).prompt += " softer"; }, /locked prompt .* was changed/],
  ["a locked recipe and its hash are both edited", "story/locked-looks.json", (d) => { d.locks.find((l) => l.prompt).references.pop(); }, /does not match its recipe/],
  ["a lock is deleted", "story/locked-looks.json", (d) => { d.locks = d.locks.filter((l) => !l.prompt); }, /no recipe is on file/],
  ["a locked scene gets another picture", "story/scene_registry.json", (d) => { d.scenes["alpha-scene"].filename = "gamma-scene.png"; }, /is locked to/],
  ["the approved look is reworded", "story/locked-looks.json", (d) => { d.looks[0].text += " painterly"; }, /was reworded/],
  ["a scene leaves the registry", "story/scene_registry.json", (d) => { delete d.scenes["gamma-scene"]; }, /is missing from the registry/],
  ["a scene leaves the order", "story/story-order.json", (d) => { d.order = d.order.filter((slug) => slug !== "gamma-scene"); }, /dropped from the story order/],
  ["a beat is written out", "story/scene_registry.json", (d) => { d.scenes["alpha-scene"].paragraphs = ["Nothing."]; d.scenes["alpha-scene"].dialogue = []; d.scenes["alpha-scene"].marginNote = ""; }, /lost a beat/],
  ["a builder caps the list", "story-spreads.json", (d) => { d.spreads = d.spreads.slice(0, 1); }, /has no page on the site/],
  ["the second scene no longer follows the first", "story/story-order.json", (d) => { const [slug] = d.order.splice(d.order.indexOf("beta-scene"), 1); d.order.splice(d.order.indexOf("gamma-scene") + 1, 0, slug); }, /must come right after/],
  ["the story facts get their editions back", "story-facts.json", (d) => { d.editions = { "other-first": { label: "x" } }; }, /has an editions block/],
  ["an edition name comes back in the store", "store.json", (d) => { d.contents.items[0] = "Base story, in two editions"; }, /says "two editions"/],
];

for (const [name, file, change, want] of cases) {
  test(`fails when ${name}`, () => {
    const dir = copyFixture();
    try {
      const data = readJson(dir, file);
      change(data);
      writeJson(dir, file, data);
      const r = run(dir);
      assert.equal(r.status, 1, `${name}: expected exit 1, got ${r.status}\n${r.stderr}`);
      assert.match(r.stderr, want);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

const added = [
  ["a second reading order comes back", "story/editions/lead-first.json", { order: [] }, /editions\/ is back/],
  ["a second order file lands beside the story", "data/lead-first.json", { order: [] }, /is a second reading order/],
  ["a second PDF template comes back", "story/templates/other.html", "<html></html>", /the PDF templates are/],
];

for (const [name, file, body, want] of added) {
  test(`fails when ${name}`, () => {
    const dir = copyFixture();
    try {
      const full = path.join(dir, file);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, typeof body === "string" ? body : JSON.stringify(body));
      const r = run(dir);
      assert.equal(r.status, 1, `${name}: expected exit 1, got ${r.status}\n${r.stderr}`);
      assert.match(r.stderr, want);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("the fixture test covers all 15 kinds of loss", () => {
  assert.equal(cases.length + added.length, 15);
});

test("the lock tool locks a new picture from the queue, and locks one by its file alone when no prompt was saved", () => {
  const dir = copyFixture();
  try {
    const jobs = path.join(dir, "jobs");
    const deltaBytes = fs.readFileSync(path.join(dir, "story/pictures/delta-scene.png"));
    const refFile = path.join(dir, "story/pictures/ref-style.png");
    fs.mkdirSync(path.join(jobs, "job-delta"), { recursive: true });
    fs.writeFileSync(path.join(jobs, "job-delta/job.json"), JSON.stringify({
      id: "job-delta",
      prompt: "A quiet table in soft daylight.",
      refs: [{ role: "style", path: refFile }],
      preflight: { refs: [{ path: refFile, sha256: sha(fs.readFileSync(refFile)) }] },
      output: { aspect: "9:16" },
      updated_at: "2026-01-03T10:00:00Z",
      result: { sha256: sha(deltaBytes) },
    }));
    const empty = path.join(dir, "no-jobs");
    fs.mkdirSync(empty);
    const options = ["--root", dir, "--config", "approved-locks.config.json", "--on", "2026-01-03", "--words", "Both are approved now."];
    const withJob = spawnSync(process.execPath, [LOCKER, ...options, "--scene", "delta-scene", "--jobs", jobs], { encoding: "utf8" });
    assert.equal(withJob.status, 0, withJob.stderr);
    assert.match(withJob.stdout, /locked delta-scene: pictures\/delta-scene\.png \(exact prompt and references\)/);
    const noJob = spawnSync(process.execPath, [LOCKER, ...options, "--scene", "gamma-scene", "--jobs", empty], { encoding: "utf8" });
    assert.equal(noJob.status, 0, noJob.stderr);
    assert.match(noJob.stdout, /locked gamma-scene: pictures\/gamma-scene\.png \(picture only\)/);

    const book = readJson(dir, "story/locked-looks.json");
    const delta = book.locks.find((row) => row.scene === "delta-scene");
    assert.equal(delta.prompt, "A quiet table in soft daylight.");
    assert.equal(delta.references[0].path, "pictures/ref-style.png");
    assert.equal(delta.settings.job, "job-delta");
    const gamma = book.locks.find((row) => row.scene === "gamma-scene");
    assert.equal(gamma.prompt, null);
    assert.ok(gamma.prompt_missing);
    const checked = run(dir);
    assert.equal(checked.status, 0, checked.stderr);
    assert.match(checked.stdout, /4 locked pictures unchanged/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

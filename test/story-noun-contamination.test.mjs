/**
 * story-noun-contamination.test.mjs: proves the engine holds no downstream story nouns and does not depend on names (E3).
 *
 * What this is: story-noun contamination tests. The nouns come from real downstream content, read at run time: the
 *   cast ids of the retired product climax plates in git (bdb76ea:registry/climax-plates.json), plus any names in a
 *   downstream checkout named by CONTINUITY_DOWNSTREAM_NAMES (a file with one name per line). No noun is written to
 *   this repo.
 * Why it exists: the framework must serve any story. A cast name inside engine code, or a check that only works for
 *   the example cast, is a story leaking into the framework.
 * How to use it: node --test test/story-noun-contamination.test.mjs. It writes only to temp folders.
 * Next step: if the scan names a file, take the story noun out of the engine and pass it in as data.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENGINE_DIRS = ["core", "scripts", "schemas", "gates"];
const EXAMPLE_CAST = [["jordan-lee", "Jordan"], ["alex-rivera", "Alex"], ["morgan-chen", "Morgan"]];

/** Downstream nouns, read from git and the optional downstream list. Empty when neither source is there. */
function downstreamNouns() {
  const nouns = new Set();
  try {
    const plates = JSON.parse(execFileSync("git", ["-C", ROOT, "show", "bdb76ea:registry/climax-plates.json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
    for (const id of Object.keys(plates.climax_plates || {})) nouns.add(id.toLowerCase());
  } catch {
    // The baseline commit is not in this clone.
  }
  const extra = process.env.CONTINUITY_DOWNSTREAM_NAMES;
  if (extra && fs.existsSync(extra)) for (const line of fs.readFileSync(extra, "utf8").split("\n")) if (line.trim()) nouns.add(line.trim().toLowerCase());
  return [...nouns].sort();
}
const NOUNS = downstreamNouns();
const SKIP = NOUNS.length < 3 && "no downstream nouns: the baseline commit is not in this clone and CONTINUITY_DOWNSTREAM_NAMES is unset";

/** Files under the engine folders whose text holds a noun as a whole word. */
export function contaminated(root, nouns) {
  const hits = [];
  const pattern = new RegExp(`(^|[^a-z0-9])(${nouns.map((n) => n.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")).join("|")})(?![a-z0-9])`, "i");
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!["node_modules", "fixtures"].includes(entry.name)) walk(full); continue; }
      if (!/\.(mjs|js|json|sh)$/.test(entry.name)) continue;
      // The boundary guard's word list is the one file whose job is to name these words, so it can catch them.
      if (path.relative(root, full).split(path.sep).join("/") === "scripts/guard-engine-boundary.config.json") continue;
      const match = fs.readFileSync(full, "utf8").match(pattern);
      if (match) hits.push(`${path.relative(root, full)}: ${match[2]}`);
    }
  };
  for (const dir of ENGINE_DIRS) walk(path.join(root, dir));
  return hits;
}

function copyRepo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nouns-")));
  fs.cpSync(ROOT, dir, { recursive: true, filter: (src) => !/[/\\](\.git|node_modules|\.worktrees)$/.test(src) });
  return dir;
}

test("no engine file holds a downstream story noun", { skip: SKIP }, () => {
  assert.deepEqual(contaminated(ROOT, NOUNS), [], "story nouns from the product repo are in engine files; pass them in as data instead");
});

test("negative control: a downstream noun put into a temp copy of an engine file is caught", { skip: SKIP }, () => {
  const dir = copyRepo();
  try {
    const file = path.join(dir, "core", "gaps.mjs");
    fs.appendFileSync(file, `\n// lead: ${NOUNS[0]}\n`);
    assert.deepEqual(contaminated(dir, NOUNS), [`core/gaps.mjs: ${NOUNS[0]}`]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the engine gives the same verdicts when the example cast is renamed to downstream nouns in a temp copy", { skip: SKIP }, () => {
  const dir = copyRepo();
  try {
    const run = (cwd) => {
      const out = {};
      for (const [name, args] of [["story", ["scripts/story.mjs", "check", "examples/story"]], ["registry", ["scripts/check.mjs"]], ["coherence", ["scripts/check-story-coherence.mjs"]]]) {
        const r = spawnSync(process.execPath, args, { cwd, encoding: "utf8", timeout: 300000 });
        out[name] = { code: r.status, text: `${r.stdout}${r.stderr}` };
      }
      return out;
    };
    const before = run(dir);
    // Rename every id and first name of the example cast, in every data file outside the engine.
    const map = EXAMPLE_CAST.map(([id, first], i) => [id, NOUNS[i], first, NOUNS[i][0].toUpperCase() + NOUNS[i].slice(1)]);
    const rename = (text) => map.reduce((acc, [id, noun, first, cap]) => acc.split(id).join(noun).replace(new RegExp(`\\b${first}\\b`, "g"), cap), text);
    let changed = 0;
    const walk = (rel) => {
      const full = path.join(dir, rel);
      if (fs.statSync(full).isDirectory()) { for (const name of fs.readdirSync(full)) walk(path.join(rel, name)); return; }
      if (!/\.(json|md|txt|jsonl|html)$/.test(rel)) return;
      const text = fs.readFileSync(full, "utf8");
      const next = rename(text);
      if (next !== text) { fs.writeFileSync(full, next); changed += 1; }
      const base = path.basename(rel);
      const renamed = rename(base);
      if (renamed !== base) fs.renameSync(full, path.join(path.dirname(full), renamed));
    };
    for (const rel of ["character-registry.json", "examples", "registry", "canon"]) if (fs.existsSync(path.join(dir, rel))) walk(rel);
    // Rebuild what the story writes, since built output is a function of the records.
    spawnSync(process.execPath, ["scripts/story.mjs", "build", "examples/story"], { cwd: dir, encoding: "utf8" });
    const after = run(dir);
    assert.ok(changed >= 10, `the rename must reach the example data, but it changed only ${changed} file(s)`);
    const registry = fs.readFileSync(path.join(dir, "character-registry.json"), "utf8");
    assert.ok(!registry.includes("jordan-lee") && registry.includes(NOUNS[0]), "the registry copy must use the downstream nouns");
    for (const name of Object.keys(before)) {
      assert.equal(after[name].code, before[name].code, `${name}: the verdict changed when only names changed\nbefore: ${before[name].text}\nafter: ${after[name].text}`);
      assert.equal(rename(before[name].text).replace(/\d+/g, "#"), after[name].text.replace(/\d+/g, "#"), `${name}: the output changed beyond the names`);
    }
    assert.ok(before.story.code === 0, "the example story must pass before the rename");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

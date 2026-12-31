/**
 * What this is: tests for the one-home check. Each case builds a small repo and runs the check.
 * Why it exists: a hardcoded fact or a wrong copy must fail, or the check is only a promise.
 * How to use it: node --test test/one-home.test.mjs. npm run verify runs it too.
 * Next step: add a case here when a new home or a new copy is added.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { run, copyProblems } from "../scripts/check-one-home.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const ABOUT = { what: "A temp check config.", why: "Tests need one home to check.", how: "Read by the check.", next: "Run the test." };

function tempRepo(files, { facts = [], copies = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "one-home-"));
  const cfg = {
    _about: ABOUT, scan: ["src/"], extensions: [".mjs"], skip: {},
    facts, never_in_code: [], max_plain_number: 20, number_why: "Big numbers live in config.",
    allow: [], copies, baseline: "scripts/baseline.json", units: {}, baseline_about: ABOUT,
  };
  const all = { "scripts/one-home.config.json": JSON.stringify(cfg), ...files };
  for (const [rel, text] of Object.entries(all)) {
    fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), typeof text === "string" ? text : JSON.stringify(text));
  }
  return dir;
}

const NAME_FACT = { name: "product name", file: "product.json", at: "name" };

test("a planted hardcoded fact in code fails, and reading it from its home passes", () => {
  const dir = tempRepo({ "product.json": { name: "Widget Maker" }, "src/use.mjs": 'export const NAME = "Widget Maker";\n' }, { facts: [NAME_FACT] });
  const bad = run(dir);
  assert.ok(bad.problems.some((p) => p.includes('src/use.mjs:1: retypes the product name "Widget Maker"')), bad.problems.join("\n"));
  fs.writeFileSync(path.join(dir, "src/use.mjs"), 'import fs from "node:fs";\nexport const NAME = JSON.parse(fs.readFileSync(new URL("../product.json", import.meta.url), "utf8")).name;\n');
  assert.deepEqual(run(dir).problems, []);
});

test("a copy that differs from its home fails, and --sync writes the home value back", () => {
  const copies = [{ name: "product name in the plugin", home: "product.json", at: "name", files: ["plugin/config.json"], pattern: '"product": "([^"]+)"', why: "a copied folder cannot look up its home" }];
  const dir = tempRepo({ "product.json": { name: "Widget Maker" }, "plugin/config.json": '{\n "product": "Wrong Name"\n}\n' }, { facts: [NAME_FACT], copies });
  const bad = run(dir);
  assert.ok(bad.problems.some((p) => p.includes("plugin/config.json") && p.includes("Wrong Name") && p.includes("Widget Maker")), bad.problems.join("\n"));
  assert.deepEqual(run(dir, { sync: true }).problems, []);
  assert.match(fs.readFileSync(path.join(dir, "plugin/config.json"), "utf8"), /"Widget Maker"/);
});

test("the baseline lets an old hit stay, fails a new hit, and only shrinks", () => {
  const dir = tempRepo({ "product.json": { name: "Widget Maker" }, "src/old.mjs": 'export const NAME = "Widget Maker";\n' }, { facts: [NAME_FACT] });
  assert.deepEqual(run(dir, { mode: "write" }).problems, []);
  assert.deepEqual(run(dir).problems, []);
  fs.writeFileSync(path.join(dir, "src/new.mjs"), 'export const NAME = "Widget Maker";\n');
  const grew = run(dir);
  assert.ok(grew.problems.some((p) => p.includes("src/new.mjs:1")), grew.problems.join("\n"));
  fs.writeFileSync(path.join(dir, "src/old.mjs"), 'import fs from "node:fs";\nexport const NAME = JSON.parse(fs.readFileSync(new URL("../product.json", import.meta.url), "utf8")).name;\n');
  fs.rmSync(path.join(dir, "src/new.mjs"));
  const lower = run(dir);
  assert.ok(lower.problems.some((p) => p.includes("--update-baseline")), lower.problems.join("\n"));
});

test("the real check watches the plugin folder's repeated facts as copies", () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/one-home.config.json"), "utf8"));
  const rows = cfg.copies.map((c) => `${c.home}|${c.at}|${c.files.join(",")}`);
  assert.ok(rows.some((r) => r.includes("product.json|name|plugins/story-bibler/scripts/plugin.config.json")), rows.join("\n"));
  assert.ok(rows.some((r) => r.includes("schemas/scene-context.v1.schema.json|properties.medium.enum|plugins/story-bibler/scripts/plugin.config.json")), rows.join("\n"));
  assert.deepEqual(copyProblems(ROOT, cfg.copies, false), []);
});

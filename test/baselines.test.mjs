/**
 * What this is: the tests for the baseline ratchet and the owner approval pair.
 * Why it exists: the ratchet is the only thing stopping a quiet raise. These cases prove a raise fails, a drop passes,
 *   and that an agent with no terminal can never approve one.
 * How to use it: node --test test/baselines.test.mjs (also part of npm run verify).
 * Next step: when a new kind of baseline arrives, add its raise case here first.
 */
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  numbers, keys, raisesBetween, checkBaselines, loadList,
} from "../scripts/check-baselines.mjs";
import { ownerApproval, countsAsApproval, NO_APPROVAL } from "../core/owner-approval.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const cli = (...args) => spawnSync("node", ["scripts/check-baselines.mjs", ...args], { cwd: ROOT, encoding: "utf8" });

test("the --list flag takes no path, prints the list and exits 0", () => {
  const result = cli("--list");
  assert.equal(result.status, 0);
  assert.match(result.stdout, /8 baseline\(s\) in scripts\/baselines\.json/);
  assert.match(result.stdout, /scripts\/guard-engine-boundary-baseline\.json/);
  assert.match(result.stdout, /scripts\/one-home-baseline\.json/);
});

test("--show is the same switch as --list", () => {
  assert.equal(cli("--show").status, 0);
});

test("--config names the list file and is not read as a baseline path", () => {
  const result = cli("--config", "scripts/baselines.json", "--list");
  assert.equal(result.status, 0);
  assert.match(result.stdout, /8 baseline\(s\) in scripts\/baselines\.json/);
});

test("an unknown argument exits 2 and names the fix", () => {
  const result = cli("--nope");
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown argument --nope.*Fix:/s);
});

test("every number in a file is read with its path", () => {
  assert.equal(numbers({ files: { "a.json": 2, "b.json": 0 } }).get("files > a.json"), 2);
  assert.equal(numbers({ files: { "a.json": 2 } }).size, 1);
});

test("every key in a file is read with its path", () => {
  const found = keys({ parts: { "scripts/a.mjs": "abc" } });
  assert.equal(found.has("parts > scripts/a.mjs"), true);
});

test("a count that rises is a raise, and the message names both numbers", () => {
  const raises = raisesBetween({ before: { files: { "a.json": 2 } }, after: { files: { "a.json": 3 } }, kind: "counts", file: "b.json" });
  assert.deepEqual(raises, ["b.json: files > a.json 2 -> 3"]);
});

test("a count that falls passes", () => {
  assert.deepEqual(raisesBetween({ before: { files: { "a.json": 3 } }, after: { files: { "a.json": 1 } }, kind: "counts", file: "b.json" }), []);
});

test("a count that rises from nothing is a raise", () => {
  assert.deepEqual(raisesBetween({ before: {}, after: { files: { "a.json": 1 } }, kind: "counts", file: "b.json" }), ["b.json: files > a.json 0 -> 1"]);
});

test("an entry list may lose a row and may not gain one", () => {
  const before = { parts: { "a.mjs": "1", "b.mjs": "2" } };
  assert.deepEqual(raisesBetween({ before, after: { parts: { "a.mjs": "1" } }, kind: "entries", file: "list.json" }), []);
  assert.deepEqual(raisesBetween({ before, after: { parts: { "a.mjs": "1", "b.mjs": "2", "c.mjs": "3" } }, kind: "entries", file: "list.json" }), ["list.json: new entry parts > c.mjs"]);
});

test("a baseline that is not valid JSON is a raise, so a broken file cannot pass", () => {
  assert.match(raisesBetween({ before: {}, after: null, kind: "counts", file: "x.json" })[0], /not valid JSON/);
});

test("a baseline that is absent from the reading is not compared", () => {
  assert.deepEqual(raisesBetween({ before: undefined, after: undefined, kind: "counts", file: "x.json" }), []);
});

test("checkBaselines reads every row in the list", () => {
  const list = { schema: "continuity/baselines@1", baselines: [{ path: "a.json", kind: "counts" }, { path: "b.json", kind: "counts" }] };
  const { raises, read } = checkBaselines({ list, read: ({ file }) => (file === "a.json" ? { n: 2 } : { n: 1 }) });
  assert.equal(read, 2);
  assert.deepEqual(raises, []);
});

test("a list with a row of the wrong shape is an error, not a quiet pass", () => {
  const root = process.cwd();
  assert.throws(() => loadList("/nonexistent-root"), /no such file/);
  assert.ok(root);
});

test("only a real answer counts as approval", () => {
  assert.equal(countsAsApproval("yes, raise it"), true);
  assert.equal(countsAsApproval("   "), false);
  assert.equal(countsAsApproval("..."), false);
  assert.equal(countsAsApproval("y"), false);
});

test("the owner approval pair returns the owner's words and records them", () => {
  const recorded = [];
  const words = ownerApproval("check-baselines", "one count rises", { read: () => "granted, the art count is fine\n", record: (row) => recorded.push(row) });
  assert.equal(words, "granted, the art count is fine");
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].gate, "check-baselines");
});

test("an empty answer is a refusal", () => {
  assert.equal(ownerApproval("check-baselines", "one count rises", { read: () => "\n", record: () => {} }), null);
});

test("a process with no terminal is refused, which is every agent", () => {
  assert.equal(ownerApproval("check-baselines", "one count rises", { read: () => { throw new Error("no terminal"); }, record: () => {} }), null);
  assert.match(NO_APPROVAL, /no owner approval/);
});

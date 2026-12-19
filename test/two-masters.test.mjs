/**
 * What this is: the tests for the two masters gate, scripts/check-two-masters.mjs.
 * Why it exists: the gate is only useful if it fails a unit that names no change, and if the commits written before it
 *   existed are read but never failed. Both halves are tested here.
 * How to use it: node --test test/two-masters.test.mjs (also part of npm run verify).
 * Next step: when a master gains a third kind of unit, add a case here before changing LABELS.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { M1, M2, NONE, MIN, problemsWith, problemsFor, baseline, grandfathered, defaultRange, mainRefs, statements } from "../scripts/check-two-masters.mjs";

const SCRIPT = path.resolve("scripts/check-two-masters.mjs");
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));

/** Write the gate's own baseline into a fixture repo, at the path the command reads by default. */
function cutoffAt(dir, sha) {
  fs.writeFileSync(path.join(dir, "scripts", "two-masters-baseline.json"), JSON.stringify({ schema: "continuity/two-masters-baseline@1", cutoff: sha }));
}

/** A throwaway repo with one commit per message. The hook's GIT_* exports must never reach it. */
function repo(messages) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "two-masters-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  git("init", "-q");
  git("config", "user.email", "agent");
  git("config", "user.name", "agent");
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  const shas = [];
  messages.forEach((message, i) => {
    fs.writeFileSync(path.join(dir, `f${i}.txt`), `line ${i}\n`);
    git("add", `f${i}.txt`);
    git("-c", "commit.gpgsign=false", "commit", "-q", "--no-verify", "-m", message);
    shas.push(git("rev-parse", "HEAD").trim());
  });
  return { dir, shas, git };
}

const good = `feat(x): a change\n\n${M1} adds the gate and its baseline.\n${M2} ${NONE}`;

test("both master lines pass", () => {
  assert.deepEqual(problemsWith({ sha: "a".repeat(40), subject: "s", body: good }), []);
});

test("a unit with no lines names both masters as missing", () => {
  const problems = problemsWith({ sha: "b".repeat(40), subject: "s", body: "feat: a change" });
  assert.equal(problems.length, 2);
  assert.match(problems[0], new RegExp(`no "${M1.replace(/[()]/g, "\\$&")}" line`));
  assert.match(problems[1], new RegExp(`no "${M2.replace(/[()]/g, "\\$&")}" line`));
});

test("a unit with only one line names the one that is missing", () => {
  const problems = problemsWith({ sha: "c".repeat(40), subject: "s", body: `feat: x\n\n${M1} adds the gate and its test.` });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /"Master 2 \(example story\):" line|no "Master 2/);
});

test("a line that says nothing does not name a change", () => {
  const problems = problemsWith({ sha: "d".repeat(40), subject: "s", body: `feat: x\n\n${M1} tba\n${M2} n/a` });
  assert.equal(problems.length, 2);
  assert.match(problems[0], new RegExp(`fewer than ${MIN} characters`));
});

test("two lines for one master fail, because a unit names one change", () => {
  const problems = problemsWith({ sha: "e".repeat(40), subject: "s", body: `feat: x\n\n${M1} adds the gate.\n${M1} also adds a test.\n${M2} ${NONE}` });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /2 "Master 1 \(framework\):" lines/);
});

test("commits at or before the cutoff are read and never failed", () => {
  const { dir, shas } = repo(["first unit with no lines at all", "second unit with no lines either"]);
  cutoffAt(dir, shas[0]);
  assert.equal(grandfathered({ root: dir, sha: shas[0], cutoff: shas[0] }), true);
  assert.equal(grandfathered({ root: dir, sha: shas[1], cutoff: shas[0] }), false);
  const { problems, checked } = problemsFor({ root: dir, range: "HEAD" });
  assert.equal(checked, 1, "only the commit after the cutoff is read");
  assert.match(problems[0], new RegExp(shas[1].slice(0, 8)));
});

test("a baseline with no cutoff or the wrong schema is refused, not ignored", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "two-masters-bad-"));
  fs.writeFileSync(path.join(dir, "b.json"), JSON.stringify({ schema: "continuity/two-masters-baseline@1" }));
  assert.throws(() => baseline({ root: dir, file: "b.json" }), /cutoff is missing/);
  fs.writeFileSync(path.join(dir, "b.json"), JSON.stringify({ schema: "other@1", cutoff: "abcdef1" }));
  assert.throws(() => baseline({ root: dir, file: "b.json" }), /expected continuity\/two-masters-baseline@1/);
});

test("a commit already on the shared main line is never a unit to judge", () => {
  const { dir, shas, git } = repo(["old unit, merged into main before the gate", "new unit on a branch with no master lines"]);
  git("update-ref", "refs/remotes/origin/main", shas[0]);
  assert.equal(grandfathered({ root: dir, sha: shas[0], cutoff: "0".repeat(40) }), true, "merged work predates the branch that reads it");
  assert.equal(grandfathered({ root: dir, sha: shas[1], cutoff: "0".repeat(40) }), false);
});

test("a branch that adds no commit to main has no unit to read, and passes", () => {
  const { dir, shas, git } = repo(["one unit, already on main"]);
  git("update-ref", "refs/remotes/origin/main", shas[0]);
  assert.equal(defaultRange(dir), `${shas[0]}..HEAD`);
  const result = spawnSync("node", [SCRIPT, "--root", dir, "--blocking"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /no commit in .*so there is no unit to read/);
});

test("the pipeline base commit names the main line when the checkout has no origin/main ref", () => {
  // GitLab checks a merge request out detached, with no origin/main and no local main. The base
  // commit arrives in an environment variable instead. Reading only the ref judges merged work as new.
  const { dir, shas } = repo(["merged before the gate", "new unit naming no master"]);
  assert.deepEqual(mainRefs({ root: dir, env: {} }), [], "a bare checkout names no main line");
  const env = { CI_MERGE_REQUEST_DIFF_BASE_SHA: shas[0] };
  assert.deepEqual(mainRefs({ root: dir, env }), [shas[0]], "the base commit is the main line");
  assert.equal(grandfathered({ root: dir, sha: shas[0], cutoff: null, env }), true);
  assert.equal(grandfathered({ root: dir, sha: shas[1], cutoff: null, env }), false, "work above the base is still judged");
});

test("the command warns by default and blocks with --blocking", () => {
  const { dir, shas } = repo(["old unit, before the gate existed ok", "a unit with no master lines in it"]);
  cutoffAt(dir, shas[0]);
  const warn = spawnSync("node", [SCRIPT, "--root", dir, "--range", "HEAD"], { encoding: "utf8" });
  assert.equal(warn.status, 0, "the advisory phase does not fail the run");
  assert.match(warn.stderr, /check-two-masters: warn/);
  assert.match(warn.stderr.replace(/\s+/g, " "), /Fix: add "Master 1 \(framework\): \.\.\." and "Master 2 \(example story\): \.\.\."/);
});

test("the command fails a commit after the cutoff that names no master", () => {
  const { dir, shas } = repo(["old unit, before the gate existed ok", "new unit with no master lines"]);
  cutoffAt(dir, shas[0]);
  const blocked = spawnSync("node", [SCRIPT, "--root", dir, "--range", "HEAD", "--blocking"], { encoding: "utf8" });
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, new RegExp(shas[1].slice(0, 8)));
  assert.match(blocked.stderr, /check-two-masters: fail/);
});

test("the command passes a commit after the cutoff that names both masters", () => {
  const { dir, shas } = repo(["old unit, before the gate existed ok", good]);
  cutoffAt(dir, shas[0]);
  const pass = spawnSync("node", [SCRIPT, "--root", dir, "--range", "HEAD", "--blocking"], { encoding: "utf8" });
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(pass.stdout, /pass\. 1 unit\(s\)/);
});

test("this repository's own baseline names a real commit", () => {
  const cutoff = baseline();
  assert.match(String(cutoff), /^[0-9a-f]{40}$/);
});

/** Write a statements file into a fixture repo, at the path the command reads. */
function stateIn(dir, entries) {
  fs.writeFileSync(path.join(dir, "scripts", "two-masters-statements.json"), JSON.stringify({ schema: "continuity/two-masters-statements@1", statements: entries }));
}

test("a published commit passes when its lines are stated in the file, and only that commit", () => {
  const { dir, shas } = repo(["feat: start", "feat: published bare", "feat: also bare"]);
  cutoffAt(dir, shas[0]);
  assert.equal(problemsFor({ root: dir, range: "HEAD" }).problems.length, 4);
  stateIn(dir, { [shas[1]]: { master_1: "adds the web server and its schemas.", master_2: NONE } });
  const { problems } = problemsFor({ root: dir, range: "HEAD" });
  assert.equal(problems.length, 2);
  assert.ok(problems.every((p) => p.startsWith(shas[2].slice(0, 8))));
});

test("a thin statement and a short commit id are both refused", () => {
  const { dir, shas } = repo(["feat: start", "feat: published bare"]);
  cutoffAt(dir, shas[0]);
  stateIn(dir, { [shas[1]]: { master_1: "tba", master_2: NONE } });
  assert.equal(problemsFor({ root: dir, range: "HEAD" }).problems.length, 1);
  stateIn(dir, { [shas[1].slice(0, 8)]: { master_1: "adds the web server and its schemas.", master_2: NONE } });
  assert.throws(() => problemsFor({ root: dir, range: "HEAD" }), /not a full commit id/);
});

test("this repository states exactly the two commits published on 2026-12-10", () => {
  // A third entry would let new work skip its own message, so this number only goes down.
  assert.deepEqual(Object.keys(statements()).sort(), ["0b38fb186151e248baf14f8e162e02715318d36a", "933aa5ea65bee1e40dd6de5fb9a475e7bbed311e"].sort());
});

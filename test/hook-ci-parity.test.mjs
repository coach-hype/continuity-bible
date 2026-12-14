/**
 * hook-ci-parity.test.mjs: proves the local git hooks and the GitLab CI job run the same checks (Block E6).
 *
 * What this is: hook-to-CI parity tests. They run the real pre-commit and pre-push hooks in a temp repo, record
 *   what each one actually starts, and compare that with what CI runs.
 * Why it exists: a check that runs on one side only is a gap. A push that skips the hooks must still meet every
 *   check in CI, and the hooks must never wait for a person at a keyboard.
 * How to use it: node --test test/hook-ci-parity.test.mjs. It writes only to a temp folder.
 * Next step: if a hook starts a check that CI does not run, add that check to npm run verify.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TRACE = path.join(ROOT, "scripts", "exec-trace.mjs");
const VERIFY = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).scripts.verify;
const NO_HOOKS = path.join(os.tmpdir(), "no-hooks-parity");
fs.mkdirSync(NO_HOOKS, { recursive: true });
const ENV = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
const git = (dir, ...args) => spawnSync("git", ["-c", `core.hooksPath=${NO_HOOKS}`, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, env: ENV, encoding: "utf8" });

/** The scripts that verify starts as `node <script>` steps. G35 in verify proves each step really ran. */
const verifyScripts = new Set(VERIFY.split("&&").map((step) => step.trim().match(/^node\s+(scripts\/\S+\.mjs)/)?.[1]).filter(Boolean));
// A check may start the build that writes a generated part: check-generated.mjs runs each command in
// scripts/generated.config.json, so CI runs those scripts through that verify step. They count as covered.
if (verifyScripts.has("scripts/check-generated.mjs")) {
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts", "generated.config.json"), "utf8"));
  for (const row of config.entries || []) {
    for (const name of String(row?.command || row?.build || "").matchAll(/(scripts\/[^\s"]+\.mjs)/g)) verifyScripts.add(name[1]);
  }
}

function tempRepo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "parity-")));
  fs.cpSync(ROOT, dir, { recursive: true, filter: (src) => !/[/\\](\.git|node_modules|\.worktrees)$/.test(src) });
  // The parts map lists every file. Rebuild it in the copy so an unrelated new file in the working tree cannot fail the hook.
  spawnSync(process.execPath, ["scripts/parts-map.mjs"], { cwd: dir, encoding: "utf8" });
  assert.equal(git(dir, "init", "-q", "-b", "feature").status, 0);
  // No background housekeeping in a throwaway repo. Auto gc detaches and keeps writing .git/objects/info after the
  // hook returns, so deleting the copy failed with ENOTEMPTY. git's own test suite turns it off the same way.
  assert.equal(git(dir, "config", "gc.auto", "0").status, 0);
  assert.equal(git(dir, "config", "maintenance.auto", "false").status, 0);
  // Add what the real repo tracks, including files a .gitignore pattern would skip, then anything new in the tree.
  const tracked = spawnSync("git", ["-C", ROOT, "ls-files", "-z"], { encoding: "utf8" }).stdout;
  const listFile = path.join(os.tmpdir(), `tracked-${path.basename(dir)}`);
  fs.writeFileSync(listFile, tracked.split("\0").filter((rel) => rel && fs.existsSync(path.join(dir, rel))).join("\0"));
  assert.equal(git(dir, "add", "-f", "--pathspec-from-file", listFile, "--pathspec-file-nul").status, 0);
  fs.rmSync(listFile, { force: true });
  assert.equal(git(dir, "add", "-A").status, 0);
  assert.equal(git(dir, "commit", "-q", "-m", "base").status, 0);
  return dir;
}

/** Runs a hook with no terminal and stdin closed, and returns the scripts it started as programs. */
function runHook(dir, hook, { args = [], input = "", pathPrefix } = {}) {
  const trace = path.join(os.tmpdir(), `hook-trace-${path.basename(dir)}-${hook}.jsonl`);
  fs.rmSync(trace, { force: true });
  const env = { ...ENV, NODE_OPTIONS: `--import=${TRACE}`, CONTINUITY_EXEC_TRACE: trace, TMPDIR: os.tmpdir() };
  if (pathPrefix) env.PATH = `${pathPrefix}${path.delimiter}${env.PATH}`;
  const result = spawnSync("bash", [path.join(dir, "scripts", "git-hooks", hook), ...args], { cwd: dir, env, input, encoding: "utf8", timeout: 300000 });
  const ran = fs.existsSync(trace) ? fs.readFileSync(trace, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
  fs.rmSync(trace, { force: true });
  // A row marked excluded is a test process, or one a test started. It names no program run.
  return { result, mains: ran.filter((row) => !row.excluded && row.main).map((row) => path.relative(dir, row.main).split(path.sep).join("/")) };
}

test("CI runs exactly npm run verify, the command pre-push runs", () => {
  const ci = fs.readFileSync(path.join(ROOT, ".gitlab-ci.yml"), "utf8");
  // Read only the command lines under `script:`. Tags, images and other keys are not commands.
  const steps = [];
  let inScript = false;
  for (const line of ci.split("\n")) {
    if (/^\s*script:\s*$/.test(line)) { inScript = true; continue; }
    if (!inScript) continue;
    if (/^\s+-\s+/.test(line)) { steps.push(line.replace(/^\s*-\s+/, "").trim()); continue; }
    if (line.trim() === "" || /^\s*#/.test(line)) continue;
    if (!/^\s/.test(line)) inScript = false;
  }
  assert.deepEqual(steps, ["node --version", "npm run verify"]);
});

test("pre-push really starts npm run verify, and stops the push when verify fails", () => {
  const dir = tempRepo();
  try {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), "fake-npm-"));
    const log = path.join(bin, "calls");
    fs.writeFileSync(path.join(bin, "npm"), `#!/usr/bin/env bash\necho "$*" >> "${log}"\nexit "\${FAKE_NPM_EXIT:-0}"\n`, { mode: 0o755 });
    const refs = "refs/heads/feature 1111111 refs/heads/feature 0000000\n";
    const ok = runHook(dir, "pre-push", { args: ["origin", "https://gitlab.com/example/continuity-bible.git"], input: refs, pathPrefix: bin });
    assert.equal(ok.result.status, 0, ok.result.stderr);
    assert.deepEqual(fs.readFileSync(log, "utf8").trim().split("\n"), ["run --silent verify"]);
    process.env.FAKE_NPM_EXIT = "1";
    const bad = spawnSync("bash", [path.join(dir, "scripts", "git-hooks", "pre-push"), "origin", "https://gitlab.com/example/continuity-bible.git"], { cwd: dir, env: { ...ENV, FAKE_NPM_EXIT: "1", PATH: `${bin}${path.delimiter}${ENV.PATH}` }, input: refs, encoding: "utf8", timeout: 60000 });
    delete process.env.FAKE_NPM_EXIT;
    assert.equal(bad.status, 1, "a failing verify must stop the push");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("every check the pre-commit hook starts is also a verify step, so CI runs it too", () => {
  const dir = tempRepo();
  try {
    fs.appendFileSync(path.join(dir, "SECURITY.md"), "\nOne more plain line.\n");
    assert.equal(git(dir, "add", "SECURITY.md").status, 0);
    const { result, mains } = runHook(dir, "pre-commit");
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.ok(mains.length >= 3, `the hook must start real checks, saw: ${mains.join(", ")}`);
    // Housekeeping that deletes scratch files is not a check and cannot fail the hook (it ends in `|| true`).
    const checks = mains.filter((rel) => rel !== "scripts/cleanup-context-scratch.mjs");
    const missing = checks.filter((rel) => !verifyScripts.has(rel));
    assert.deepEqual(missing, [], "pre-commit starts these checks, but npm run verify (and so CI) does not");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("pre-commit blocks a bad commit for the same reason verify would", () => {
  const dir = tempRepo();
  try {
    fs.writeFileSync(path.join(dir, "docs", "UNEXPLAINED.md"), "# A page\n\nNo four answers here.\n");
    assert.equal(git(dir, "add", "docs/UNEXPLAINED.md").status, 0);
    const { result } = runHook(dir, "pre-commit");
    assert.notEqual(result.status, 0, "the hook must refuse a doc that does not explain itself");
    assert.match(`${result.stdout}${result.stderr}`, /UNEXPLAINED\.md/);
    const same = spawnSync(process.execPath, ["scripts/check-self-explaining.mjs"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(same.status, 0, "the verify step refuses the same file");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("no hook or check asks a person: nothing reads /dev/tty or waits on a prompt", () => {
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!["node_modules", "fixtures"].includes(entry.name)) walk(full); continue; }
      const text = fs.readFileSync(full, "utf8");
      if (/\/dev\/tty|readline\.createInterface|\bread\s+-p\b|\bprompt\(/.test(text)) offenders.push(path.relative(ROOT, full));
    }
  };
  walk(path.join(ROOT, "scripts", "git-hooks"));
  walk(path.join(ROOT, "scripts", "gates"));
  for (const rel of verifyScripts) if (fs.existsSync(path.join(ROOT, rel)) && /\/dev\/tty|readline\.createInterface/.test(fs.readFileSync(path.join(ROOT, rel), "utf8"))) offenders.push(rel);
  assert.deepEqual([...new Set(offenders)], [], "these files can wait for a person, so a hook or CI run can hang or be approved by whoever is at the keyboard");
});

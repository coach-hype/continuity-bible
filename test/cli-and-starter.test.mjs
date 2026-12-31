// What this is: tests for the CLI tool and starter story files.
// Why it exists: a new story repo should start fast with one small tool.
// How to use it: run node --test test/cli-and-starter.test.mjs.
// Next step: add a test when you add a new CLI command.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

test("story-bibler --help prints usage and exits 0", () => {
  const res = spawnSync(process.execPath, ["bin/story-bibler.mjs", "--help"], { encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Usage: story-bibler/);
});

test("story-bibler init creates a valid v2 starter repo and build-derived succeeds on it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cb-starter-"));
  const target = path.join(dir, "my-universe");

  const init = spawnSync(process.execPath, ["bin/story-bibler.mjs", "init", target], { encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  assert.ok(fs.existsSync(path.join(target, "character-registry.json")));
  assert.ok(fs.existsSync(path.join(target, "visual-continuity.json")));
  assert.ok(fs.existsSync(path.join(target, "README.md")));

  const build = spawnSync(
    process.execPath,
    ["bin/story-bibler.mjs", "build-derived", "--input", path.join(target, "character-registry.json"), "--in-place"],
    { encoding: "utf8" }
  );
  assert.equal(build.status, 0, build.stderr);

  const check = spawnSync(
    process.execPath,
    ["bin/story-bibler.mjs", "build-derived", "--input", path.join(target, "character-registry.json"), "--check"],
    { encoding: "utf8" }
  );
  assert.equal(check.status, 0, check.stderr);

  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

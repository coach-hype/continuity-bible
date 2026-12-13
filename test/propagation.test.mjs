// What this is: propagation and identity proofs. Closure, double pins, missing sources, imports after a pull, and CLI versus module hashes.
// Why it exists: a pin proves bytes match; it does not prove the manifest is complete or that two readers agree.
// How to use it: node --test test/propagation.test.mjs (also part of npm run verify).
// Next step: when the manifest gains a rule, add the case that breaks it first.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { closureProblems } from "../scripts/check-pin-closure.mjs";
import { hashOf } from "../core/hash.mjs";
import { composeAll } from "../core/compose.mjs";
import { open } from "../core/spine.mjs";

const TMP = fs.realpathSync(os.tmpdir());

const manifest = (files) => ({ bible: { commit: "" }, files });

test("a duplicated source and a duplicated target are both refused", () => {
  const problems = closureProblems(process.cwd(), manifest([
    { source: "core/hash.mjs", target: "a/hash.mjs", kind: "check" },
    { source: "core/hash.mjs", target: "b/hash.mjs", kind: "check" },
    { source: "core/index.mjs", target: "a/hash.mjs", kind: "check" },
  ]));
  assert.match(problems.join("\n"), /core\/hash\.mjs is pinned twice/);
  assert.match(problems.join("\n"), /a\/hash\.mjs is the target of two sources/);
});

test("a missing source and an unpinned import are both refused", () => {
  const problems = closureProblems(process.cwd(), manifest([
    { source: "core/does-not-exist.mjs", target: "x/y.mjs", kind: "check" },
    { source: "core/canon.mjs", target: "core/canon.mjs", kind: "check" },
  ]));
  assert.match(problems.join("\n"), /is pinned but is not in this repo/);
  assert.match(problems.join("\n"), /imports .* which the manifest does not pin/);
});

test("a bare import and a literal dynamic import must be pinned too, not only import-from", () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(TMP, "pin-dyn-")));
  try {
    fs.mkdirSync(path.join(dir, "lib"));
    for (const name of ["a", "b", "c"]) fs.writeFileSync(path.join(dir, "lib", `${name}.mjs`), "export const x = 1;\n");
    fs.writeFileSync(path.join(dir, "main.mjs"), 'import "./lib/a.mjs";\nconst m = await import("./lib/b.mjs");\nimport { x } from "./lib/c.mjs";\n');
    const rows = [{ source: "main.mjs", target: "t/main.mjs" }, { source: "lib/c.mjs", target: "t/lib/c.mjs" }];
    const text = closureProblems(dir, manifest(rows)).join("\n");
    assert.match(text, /imports lib\/a\.mjs/);
    assert.match(text, /imports lib\/b\.mjs/);
    assert.doesNotMatch(text, /imports lib\/c\.mjs/);
    rows.push({ source: "lib/a.mjs", target: "t/lib/a.mjs" }, { source: "lib/b.mjs", target: "t/lib/b.mjs" });
    assert.deepEqual(closureProblems(dir, manifest(rows)), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an import that resolves here but not after a pull is refused, and a second literal specifier for the pulled layout clears it", () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(TMP, "pin-layout-")));
  try {
    fs.mkdirSync(path.join(dir, "core"));
    fs.mkdirSync(path.join(dir, "scripts"));
    fs.writeFileSync(path.join(dir, "core", "g.mjs"), "export const g = 1;\n");
    fs.writeFileSync(path.join(dir, "scripts", "s.mjs"), 'import { g } from "../core/g.mjs";\n');
    // The same mixed layout the shipped template uses: a flat script, a nested core folder.
    const rows = [{ source: "scripts/s.mjs", target: "out/s.mjs" }, { source: "core/g.mjs", target: "out/core/g.mjs" }];
    assert.match(closureProblems(dir, manifest(rows)).join("\n"), /after a pull out\/s\.mjs cannot reach out\/core\/g\.mjs/);
    fs.writeFileSync(path.join(dir, "scripts", "s.mjs"), 'import fs from "node:fs";\nconst { g } = await (fs.existsSync(new URL("./core/g.mjs", import.meta.url)) ? import("./core/g.mjs") : import("../core/g.mjs"));\n');
    assert.deepEqual(closureProblems(dir, manifest(rows)), []);
    // A target moved to the matching nested folder also clears it, with the plain import.
    fs.writeFileSync(path.join(dir, "scripts", "s.mjs"), 'import { g } from "../core/g.mjs";\n');
    assert.deepEqual(closureProblems(dir, manifest([{ source: "scripts/s.mjs", target: "out/scripts/s.mjs" }, { source: "core/g.mjs", target: "out/core/g.mjs" }])), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the shipped manifest is closed and has no double pin", () => {
  const t = JSON.parse(fs.readFileSync("examples/continuity-sync.template.json", "utf8"));
  assert.deepEqual(closureProblems(process.cwd(), t), []);
});

test("the CLI compose and the module compose produce the same hash", () => {
  const cli = JSON.parse(execFileSync(process.execPath, ["scripts/spine.mjs", "compose", "--json"], { encoding: "utf8" }));
  const module = hashOf(composeAll({ spine: open(process.cwd()) }));
  assert.equal(hashOf(cli.bundles), module, "the CLI must not fork the composition rule");
});

test("two fresh processes compose to one hash", () => {
  const a = JSON.parse(execFileSync(process.execPath, ["scripts/spine.mjs", "compose", "--json"], { encoding: "utf8" }));
  const b = JSON.parse(execFileSync(process.execPath, ["scripts/spine.mjs", "compose", "--json"], { encoding: "utf8" }));
  assert.equal(hashOf(a.bundles), hashOf(b.bundles));
});

test("an offline manifest check needs no bible and names the file and both hashes when a copy moves", () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(TMP, "pin-offline-")));
  const target = path.join(dir, "engine", "hash.mjs");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const bytes = fs.readFileSync("core/hash.mjs");
  fs.writeFileSync(target, bytes);
  const sha = execFileSync(process.execPath, ["-e", "const c=require('node:crypto');process.stdout.write(c.createHash('sha256').update(require('node:fs').readFileSync(process.argv[1])).digest('hex'))", target], { encoding: "utf8" });
  const file = path.join(dir, "manifest.json");
  fs.writeFileSync(file, JSON.stringify({ bible: { commit: "abc" }, files: [{ source: "core/hash.mjs", target: "engine/hash.mjs", kind: "check", sha256: sha }] }));
  const check = () => execFileSync(process.execPath, [path.resolve("scripts/sync-continuity-ssot.mjs"), "--check", file], { encoding: "utf8", cwd: dir });
  assert.match(check(), /\[OK\] engine\/hash\.mjs/);
  fs.appendFileSync(target, "hand edit\n");
  let failed = "";
  try {
    execFileSync(process.execPath, [path.resolve("scripts/sync-continuity-ssot.mjs"), "--check", file], { encoding: "utf8", cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    failed = `${error.stdout || ""}${error.stderr || ""}`;
  }
  assert.match(failed, /\[CHANGED\] engine\/hash\.mjs/);
  fs.writeFileSync(target, bytes);
  assert.match(check(), /\[OK\] engine\/hash\.mjs/);
});

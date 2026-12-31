/**
 * What this is: the plugin tests for the folder, manifest, skill, evals and package.
 * Why it exists: they prove the plugin keeps its contract with Open Design and npm.
 * How to use it: run npm test in the plugin folder.
 * Next step: add a case here when a plugin rule changes.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));

test("manifest is an Open Design scenario plugin at 0.1.0 with minimal capabilities", () => {
  const manifest = readJson("open-design.json");
  assert.equal(manifest.specVersion, "1.0.0");
  assert.equal(manifest.name, "story-bibler");
  assert.equal(manifest.version, "0.1.0");
  assert.equal(manifest.license, "Apache-2.0");
  assert.equal(manifest.od.kind, "scenario");
  assert.equal(manifest.od.taskKind, "tune-collab");
  assert.equal(manifest.od.mode, "refine");
  assert.deepEqual(manifest.od.capabilities, ["prompt:inject", "mcp", "fs:write", "subprocess", "network"]);
  assert.equal("featured" in manifest.od, false);
  assert.equal(manifest.od.context.mcp[0].name, "story-bibler");
  assert.ok(manifest.od.preview.poster && manifest.od.preview.video);
});

test("skill is portable and starts its description with Use this plugin when", () => {
  const skill = fs.readFileSync(path.join(ROOT, "SKILL.md"), "utf8");
  assert.match(skill, /^---\nname: story-bibler\n/);
  assert.match(skill, /description:\s*"Use this plugin when/);
  assert.match(skill, /not in Bible yet/);
});

test("three evals cover drift fixed, Bible has no answer, locked scene protected", () => {
  const evals = readJson("evals/evals.json");
  assert.equal(evals.skill_name, "story-bibler");
  assert.deepEqual(evals.evals.map((item) => item.id), [
    "drift-fixed",
    "bible-has-no-answer",
    "locked-scene-protected"
  ]);
  for (const item of evals.evals) {
    assert.ok(item.prompt.length > 20);
    assert.ok(item.expected_output.length > 20);
    assert.ok(item.assertions.length >= 3);
  }
});

test("layout copied from handoff-od plus hallmark security and evals exist", () => {
  for (const file of [
    "SKILL.md", "open-design.json", "README.md", "CHANGELOG.md", "LICENSE", "SECURITY.md",
    "icon.svg", "package.json", "references/mcp-contract.md", "references/mcp-tools.md",
    "references/RUNBOOK.md", "scripts/mcp-server.mjs", "test/plugin.test.mjs",
    "evals/evals.json", "examples/example.html", "preview/index.html", "preview/poster.png", "preview/demo.mp4"
  ]) assert.ok(fs.existsSync(path.join(ROOT, file)), `${file} exists`);
});

test("package is story-bibler-mcp@0.1.0 using the official MCP TypeScript SDK", () => {
  const pkg = readJson("package.json");
  assert.equal(pkg.name, "story-bibler-mcp");
  assert.equal(pkg.version, "0.1.0");
  assert.ok(pkg.dependencies["@modelcontextprotocol/sdk"]);
  assert.equal(pkg.scripts.install, undefined);
  assert.equal(pkg.scripts.postinstall, undefined);
});

test("the documented trust command grants everything Open Design will require", () => {
  // Same rule as requiredCapabilities() in Open Design 0.27.4 (plugins/trust.ts); matching is exact.
  const { od } = readJson("open-design.json");
  const required = new Set(od.capabilities);
  for (const server of od.context.mcp) required.add(`mcp:${server.name}`);
  if (od.pipeline.stages.length) required.add("pipeline:*");
  required.delete("prompt:inject"); // always granted
  for (const rel of ["README.md", "references/RUNBOOK.md", "references/mcp-contract.md"]) {
    const command = fs.readFileSync(path.join(ROOT, rel), "utf8").match(/od plugin trust story-bibler --capabilities '([^']+)'/);
    assert.ok(command, `${rel} must show the trust command`);
    assert.deepEqual([...command[1].split(",")].sort(), [...required].sort(), rel);
  }
});

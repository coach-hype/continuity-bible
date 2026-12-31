/**
 * What this is: the CLI tests for the plugin's command and MCP server.
 * Why it exists: they prove each tool gives the same arguments by command and by server, and that a copied folder works.
 * How to use it: run npm test in the plugin folder.
 * Next step: add a case here when a plugin rule changes.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { TOOL_NAMES } from "../scripts/tools.mjs";

// The tool server needs its two packages. The rest of the repo needs none, so without them these tests say why they skip.
// Run npm ci in plugins/story-bibler to run every test here.
const installed = fs.existsSync(new URL("../node_modules/@modelcontextprotocol/sdk", import.meta.url));
const skip = installed ? false : "run npm ci in plugins/story-bibler first";
const { Client } = installed ? await import("@modelcontextprotocol/sdk/client/index.js") : {};
const { InMemoryTransport } = installed ? await import("@modelcontextprotocol/sdk/inMemory.js") : {};
const { createServer } = installed ? await import("../scripts/mcp-server.mjs") : {};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "scripts", "story-bibler.mjs");
const ECHO = "console.log(JSON.stringify(process.argv.slice(2)));\n";
const SCRIPTS = [
  "resolve-scene-context.mjs", "compile-panel.mjs", "compile-shot.mjs", "character-sheet.mjs",
  "gates/check-wardrobe-continuity.mjs", "check-approved-locks.mjs", "verify-continuity.mjs"
];

function makeBible(scripts = Object.fromEntries(SCRIPTS.map((s) => [s, ECHO]))) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibler-cli-"));
  fs.mkdirSync(path.join(dir, "scripts", "gates"), { recursive: true });
  for (const [rel, body] of Object.entries(scripts)) fs.writeFileSync(path.join(dir, "scripts", rel), body);
  return dir;
}

const cli = (args, { bible, file = CLI, cwd } = {}) =>
  spawnSync(process.execPath, [file, ...args], {
    encoding: "utf8",
    cwd,
    env: { ...process.env, ...(bible ? { STORY_BIBLER_ROOT: bible } : {}) }
  });

test("every tool gives the script the same arguments by command and by server", { skip }, async () => {
  const bible = makeBible();
  const bundle = path.join(bible, "bundle.json");
  fs.writeFileSync(bundle, JSON.stringify({ scenes: { dinner: {} } }));
  const manifest = path.join(bible, "story.json");
  fs.writeFileSync(manifest, JSON.stringify({ scenes: { dinner: {} } }));
  const cases = {
    resolve_scene_context: [
      { story_id: "s", scene_slug: "dinner", medium: "art", bundle_path: bundle, edition_id: "e" },
      ["--story-id", "s", "--scene-slug", "dinner", "--medium", "art", "--bundle-path", bundle, "--edition-id", "e"]
    ],
    compile_panel_prompt: [
      { scene: "dinner", story: "s", manifest, registry: "~/r.json" },
      ["--scene", "dinner", "--story", "s", "--manifest", manifest, "--registry=~/r.json"]
    ],
    compile_shot_prompt: [
      { scene: "dinner", shot: "2", story: "s", registry: "r.json", format: "json" },
      ["--scene", "dinner", "--shot", "2", "--story", "s", "--registry", "r.json", "--format", "json"]
    ],
    get_character_sheet: [
      { registry: "r.json", character: "lead", as_of: "2026-01-02", prompt: "base:front" },
      ["--registry", "r.json", "--character", "lead", "--as-of", "2026-01-02", "--prompt", "base:front"]
    ],
    check_wardrobe_continuity: [
      { wardrobe: "w.json", edition: ["a.json", "b.json"], weak_limit: 0 },
      ["--wardrobe", "w.json", "--edition", "a.json", "--edition", "b.json", "--weak-limit", "0"]
    ],
    check_approved_locks: [{ config: "c.json", root: "/tmp/story" }, ["--config", "c.json", "--root", "/tmp/story"]],
    verify_continuity: [{ root: "/tmp/story", only: "props", json: true }, ["--root", "/tmp/story", "--only", "props", "--json"]]
  };
  assert.deepEqual(Object.keys(cases).sort(), [...TOOL_NAMES].sort());

  const server = createServer({ env: { STORY_BIBLER_ROOT: bible } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(b), client.connect(a)]);
  try {
    for (const [name, [input, flags]] of Object.entries(cases)) {
      const viaServer = (await client.callTool({ name, arguments: input })).content[0].text;
      for (const spelling of [name, name.replaceAll("_", "-")]) {
        const run = cli([spelling, ...flags], { bible });
        assert.equal(run.status, 0, `${spelling}: ${run.stderr}`);
        assert.equal(run.stdout.trim(), viaServer, spelling);
      }
      assert.ok(JSON.parse(viaServer).length, name);
    }
  } finally {
    await client.close();
    await server.close();
  }
});

test("a failing check keeps its own exit code and output", () => {
  const bible = makeBible({ "verify-continuity.mjs": "console.log('FAIL pendant missing'); console.error('see scene 3'); process.exit(1);\n" });
  const run = cli(["verify_continuity", "--root", "/tmp/story"], { bible });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /FAIL pendant missing/);
  assert.match(run.stderr, /see scene 3/);
});

test("a missing fact exits 3 and says not in Bible yet", () => {
  const bible = makeBible({});
  const noScript = cli(["verify_continuity", "--root", "/tmp/story"], { bible });
  assert.equal(noScript.status, 3);
  assert.match(noScript.stderr, /^not in Bible yet/);
  assert.match(noScript.stderr, /STORY_BIBLER_ROOT/);

  const full = makeBible();
  const bundle = path.join(full, "bundle.json");
  fs.writeFileSync(bundle, JSON.stringify({ scenes: { real: {} } }));
  const noScene = cli(["resolve_scene_context", "--story-id", "s", "--scene-slug", "gone", "--medium", "art", "--bundle-path", bundle], { bible: full });
  assert.equal(noScene.status, 3);
  assert.match(noScene.stderr, /^not in Bible yet: scene "gone"/);
});

test("the panel tool refuses a scene it cannot find instead of filling in defaults", () => {
  const bible = makeBible();
  const manifest = path.join(bible, "story.json");
  fs.writeFileSync(manifest, JSON.stringify({ scenes: { real: {} } }));
  const refused = [
    [["--scene", "real"], /^not in Bible yet: no story manifest was given/],
    [["--scene", "real", "--manifest", "/no/such.json"], /^not in Bible yet: manifest not found/],
    [["--scene", "gone", "--manifest", manifest], /^not in Bible yet: scene "gone" is not in manifest/]
  ];
  for (const [args, message] of refused) {
    const run = cli(["compile_panel_prompt", ...args], { bible });
    assert.equal(run.status, 3, args.join(" "));
    assert.match(run.stderr, message);
    assert.equal(run.stdout, "");
  }
  assert.equal(cli(["compile_panel_prompt", "--scene", "real", "--manifest", manifest], { bible }).status, 0);
});

test("bad input exits 2 and names the problem", () => {
  const bible = makeBible();
  const bad = [
    [["nope"], /Unknown tool "nope"/],
    [["verify_continuity"], /--root is required/],
    [["verify_continuity", "--root"], /--root needs a value/],
    [["verify_continuity", "--root", "--json"], /--root needs a value/],
    [["verify_continuity", "--root", "/tmp", "--rot", "x"], /Unknown option --rot/],
    [["verify_continuity", "--root", "/tmp", "stray"], /Unexpected "stray"/],
    [["verify_continuity", "--root", "a", "--root", "b"], /--root was given twice/],
    [["compile_shot_prompt", "--scene", "x", "--format", "xml"], /--format must be one of: block, json/],
    [["get_character_sheet", "--registry", "r", "--character", "c", "--as-of", "May"], /--as-of must look like YYYY-MM-DD/],
    [["check_wardrobe_continuity", "--wardrobe", "w", "--edition", "e", "--weak-limit", "-1"], /--weak-limit must be a whole number/]
  ];
  for (const [args, message] of bad) {
    const run = cli(args, { bible });
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stderr, message);
    assert.equal(run.stdout, "");
  }
});

test("help lists every tool, and each tool's help lists its options", () => {
  for (const args of [[], ["--help"], ["help"]]) {
    const run = cli(args);
    assert.equal(run.status, 0);
    for (const name of TOOL_NAMES) assert.ok(run.stdout.includes(name), name);
  }
  const one = cli(["check_wardrobe_continuity", "--help"]);
  assert.equal(one.status, 0);
  assert.match(one.stdout, /--wardrobe.*required/);
  assert.match(one.stdout, /--weak-limit/);
});

test("the command works from a copied skill folder with nothing installed", () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), "bibler-copy-"));
  fs.copyFileSync(path.join(ROOT, "SKILL.md"), path.join(copy, "SKILL.md"));
  fs.cpSync(path.join(ROOT, "scripts"), path.join(copy, "scripts"), { recursive: true });
  const run = cli(["verify_continuity", "--root", "."], { bible: makeBible(), file: path.join(copy, "scripts", "story-bibler.mjs"), cwd: copy });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), ["--root", "."]);
});

test("both package commands start when run through a link, as npx does", { skip }, () => {
  const { bin } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibler-bin-"));
  const link = (name) => {
    const at = path.join(dir, name);
    fs.symlinkSync(path.join(ROOT, bin[name]), at);
    return at;
  };
  assert.match(cli(["--help"], { file: link("story-bibler-tools") }).stdout, /verify_continuity/);
  const hello = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } } });
  const server = spawnSync(process.execPath, [link("story-bibler-mcp")], { input: hello + "\n", encoding: "utf8", timeout: 5000 });
  assert.match(server.stdout, /"serverInfo"/);
});

test("SKILL.md shows a working command for every tool", () => {
  const skill = fs.readFileSync(path.join(ROOT, "SKILL.md"), "utf8");
  assert.match(skill, /scripts\/story-bibler\.mjs/);
  for (const name of TOOL_NAMES) assert.match(skill, new RegExp(`story-bibler\\.mjs" ${name} --`), name);
});

test("the engine is found around the plugin, and the old variable name still works", async () => {
  const { resolveBibleRoot } = await import("../scripts/tools.mjs");
  assert.equal(resolveBibleRoot({}), path.resolve(ROOT, "../.."));
  const old = fs.mkdtempSync(path.join(os.tmpdir(), "bibler-old-name-"));
  fs.mkdirSync(path.join(old, "scripts"));
  assert.equal(resolveBibleRoot({ CONTINUITY_BIBLE_ROOT: old }), old);
  fs.rmSync(old, { recursive: true });
});

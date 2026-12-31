/**
 * What this is: the server tests for the plugin's MCP server.
 * Why it exists: they prove the server lists its tools and passes real script output and errors back.
 * How to use it: run npm test in the plugin folder.
 * Next step: add a case here when a plugin rule changes.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The tool server needs its two packages. The rest of the repo needs none, so without them these tests say why they skip.
// Run npm ci in plugins/story-bibler to run every test here.
const installed = fs.existsSync(new URL("../node_modules/@modelcontextprotocol/sdk", import.meta.url));
const skip = installed ? false : "run npm ci in plugins/story-bibler first";
const { Client } = installed ? await import("@modelcontextprotocol/sdk/client/index.js") : {};
const { InMemoryTransport } = installed ? await import("@modelcontextprotocol/sdk/inMemory.js") : {};
const { createServer, TOOL_NAMES, NOT_IN_BIBLE } = installed ? await import("../scripts/mcp-server.mjs") : {};

function makeBible(scripts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bibler-test-"));
  fs.mkdirSync(path.join(dir, "scripts", "gates"), { recursive: true });
  for (const [rel, body] of Object.entries(scripts)) {
    const file = path.join(dir, "scripts", rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
  return dir;
}

async function connect(env) {
  const server = createServer({ env });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "bibler-test-client", version: "0.1.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, server };
}

test("server exposes exactly the seven named tools", { skip }, async () => {
  const root = makeBible();
  const { client, server } = await connect({ STORY_BIBLER_ROOT: root });
  try {
    const listed = await client.listTools();
    assert.deepEqual(listed.tools.map((t) => t.name).sort(), [...TOOL_NAMES].sort());
    assert.equal(listed.tools.length, 7);
  } finally {
    await client.close();
    await server.close();
  }
});

test("a tool wraps its Bible script and returns real stdout", { skip }, async () => {
  const root = makeBible({
    "check-approved-locks.mjs": "console.log('check-approved-locks: PASS — 134 locked pictures unchanged');\n"
  });
  const { client, server } = await connect({ STORY_BIBLER_ROOT: root });
  try {
    const result = await client.callTool({ name: "check_approved_locks", arguments: { config: "story/approved-locks.config.json", root: "/tmp/story" } });
    assert.equal(result.isError, undefined);
    assert.match(result.content[0].text, /PASS — 134 locked pictures unchanged/);
  } finally {
    await client.close();
    await server.close();
  }
});

test("a missing script returns not in Bible yet", { skip }, async () => {
  const root = makeBible();
  const { client, server } = await connect({ STORY_BIBLER_ROOT: root });
  try {
    const result = await client.callTool({ name: "verify_continuity", arguments: { root: "/tmp/story" } });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, new RegExp("^" + NOT_IN_BIBLE));
  } finally {
    await client.close();
    await server.close();
  }
});

test("resolver refuses a scene missing from the bundle instead of guessing", { skip }, async () => {
  const root = makeBible({
    "resolve-scene-context.mjs": "console.log(JSON.stringify({ scene_slug: 'guessed' }))\n"
  });
  const bundle = path.join(root, "bundle.json");
  fs.writeFileSync(bundle, JSON.stringify({ scenes: { "real-scene": {} } }));
  const { client, server } = await connect({ STORY_BIBLER_ROOT: root });
  try {
    const result = await client.callTool({
      name: "resolve_scene_context",
      arguments: { story_id: "s1", scene_slug: "missing-scene", medium: "art", bundle_path: bundle }
    });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /^not in Bible yet: scene "missing-scene" is not in bundle/);
  } finally {
    await client.close();
    await server.close();
  }
});

test("a failing check returns its real exit code as a result, not a crash", { skip }, async () => {
  const root = makeBible({
    "gates/check-wardrobe-continuity.mjs": "console.log('FAIL a coat changed colour'); process.exit(1);\n"
  });
  const { client, server } = await connect({ STORY_BIBLER_ROOT: root });
  try {
    const result = await client.callTool({
      name: "check_wardrobe_continuity",
      arguments: { wardrobe: "wardrobe.json", edition: ["edition.json"] }
    });
    assert.equal(result.isError, undefined);
    assert.match(result.content[0].text, /exit_code=1/);
    assert.match(result.content[0].text, /FAIL a coat changed colour/);
  } finally {
    await client.close();
    await server.close();
  }
});

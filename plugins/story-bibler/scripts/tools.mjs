/**
 * What this is: the plugin's tools. Each is a thin wrapper around one engine script.
 * Why it exists: the MCP server and the story-bibler command share this one list, so they cannot drift apart.
 * How to use it: import callTool(name, input). It needs only Node, so a copied skill folder works with nothing installed.
 * Next step: to add a tool, add one entry to TOOLS. The server, the command and its help pick it up.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CONFIG = JSON.parse(fs.readFileSync(path.join(HERE, "plugin.config.json"), "utf8"));
export const NOT_IN_BIBLE = CONFIG.missing_words;
const PRODUCT = CONFIG.product;

export function expandHome(value) {
  if (typeof value !== "string") return value;
  if (value === "~") return os.homedir();
  if (value.startsWith("~/")) return path.join(os.homedir(), value.slice(2));
  return value;
}

/** The engine folder a person named, from the first setting in engine_env that is set. */
const namedRoot = (env) => CONFIG.engine_env.map((name) => env[name]).find(Boolean);

/** Where the engine lives: the named folder, the repo this plugin sits in, then each engine_folders name at home and here. */
export function resolveBibleRoot(env = process.env) {
  const candidates = [];
  if (namedRoot(env)) candidates.push(expandHome(namedRoot(env)));
  const around = path.resolve(HERE, "../../..");
  if (fs.existsSync(path.join(around, CONFIG.engine_mark))) candidates.push(around);
  for (const name of CONFIG.engine_folders) candidates.push(path.join(os.homedir(), name), path.resolve(process.cwd(), name));
  for (const candidate of candidates) {
    const full = path.resolve(candidate);
    if (fs.existsSync(path.join(full, "scripts"))) return full;
  }
  return path.resolve(candidates[0]);
}

function bibleScriptPath(script, env = process.env, rootOverride) {
  const root = rootOverride ? path.resolve(expandHome(rootOverride)) : resolveBibleRoot(env);
  return { root, scriptPath: path.join(root, "scripts", script) };
}

/**
 * Spawn one Story Bibler engine script unchanged and return its real output.
 * Never throws for a missing script or failing check: the caller reads the honest result.
 */
export function runBibleScript({ script, args = [], env = process.env, cwd = process.cwd(), rootOverride, timeout = CONFIG.timeout_ms }) {
  const { root, scriptPath } = bibleScriptPath(script, env, rootOverride);
  if (!fs.existsSync(scriptPath)) {
    return {
      ok: false,
      missing: true,
      exitCode: null,
      text: `${NOT_IN_BIBLE}: script not found at ${scriptPath}. Set ${CONFIG.engine_env[0]} to your ${PRODUCT} folder.`
    };
  }
  const run = spawnSync(process.execPath, [scriptPath, ...args.map(String)], {
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: CONFIG.max_output_bytes,
    timeout
  });
  if (run.error) {
    return {
      ok: false,
      missing: false,
      exitCode: run.status,
      text: `check error: ${run.error.message}. Fix: check that Node can start the tool script.`
    };
  }
  const stdout = (run.stdout || "").trimEnd();
  const stderr = (run.stderr || "").trimEnd();
  const output = [stdout, stderr].filter(Boolean).join("\n");
  const exitCode = run.status ?? 1;
  return {
    ok: exitCode === 0,
    missing: false,
    exitCode,
    stdout,
    stderr,
    text: exitCode === 0 ? (output || "PASS") : `exit_code=${exitCode}\n${output}`
  };
}

/** Some Bible scripts fill in defaults for a scene they cannot find, so look for it first. Returns the gap, or null. */
function missingScene(kind, file, slug, scenesOf) {
  const full = path.resolve(expandHome(file));
  if (!fs.existsSync(full)) return `${NOT_IN_BIBLE}: ${kind} not found at ${full}. Fix: check the path.`;
  let scenes;
  try {
    scenes = scenesOf(JSON.parse(fs.readFileSync(full, "utf8")));
  } catch (error) {
    return `${NOT_IN_BIBLE}: ${kind} is not readable JSON (${error.message}). Fix: correct the JSON file.`;
  }
  return scenes && Object.hasOwn(scenes, slug) ? null : `${NOT_IN_BIBLE}: scene "${slug}" is not in ${kind} ${full}. Fix: add the scene or correct its slug.`;
}

const DAY = { pattern: /^\d{4}-\d{2}-\d{2}$/, like: "YYYY-MM-DD" };

/** Param types: string (default), strings (repeatable), enum, integer (0 or more), boolean. */
export const TOOLS = [
  {
    name: "resolve_scene_context",
    title: "Resolve scene context",
    description: `Run the ${PRODUCT} engine's scene-context resolver for one scene and medium. Returns the resolver JSON, or '${NOT_IN_BIBLE}' when the script, bundle, or scene is absent.`,
    script: "resolve-scene-context.mjs",
    params: {
      story_id: { required: true, description: "Story id the bundle was built for" },
      scene_slug: { required: true, description: "Scene slug present in the bundle" },
      medium: { type: "enum", values: CONFIG.mediums, required: true, description: "What the scene is for" },
      bundle_path: { required: true, description: "Path to the scene-context bundle JSON" },
      edition_id: { description: "Edition id" }
    },
    missing: ({ bundle_path, scene_slug }) => missingScene("bundle", bundle_path, scene_slug, (data) => data?.scenes),
    args({ story_id, scene_slug, medium, bundle_path, edition_id }) {
      const args = ["--story", story_id, "--scene", scene_slug, "--medium", medium, "--bundle", path.resolve(expandHome(bundle_path))];
      if (edition_id) args.push("--edition", edition_id);
      return args;
    }
  },
  {
    name: "compile_panel_prompt",
    title: "Compile panel prompt",
    description: `Run the ${PRODUCT} panel prompt compiler for one scene. Returns its JSON output, or '${NOT_IN_BIBLE}' when the script or data is missing.`,
    script: "compile-panel.mjs",
    params: {
      scene: { required: true, description: "Scene slug" },
      story: { description: "Story id" },
      manifest: { description: "Path to the story manifest that holds the scene; without it there are no facts to use" },
      registry: { description: "Path to character-registry.json" }
    },
    // Same lookup as the script: a "scenes" map, or the whole file as the map.
    missing: ({ manifest, scene }) =>
      manifest
        ? missingScene("manifest", manifest, scene, (data) => data?.scenes || data)
        : `${NOT_IN_BIBLE}: no story manifest was given, so there are no facts for scene "${scene}". Add the manifest path.`,
    args({ scene, story, manifest, registry }) {
      const args = ["--scene", scene];
      if (story) args.push("--story", story);
      if (manifest) args.push("--manifest", expandHome(manifest));
      if (registry) args.push("--registry", expandHome(registry));
      return args;
    }
  },
  {
    name: "compile_shot_prompt",
    title: "Compile shot prompt",
    description: `Run the ${PRODUCT} shot compiler for one scene or shot. Returns the prompt block or JSON, or '${NOT_IN_BIBLE}' when the script or data is missing.`,
    script: "compile-shot.mjs",
    params: {
      scene: { required: true, description: "Scene slug" },
      shot: { description: "Shot id" },
      story: { description: "Story id" },
      registry: { description: "Path to character-registry.json" },
      format: { type: "enum", values: ["block", "json"], description: "Prompt block (default) or data" }
    },
    args({ scene, shot, story, registry, format }) {
      const args = [scene];
      if (shot) args.push("--shot", shot);
      if (story) args.push("--story", story);
      if (registry) args.push("--registry", expandHome(registry));
      if (format === "json") args.push("--json");
      return args;
    }
  },
  {
    name: "get_character_sheet",
    title: "Get character sheet",
    description: `Run the ${PRODUCT} character sheet builder. Returns the look-sheet HTML or one reference prompt, or '${NOT_IN_BIBLE}' when the script or character is missing.`,
    script: "character-sheet.mjs",
    params: {
      registry: { required: true, description: "Path to character-registry.json" },
      character: { required: true, description: "Character id" },
      as_of: { ...DAY, description: "Story date" },
      prompt: { description: "<layer>:<view> for one reference prompt" }
    },
    args({ registry, character, as_of, prompt }) {
      const args = ["--registry", expandHome(registry), "--character", character];
      if (as_of) args.push("--as-of", as_of);
      if (prompt) args.push("--prompt", prompt);
      return args;
    }
  },
  {
    name: "check_wardrobe_continuity",
    title: "Check wardrobe continuity",
    description: `Run the ${PRODUCT} wardrobe continuity gate. Returns the real exit code and PASS/FAIL lines, or '${NOT_IN_BIBLE}' when the script is missing.`,
    script: "gates/check-wardrobe-continuity.mjs",
    params: {
      wardrobe: { required: true, description: "Wardrobe JSON with story_day_matrix" },
      edition: { type: "strings", required: true, description: "One or more reading-order JSON paths" },
      weak_limit: { type: "integer", description: "Most weak free-text reasons allowed" }
    },
    args({ wardrobe, edition, weak_limit }) {
      const args = ["--wardrobe", expandHome(wardrobe)];
      for (const file of edition) args.push("--edition", expandHome(file));
      if (weak_limit !== undefined) args.push("--weak-limit", String(weak_limit));
      return args;
    }
  },
  {
    name: "check_approved_locks",
    title: "Check approved locks",
    description: `Run the ${PRODUCT} approved picture locks and story roster gate. Returns the real exit code and PASS/FAIL lines, or '${NOT_IN_BIBLE}' when the script is missing.`,
    script: "check-approved-locks.mjs",
    params: {
      config: { required: true, description: "Path to approved-locks.config.json" },
      root: { description: "Story repo root; defaults to the current folder" }
    },
    args({ config, root }) {
      const args = ["--config", expandHome(config)];
      if (root) args.push("--root", expandHome(root));
      return args;
    }
  },
  {
    name: "verify_continuity",
    title: "Verify continuity",
    description: `Run the ${PRODUCT} full continuity gate runner for a story root. Returns real gate lines and exit code, or '${NOT_IN_BIBLE}' when the script is missing.`,
    script: "verify-continuity.mjs",
    params: {
      root: { required: true, description: "Story root to check" },
      only: { description: "Run one gate id" },
      json: { type: "boolean", description: "Return the machine report" }
    },
    args({ root, only, json }) {
      const args = ["--root", expandHome(root)];
      if (only) args.push("--only", only);
      if (json) args.push("--json");
      return args;
    }
  }
];

export const TOOL_NAMES = TOOLS.map((tool) => tool.name);

/** Run one tool. Input must already be checked by the caller (the server's schema or the command's parser). */
export function callTool(name, input, { env = process.env, cwd = process.cwd() } = {}) {
  const tool = TOOLS.find((item) => item.name === name);
  if (!tool) throw new Error(`Unknown tool "${name}". Fix: use a tool name from TOOLS.`);
  const gap = tool.missing?.(input);
  if (gap) return { ok: false, missing: true, exitCode: null, text: gap };
  return runBibleScript({ script: tool.script, args: tool.args(input), env, cwd, rootOverride: namedRoot(env) });
}

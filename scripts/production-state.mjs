#!/usr/bin/env node
/**
 * production-state.mjs: the one command to read and move one scene's production state.
 *
 * What this is: the command-line face of the production state record in registry/production-state.json.
 * Why it exists: people and agents need one safe path to check, compile, record, accept, hold or reject a shot.
 * How to use it: run node scripts/production-state.mjs <status|check|compile|record|accept|hold|reject|retire> [flags].
 * Next step: run status first; it prints the next legal move for each shot.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validate } from "../core/registry.mjs";
import { open } from "../core/spine.mjs";
import { applyMutation } from "../core/store.mjs";
import {
  checkProductionRecord, compiledJob, compiledPromptHash, nextState, resolveRequiredReferences, safeRelativePath, sha256Hex,
} from "../core/production-state.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

function firstExisting(candidates) {
  return candidates.find((file) => fs.existsSync(file)) || candidates[0];
}

function configFile(root) {
  return firstExisting([
    path.join(root, "scripts", "production-state.config.json"),
    path.join(root, "scripts", "continuity-bible", "production-state.config.json"),
    path.join(HERE, "production-state.config.json"),
    path.join(HERE, "..", "..", "production-state.config.json"),
  ]);
}

function schemaFile(root) {
  return firstExisting([
    path.join(root, "schemas", "continuity", "production-state.v1.schema.json"),
    path.join(root, "scripts", "continuity-bible", "production-state.v1.schema.json"),
    path.join(HERE, "..", "schemas", "continuity", "production-state.v1.schema.json"),
    path.join(HERE, "..", "production-state.v1.schema.json"),
  ]);
}

function parseArgs(argv) {
  const out = { _: [], root: process.cwd(), json: false, help: false };
  const flags = new Set(["root", "shot", "by", "reason", "file", "receipt", "maker", "width", "height", "ticket", "branch", "worktree", "actor", "at"]);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") out.json = true;
    else if (arg === "--help" || arg === "-h") out.help = true;
    else if (arg.startsWith("--")) {
      const key = arg.slice(2);
      if (!flags.has(key)) throw new Error(`unknown flag --${key}. Fix: run --help to see the flags.`);
      out[key] = argv[++i] || "";
    } else out._.push(arg);
  }
  return out;
}

function loadConfig(root) {
  const file = configFile(root);
  if (!fs.existsSync(file)) throw new Error(`production-state: config file is missing (${file}). Fix: restore scripts/production-state.config.json.`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function readBytes(root, rel) {
  if (!safeRelativePath(rel)) return null;
  const full = path.resolve(root, rel);
  const inside = full === path.resolve(root) || full.startsWith(path.resolve(root) + path.sep);
  return inside && fs.existsSync(full) ? fs.readFileSync(full) : null;
}

function recordOf(root) {
  const spine = open(root, { allowPartial: true });
  const record = spine.snapshots?.production;
  if (!record) throw new Error("production-state: registry/production-state.json is missing. Fix: add one record for this scene.");
  return record;
}

function check(root, record) {
  const config = loadConfig(root);
  const file = schemaFile(root);
  if (!fs.existsSync(file)) return { problems: [`schema file is missing (${file}). Fix: restore schemas/continuity/production-state.v1.schema.json.`], checked: 0, config };
  const schema = JSON.parse(fs.readFileSync(file, "utf8"));
  const shape = validate(schema, record, "$", schema).map((problem) => `schema: ${problem}. Fix: match schemas/continuity/production-state.v1.schema.json.`);
  const problems = checkProductionRecord(record, { config, schemaProblems: shape, readBytes: (rel) => readBytes(root, rel) });
  return { problems, checked: Object.keys(record.shots || {}).length, config };
}

function nowIso() { return new Date().toISOString(); }

function formatProblems(tool, problems) {
  for (const problem of problems) process.stderr.write(`${tool}: ${problem}\n`);
  return 1;
}

async function save(root, record, event, by, reason, extra = {}) {
  if (!/^(agent|human|operator|system):[A-Za-z0-9._-]+$/.test(String(by || ""))) {
    throw new Error("production-state: --by must look like agent:name or human:name. Fix: name who made the change.");
  }
  const result = await applyMutation({
    root,
    op: `production-${event}`,
    author: by,
    reason: String(reason || "").trim() || `${event} production state`,
    changes: [{ path: "registry/production-state.json", value: record }],
    ...extra,
  });
  return result;
}

function pushStep(shot, { event, from, to, reason, file = "", sha256 = "", by, at }) {
  shot.history = Array.isArray(shot.history) ? shot.history : [];
  shot.history.push({ at, event, from, to, reason: String(reason || ""), file, sha256, by });
}

function shotOf(record, shotId) {
  if (!shotId) throw new Error("production-state: --shot is required. Fix: name the shot id.");
  const shot = record.shots?.[shotId];
  if (!shot) throw new Error(`production-state: shot ${shotId} is not in the record. Fix: use one of ${Object.keys(record.shots || {}).join(", ") || "the shot ids in the file"}.`);
  return shot;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const command = options._[0] || "status";
  const root = path.resolve(options.root);
  if (options.help) {
    console.log("usage: node scripts/production-state.mjs <status|check|compile|record|accept|hold|reject|retire> [--root dir] [--shot id] [--by role:name] [flags]");
    console.log("Next step: run status to see each shot state and the legal next moves.");
    return 0;
  }
  if (command === "check") {
    const record = recordOf(root);
    const result = check(root, record);
    if (options.json) { console.log(JSON.stringify({ ok: result.problems.length === 0, checked: result.checked, problems: result.problems }, null, 2)); return result.problems.length ? 1 : 0; }
    if (result.problems.length) return formatProblems("production-state", result.problems);
    console.log(`production-state: pass (${result.checked} shot(s) checked)`);
    return 0;
  }
  if (command === "status") {
    const record = recordOf(root);
    const config = loadConfig(root);
    const result = check(root, record);
    const counts = {};
    for (const shot of Object.values(record.shots || {})) counts[shot.state] = (counts[shot.state] || 0) + 1;
    if (options.json) { console.log(JSON.stringify({ ok: result.problems.length === 0, scene_id: record.scene_id, states: counts, problems: result.problems }, null, 2)); return result.problems.length ? 1 : 0; }
    console.log(`scene ${record.scene_id}: ${Object.keys(record.shots || {}).length} shot(s)`);
    for (const state of config.states) if (counts[state]) console.log(`  ${state}: ${counts[state]}`);
    for (const [id, shot] of Object.entries(record.shots || {})) {
      const next = Object.keys(config.transitions[shot.state] || {});
      console.log(`  shot ${id}: ${shot.state}; next: ${next.length ? next.join(", ") : "none"}`);
    }
    if (result.problems.length) return formatProblems("production-state", result.problems);
    console.log("Next step: run compile --shot <id> before a render, then record, check, and accept or hold.");
    return 0;
  }
  if (command === "compile") {
    const record = recordOf(root);
    const config = loadConfig(root);
    const shot = shotOf(record, options.shot);
    const job = compiledJob(record, options.shot);
    if (job.problems.length) return formatProblems("production-state", job.problems);
    const prompt = compiledPromptHash(record, options.shot);
    const out = { ...job.job, prompt_sha256: prompt.hash };
    if (options.json) console.log(JSON.stringify(out, null, 2));
    else console.log(`shot ${options.shot}: prompt_sha256 ${prompt.hash}\n${JSON.stringify(out, null, 2)}`);
    if (options.by) {
      const from = shot.state;
      const next = nextState(from, "compile", config);
      const at = nowIso();
      shot.current = null;
      shot.decision = null;
      shot.state = next;
      pushStep(shot, { event: "compile", from, to: next, reason: options.reason || "compiled prompt job", by: options.by, at });
      await save(root, record, "compile", options.by, options.reason || "compiled prompt job");
    }
    return 0;
  }
  if (command === "record") {
    const record = recordOf(root);
    const config = loadConfig(root);
    const shot = shotOf(record, options.shot);
    const from = shot.state;
    const to = nextState(from, "render", config);
    const file = options.file || "";
    if (!safeRelativePath(file)) throw new Error("production-state: --file must be a repo-relative path. Fix: name the rendered picture.");
    const bytes = readBytes(root, file);
    if (!bytes) throw new Error(`production-state: file ${file} is missing. Fix: render the picture first.`);
    const receiptPath = options.receipt || "";
    if (!safeRelativePath(receiptPath)) throw new Error("production-state: --receipt must be a repo-relative path. Fix: name the checker receipt.");
    const receiptBytes = readBytes(root, receiptPath);
    if (!receiptBytes) throw new Error(`production-state: receipt ${receiptPath} is missing. Fix: run the independent checker first.`);
    const width = Number(options.width || 0);
    const height = Number(options.height || 0);
    if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1) throw new Error("production-state: --width and --height must be positive whole numbers. Fix: pass both.");
    const refs = resolveRequiredReferences(record, options.shot);
    if (refs.problems.length) return formatProblems("production-state", refs.problems);
    const prompt = compiledPromptHash(record, options.shot);
    if (prompt.problems.length) return formatProblems("production-state", prompt.problems);
    const at = nowIso();
    const by = options.by || "agent:production-state";
    if (shot.attempts >= config.max_attempts) throw new Error(`production-state: shot ${options.shot} already used ${shot.attempts} attempts. Fix: hold or reject the shot instead of trying again.`);
    shot.current = {
      file, sha256: sha256Hex(bytes), width, height, aspect_ratio: shot.aspect_ratio,
      prompt_sha256: prompt.hash, maker: options.maker || "", receipt: { path: receiptPath, sha256: sha256Hex(receiptBytes) },
      refs: refs.refs.map((ref) => ({ ref_id: ref.ref_id, role: ref.role, sha256: ref.sha256 })),
    };
    shot.decision = null;
    shot.attempts += 1;
    shot.state = to;
    pushStep(shot, { event: "render", from, to, reason: options.reason || "recorded render", file, sha256: shot.current.sha256, by, at });
    const saved = await save(root, record, "record", by, options.reason || "recorded render");
    console.log(`production-state: shot ${options.shot} now ${to} (${saved.status}). Next step: check, then accept or hold.`);
    return 0;
  }
  if (["accept", "hold", "reject", "retire"].includes(command)) {
    const record = recordOf(root);
    const config = loadConfig(root);
    const shot = shotOf(record, options.shot);
    const event = command === "accept" ? "accept" : command;
    const from = shot.state;
    const to = nextState(from, event, config);
    const by = options.by || "";
    const reason = String(options.reason || "").trim();
    if ((config.reason_events || []).includes(event) && !reason) throw new Error(`production-state: ${event} needs --reason. Fix: say why in plain words.`);
    if (event === "accept") {
      if (!reason) throw new Error("production-state: accept needs --reason. Fix: say why in plain words.");
      if (!shot.current) throw new Error(`production-state: shot ${options.shot} has no current picture. Fix: record a render first.`);
      shot.decision = { by, at: nowIso(), sha256: shot.current.sha256, reason };
    }
    const at = nowIso();
    pushStep(shot, { event, from, to, reason, file: shot.current?.file || "", sha256: shot.current?.sha256 || "", by, at });
    shot.state = to;
    await save(root, record, event, by, reason);
    console.log(`production-state: shot ${options.shot} moved ${from} -> ${to}. Next step: run check.`);
    return 0;
  }
  throw new Error(`production-state: unknown command "${command}". Fix: use status, check, compile, record, accept, hold, reject or retire.`);
}

main().then((code) => process.exit(code || 0)).catch((error) => {
  console.error(error.message);
  process.exit(error.exitCode || 1);
});

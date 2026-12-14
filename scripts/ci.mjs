#!/usr/bin/env node
/**
 * ci.mjs: the one list of checks, run in order, with the index rebuilt first.
 *
 * What this is: the pipeline entry point. It proves the index is current, then runs the steps of `npm run verify`,
 *   or only the fast ones when you pass --fast.
 * Why it exists: a pipeline with its own copy of the checks tells a different story from the one developers run. Here
 *   there is one list (the verify step in package.json), and --fast may only pick steps out of it, never add one.
 * How to use it: node scripts/ci.mjs [--fast] [--list]. Exit 0 is pass, 1 is a failure, 2 is bad usage.
 * Next step: on a failure the step is named with its exit code. Fix that step, then run the same command again.
 *
 * Terms, each with its concept page in the continuity bible:
 *   gate: docs/4-explanation/concepts/GATE.md
 *   stale docs: docs/4-explanation/concepts/STALE-DOCS.md
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const CONFIG_REL = path.join("scripts", "ci.config.json");
const SCHEMA = "continuity/ci@1";

/** The steps of npm run verify, in order. This is the only list of checks in the repo. */
export function verifySteps(pkg) {
  const verify = pkg?.scripts?.verify;
  if (typeof verify !== "string" || !verify.trim()) throw new Error("package.json: the verify step is missing or empty. Fix: restore it, because every check lives in it.");
  return verify.split(" && ").map((step) => step.trim()).filter(Boolean);
}

/** The fast steps. Each one must be a step of verify, word for word, or this throws. */
export function fastSteps({ pkg, config }) {
  if (config?.schema !== SCHEMA) throw new Error(`${CONFIG_REL}: schema is ${config?.schema || "missing"}, expected ${SCHEMA}. Fix: correct the header.`);
  const steps = verifySteps(pkg);
  for (const step of config.fast || []) {
    if (!steps.includes(step)) throw new Error(`${CONFIG_REL}: "${step}" is not a step of npm run verify, so --fast would be a second list of checks. Fix: add the step to verify, or take it out of the fast list.`);
  }
  return steps.filter((step) => config.fast.includes(step));
}

/** The steps to run, and the reason the list is what it is. */
export function planFor({ pkg, config, fast = false }) {
  return fast ? { steps: fastSteps({ pkg, config }), why: "the fast steps, each taken from verify" } : { steps: verifySteps(pkg), why: "every step of verify" };
}

/** Is the index current? Returns { stale, why } from the JSON that status --json writes. */
export function readStatus(text) {
  let status;
  try {
    status = JSON.parse(text);
  } catch {
    return { stale: true, why: "status --json did not print JSON, so the index cannot be shown current" };
  }
  if (status?.stale === false) return { stale: false, why: null };
  return { stale: true, why: status?.why || "the index does not match its sources" };
}

/** Run one step from the root, with its output shown. Returns { ok, code, output, seconds }. */
export function runStep({ root = ROOT, step, timeout = 30 * 60_000 }) {
  const started = Date.now();
  try {
    const output = execFileSync("bash", ["-c", step], { cwd: root, encoding: "utf8", timeout, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
    return { ok: true, code: 0, output, seconds: (Date.now() - started) / 1000 };
  } catch (error) {
    return { ok: false, code: error.status ?? 1, output: `${error.stdout || ""}${error.stderr || ""}`, seconds: (Date.now() - started) / 1000 };
  }
}

/** Command line. Exit 0 when every step passed and the index is current, 1 otherwise, 2 on bad usage. */
function main(argv) {
  const known = ["--fast", "--list", "--help"];
  const unknown = argv.filter((a) => a.startsWith("--") && !known.includes(a));
  if (unknown.length) {
    console.error(`ci: unknown argument ${unknown.join(" ")}. Fix: use --fast or --list.`);
    return 2;
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, CONFIG_REL), "utf8"));
  const { steps, why } = planFor({ pkg, config, fast: argv.includes("--fast") });
  if (argv.includes("--list")) {
    console.log(`ci: ${steps.length} step(s): ${why}`);
    steps.forEach((step, i) => console.log(`  ${String(i + 1).padStart(2)}. ${step}`));
    return 0;
  }

  // The index first: every check that reads a record reads it through the index, so a stale one makes the rest a lie.
  const reindex = runStep({ step: "node scripts/spine.mjs reindex" });
  if (!reindex.ok) {
    console.error(`ci: FAILED at reindex (exit ${reindex.code}).\n${reindex.output.slice(-2000)}`);
    return 1;
  }
  const status = runStep({ step: "node scripts/spine.mjs status --json" });
  const reading = readStatus(status.output);
  if (!reading.stale) console.log("ci: the index is current");
  else {
    console.error(`ci: FAILED. The index is not current after a reindex: ${reading.why}. Fix: read registry/.index/records.json and the sources it names.`);
    return 1;
  }

  console.log(`ci: running ${steps.length} step(s): ${why}`);
  const failed = [];
  for (const [index, step] of steps.entries()) {
    const result = runStep({ step });
    const mark = result.ok ? "ok  " : "FAIL";
    console.log(`ci: ${mark} ${String(index + 1).padStart(2)}/${steps.length} ${step} (${result.seconds.toFixed(1)}s)`);
    if (!result.ok) {
      failed.push({ step, code: result.code, output: result.output });
      break;
    }
  }
  if (failed.length) {
    const [first] = failed;
    console.error(`ci: FAILED at ${first.step} (exit ${first.code}). Its last output:\n${first.output.slice(-3000)}`);
    return 1;
  }
  console.log(`ci: pass. ${steps.length} step(s) passed and the index is current.`);
  return 0;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) process.exit(main(process.argv.slice(2)));

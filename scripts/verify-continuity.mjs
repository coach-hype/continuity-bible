#!/usr/bin/env node
/**
 * What this is: the continuity gate runner. It reads one gate list and runs every check, then prints one line per gate.
 * Why it exists: twenty-two rules were written down and none of them ran. This is the one command that runs them all and says pass or fail.
 * How to use it: run node scripts/verify-continuity.mjs --root . Add --only G01 to run one gate, or --json for a machine report. Exit 0 means clean, 1 means a gate failed, 2 means the command was misused.
 * Next step: read the FAIL lines, fix the first one, run it again. Nothing else in this repo needs to change to add a gate: add a row to the gate list.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { open } from "../core/spine.mjs";
import { composeAll } from "../core/compose.mjs";
import { hashOf } from "../core/hash.mjs";
import { checkReceipt, latestReceipt } from "../core/receipts.mjs";
import { verifyChain, detectHandEdits } from "../core/journal.mjs";
import { checkGaps, loadGaps } from "../core/gaps.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONFIG = path.join(HERE, "..", "gates", "continuity.gates.json");
const LEDGER_REL = path.join("registry", ".index", "gate-ledger.json");
const SEVERITY_ORDER = ["blocker", "warn", "info"];
const FAIL_LEVELS = ["blocker", "warn", "info"];

/** Read a JSON file, or return null when it is not there. */
function readJson(file) {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    return { __error: error.message };
  }
}

/** Read a text file, or return an empty string when it is not there. */
function readText(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
}

/** Every file under a folder, following folders down. */
function walk(dir, filter = () => true) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".worktrees") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, filter));
    else if (filter(full)) out.push(full);
  }
  return out;
}

/**
 * The environment for a git call about another folder. A commit hook sets GIT_DIR and GIT_INDEX_FILE, and git then
 * answers for the repo being committed instead of the folder named with -C or cwd. Dropping them asks the right repo.
 */
export function gitEnvFor() {
  const env = { ...process.env };
  for (const k of ["GIT_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE", "GIT_PREFIX", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY"]) delete env[k];
  return env;
}

/** The name of the repo a folder belongs to, even inside a worktree. */
export function repoName(root) {
  // A repo that records its own address is named by it, so a clone in a folder with another name still passes.
  const project = (readJson(path.join(root, "scripts", "remotes.config.json")) || {}).record?.project;
  if (project) return path.basename(project);
  try {
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8", env: gitEnvFor() }).trim();
    return path.basename(path.dirname(common));
  } catch (error) {
    return path.basename(root);
  }
}

/** The count of syllables in a word, by counting vowel groups. */
export function syllables(word) {
  const clean = String(word).toLowerCase().replace(/[^a-z]/g, "");
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const groups = clean.replace(/e$/, "").match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
}

/** The Flesch-Kincaid grade of a block of prose. Returns 0 for too little text. */
export function gradeOf(text) {
  // Count every line a reader reads as a sentence: paragraphs, bullet items and
  // blockquote prose. Headings are labels, table rows are lookup data, and code
  // is not prose, so those stay out. Bullets used to be dropped too, which let a
  // page pass while its hard sentences sat in a list.
  const prose = text
    .replace(/```[\s\S]*?```/g, " ")
    // A script block is machine metadata for search engines, not prose.
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/`[^`]*`/g, " ")
    // A long span in straight double quotes is someone else's sentence: a source
    // quote or the owner's words. Those stay verbatim, so they are not graded.
    .replace(/"[^"\n]{60,}"/g, " ")
    .split("\n")
    .filter((line) => !/^\s*#{1,6}\s/.test(line))
    .filter((line) => !/^\s*\|/.test(line))
    // A citation line names authors, papers and reports. Those names cannot be
    // shortened, so the line is reference data, not prose.
    .filter((line) => !/^\s*\*\*Source:\*\*/.test(line))
    .filter((line) => !/^\s*[:\-| ]+\s*$/.test(line))
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, " ").replace(/^\s*>\s?/, " "))
    .join(" ");
  const words = prose.match(/[A-Za-z][A-Za-z'-]*/g) || [];
  const sentences = prose.split(/[.!?]+/).filter((part) => part.trim().split(/\s+/).length > 2);
  if (words.length < 40 || sentences.length === 0) return 0;
  const total = words.reduce((sum, word) => sum + syllables(word), 0);
  return 0.39 * (words.length / sentences.length) + 11.8 * (total / words.length) - 15.59;
}

/** The environment variable that marks a node process as part of a traced verify replay. */
export const TRACE_ENV = "CONTINUITY_EXEC_TRACE";
const evidenceCache = new Map();

/** Split a shell command into the steps it runs one after another: "a && b" gives ["a", "b"]. Quoted text stays whole. */
export function verifySteps(command) {
  const steps = [];
  let current = "";
  let quote = "";
  const text = String(command || "");
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = "";
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === "&" && text[i + 1] === "&") {
      steps.push(current.trim());
      current = "";
      i += 1;
    } else {
      current += ch;
    }
  }
  if (current.trim()) steps.push(current.trim());
  return steps.filter(Boolean);
}

/** True when a step runs tests. A test can name or spawn a check, but a test run is never what wires a check. */
export function isTestStep(step) {
  const words = String(step).trim().split(/\s+/);
  // A test step spelled with an environment in front of it is still a test step: "env CI=1 node --test",
  // "CI=1 node --test" and "env -i node --test" all run tests, so none of them is wiring evidence.
  while (words.length) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0])) { words.shift(); continue; }
    if (words[0] === "env" || words[0] === "cross-env") {
      words.shift();
      while (words.length && (words[0].startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0]))) {
        const option = words.shift();
        if (option === "-u" || option === "--unset") words.shift();
      }
      continue;
    }
    break;
  }
  if (words[0] === "npm" && (words[1] === "test" || words[1] === "t" || (words[1] === "run" && words[2] === "test"))) return true;
  if (words[0] !== "node") return false;
  for (const word of words.slice(1)) {
    if (!word.startsWith("-")) return false;
    if (word === "--test" || word.startsWith("--test=")) return true;
  }
  return false;
}

/** True when a step is this runner itself. It is replayed for its in-process gates, but its own verdict is not a step result. */
function isRunnerStep(step) {
  return /(^|\s)node\s+(\S*\/)?scripts\/verify-continuity\.mjs(\s|$)/.test(String(step));
}

/** A repo-relative path with forward slashes, or "" when the file is outside the repo. */
function relInside(realRoot, file) {
  let full = file;
  try {
    full = fs.realpathSync(file);
  } catch {
    full = path.resolve(file);
  }
  const rel = path.relative(realRoot, full);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return "";
  return rel.split(path.sep).join("/");
}

/** Each function of one coverage entry that ran, keyed by name and start offset, with how often it ran. The module body (offset 0) is left out. */
function functionCounts(script) {
  const counts = new Map();
  for (const fn of script.functions || []) {
    const range = fn.ranges && fn.ranges[0];
    if (!range || range.startOffset <= 0 || range.count <= 0) continue;
    const key = `${fn.functionName}@${range.startOffset}`;
    counts.set(key, (counts.get(key) || 0) + range.count);
  }
  return counts;
}

/**
 * What loading one module alone runs: a fresh node process imports it and does nothing else, with V8 coverage on.
 * Returns the function counts that load makes, or null when the module cannot be loaded alone. Null fails closed:
 * the module is then not counted as called, so it must run as a program or be retired.
 */
function loadOnlyCounts(realRoot, rel, baseEnv) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "continuity-load-"));
  try {
    const env = { ...baseEnv, NODE_V8_COVERAGE: dir };
    delete env[TRACE_ENV];
    delete env.NODE_OPTIONS;
    if (process.env.NODE_OPTIONS) env.NODE_OPTIONS = process.env.NODE_OPTIONS;
    const url = pathToFileURL(path.join(realRoot, rel)).href;
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(url)});`], { cwd: realRoot, env, stdio: "ignore", timeout: 60 * 1000 });
    if (run.status !== 0) return null;
    const counts = new Map();
    for (const name of fs.readdirSync(dir).filter((file) => file.endsWith(".json"))) {
      const data = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
      for (const script of data.result || []) {
        if (script.url !== url) continue;
        for (const [key, count] of functionCounts(script)) counts.set(key, (counts.get(key) || 0) + count);
      }
    }
    return counts;
  } catch {
    return null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * What npm run verify actually executes, found by running it. Each step of the real verify command runs in the repo
 * with a probe loaded into every node process (scripts/exec-trace.mjs records the program each process ran) and with
 * V8 coverage on (which shows the functions a step called inside a module it loaded). Test steps are left out: a test
 * is never wiring. Returns {mains, called, failures}: the scripts that ran as a program, the modules with at least one
 * function that ran, and the steps that exited non-zero. runs lists each recorded program run as {rel, args, code}. A file name that only sits in a comment, a string, a test,
 * an unused import or a branch that never runs leaves no record in either set.
 */
export function executionEvidence(root, verifyScript) {
  if (process.env[TRACE_ENV]) return { nested: true };
  const realRoot = fs.realpathSync(root);
  if (evidenceCache.has(realRoot)) return evidenceCache.get(realRoot);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "continuity-exec-"));
  const trace = path.join(work, "trace.jsonl");
  const coverage = path.join(work, "coverage");
  fs.writeFileSync(trace, "");
  // The probe is the runner's own copy, so a repo under test cannot swap in a probe that reports runs it never made.
  const probe = pathToFileURL(path.join(HERE, "exec-trace.mjs")).href;
  const env = gitEnvFor();
  delete env.NODE_TEST_CONTEXT;
  env[TRACE_ENV] = trace;
  env.CONTINUITY_EXEC_REPLAY = "1";
  env.NODE_V8_COVERAGE = coverage;
  env.NODE_OPTIONS = [process.env.NODE_OPTIONS, `--import=${JSON.stringify(probe)}`].filter(Boolean).join(" ");
  const steps = verifySteps(verifyScript).filter((step) => !isTestStep(step));
  const failures = [];
  try {
    for (const step of steps) {
      const run = spawnSync("sh", ["-c", step], { cwd: realRoot, env, stdio: "ignore", timeout: 10 * 60 * 1000 });
      if (run.status !== 0 && !isRunnerStep(step)) failures.push(`"${step}" exited ${run.status ?? run.signal ?? "without a status"}`);
    }
    const mains = new Set();
    const runs = [];
    const excluded = new Set();
    for (const line of fs.readFileSync(trace, "utf8").split("\n")) {
      if (!line.trim()) continue;
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        continue;
      }
      // A test process, or a process a test started, is never wiring. Its coverage is dropped below as well.
      if (row.excluded) {
        excluded.add(String(row.pid));
        continue;
      }
      const rel = relInside(realRoot, String(row.main || ""));
      if (!rel) continue;
      mains.add(rel);
      runs.push({ rel, args: Array.isArray(row.args) ? row.args.map(String) : [], code: row.code });
    }
    const called = new Set();
    const loadOnly = new Map();
    const files = fs.existsSync(coverage) ? fs.readdirSync(coverage).filter((name) => name.endsWith(".json")) : [];
    for (const name of files) {
      // Node names each file coverage-<pid>-<time>-<n>.json. A file from an excluded process proves nothing.
      const pid = (name.match(/^coverage-(\d+)-/) || [])[1];
      if (!pid || excluded.has(pid)) continue;
      let data;
      try {
        data = JSON.parse(fs.readFileSync(path.join(coverage, name), "utf8"));
      } catch {
        continue;
      }
      for (const script of data.result || []) {
        if (!String(script.url || "").startsWith("file:")) continue;
        const rel = relInside(realRoot, fileURLToPath(script.url));
        if (!rel || called.has(rel)) continue;
        // Loading a module runs its body, and the body may call the module's own functions. Neither proves that
        // anything else used it. A module counts as called only when, in one process, a function ran more times than
        // loading the module alone makes it run.
        const counts = functionCounts(script);
        if (counts.size === 0) continue;
        if (!loadOnly.has(rel)) loadOnly.set(rel, loadOnlyCounts(realRoot, rel, env));
        const baseline = loadOnly.get(rel);
        if (baseline === null) continue;
        if ([...counts].some(([key, count]) => count > (baseline.get(key) || 0))) called.add(rel);
      }
    }
    const evidence = { mains, runs, called, failures, steps: steps.length };
    evidenceCache.set(realRoot, evidence);
    return evidence;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** The result an execution gate gives inside a traced replay. It cannot judge its own run, so it fails and never passes. */
function nestedResult() {
  return { status: "fail", problems: [`this run is inside a traced verify replay (${TRACE_ENV} is set), so it cannot judge what executed. Fix: run the gate directly, without ${TRACE_ENV}.`] };
}

/** One note naming the verify steps that failed while the evidence was gathered. */
function stepNote(evidence) {
  return evidence.failures.length ? `verify steps that exited non-zero during the replay: ${evidence.failures.join("; ")}` : undefined;
}

/** Every story folder under examples/, as repo-relative paths: examples/<name>/story or examples/<name>, holding scenes.json. */
function storyFolders(root) {
  const examples = path.join(root, "examples");
  if (!fs.existsSync(examples)) return [];
  const found = [];
  for (const entry of fs.readdirSync(examples, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const rel of [`examples/${entry.name}/story`, `examples/${entry.name}`]) {
      if (fs.existsSync(path.join(root, rel, "scenes.json"))) {
        found.push(rel);
        break;
      }
    }
  }
  return found.sort();
}

/** Find the ledger files the art gates should read. In consumer mode, only real data/art-ledger.json is accepted. */
function findLedgers(root, override, consumer = false) {
  if (override) return fs.existsSync(override) ? [override] : [];
  const candidates = consumer
    ? ["data/art-ledger.json"]
    : ["data/art-ledger.json", path.join("proposals", "gates-phase-3", "fixtures", "clean", "data", "art-ledger.json")];
  const found = [];
  for (const rel of candidates) {
    const full = path.join(root, rel);
    if (fs.existsSync(full)) found.push(full);
  }
  return found;
}

/** Load the two proposal checkers once, so each gate does not re-import them. */
async function loadProposals(root) {
  const base = fs.existsSync(path.join(root, "gates", "continuity.gates.json")) ? root : path.join(HERE, "..");
  const stylePath = path.join(base, "proposals", "gates-phase-3", "scripts", "lint-prompt-style.mjs");
  const provPath = path.join(base, "proposals", "gates-phase-3", "scripts", "verify-art-provenance.mjs");
  const style = fs.existsSync(stylePath) ? await import(pathToFileURL(stylePath).href) : null;
  const prov = fs.existsSync(provPath) ? await import(pathToFileURL(provPath).href) : null;
  return { style, prov };
}

/** The checks. Each returns {status, problems, note} and never throws on bad data. */
async function buildChecks(root, ledgers, config) {
  const pkg = readJson(path.join(root, "package.json")) || {};
  const pkgScripts = pkg.scripts || {};
  const verifyScript = String(pkgScripts.verify || "");
  const proposals = await loadProposals(root);
  const banned = (readJson(path.join(root, "schemas", "art-ledger.v1.schema.json")) || {})["x-banned-prompt-tokens"] || [];
  const art = (fn, requiredChecker, checkerName) => {
    if (!requiredChecker) {
      return { status: "fail", problems: [`missing art checker "${checkerName}". Fix: restore proposals/gates-phase-3/scripts/${checkerName}.`] };
    }
    if (ledgers.length === 0) {
      return { status: "skip", note: "no ledger here. This gate needs real data: data/art-ledger.json is not in this repo." };
    }
    const problems = [];
    for (const ledger of ledgers) {
      // A framework fixture owns its own picture folder, so its paths resolve from the fixture root.
      const fixtureRoot = path.relative(root, ledger).startsWith(`proposals${path.sep}`) ? path.dirname(path.dirname(ledger)) : root;
      const found = fn(ledger, fixtureRoot);
      for (const problem of found) {
        problems.push(`${path.relative(root, ledger)}: ${problem.at}: ${problem.message} Fix: ${problem.fix}`);
      }
    }
    return { status: problems.length ? "fail" : "ok", problems };
  };
  const invOnly = (inv) => (list) => list.filter((problem) => problem.inv === inv);

  return {
    "prompt-tokens": () => art((ledger, fixtureRoot) => invOnly("INV-001")(proposals.style.run({ ledger, root: fixtureRoot, banned })), proposals.style, "lint-prompt-style.mjs"),
    "picture-hash": () => art((ledger, fixtureRoot) => invOnly("INV-002")(proposals.prov.run({ ledger, root: fixtureRoot })), proposals.prov, "verify-art-provenance.mjs"),
    "real-ledger-run": () => {
      // The ledger check counts only when verify really ran it and it passed. Its name in the verify text proves nothing.
      const evidence = executionEvidence(root, verifyScript);
      if (evidence.nested) return nestedResult();
      const runs = evidence.runs.filter((run) => run.rel === "scripts/check-art-ledger.mjs");
      if (runs.length === 0) {
        return { status: "fail", problems: ["npm run verify never executed check-art-ledger.mjs, so a broken ledger passes every check. A name in a comment, string or echo is not a run. Fix: make a verify step run it."], note: stepNote(evidence) };
      }
      const failed = runs.filter((run) => run.code !== 0);
      if (failed.length) {
        return { status: "fail", problems: failed.map((run) => `check-art-ledger.mjs ${run.args.join(" ")} ran during verify and exited ${run.code}. Fix: repair the ledger it names.`), note: stepNote(evidence) };
      }
      const real = path.join(root, "data", "art-ledger.json");
      if (fs.existsSync(real)) {
        const onReal = runs.some((run) => run.args.some((arg) => path.resolve(root, arg) === path.resolve(real)));
        if (!onReal) return { status: "fail", problems: ["data/art-ledger.json is in this repo, but npm run verify only ran check-art-ledger.mjs on other input, so the real ledger is never read. Fix: run node scripts/check-art-ledger.mjs data/art-ledger.json in verify."], note: stepNote(evidence) };
        return { status: "ok", note: "verify ran check-art-ledger.mjs on data/art-ledger.json and it passed" };
      }
      return { status: "ok", note: `verify ran check-art-ledger.mjs (${runs.map((run) => run.args.join(" ") || "no arguments").join("; ")}) and it passed. This repo has no data/art-ledger.json, so there is no real ledger to read.` };
    },
    "maker-judge": () => art((ledger, fixtureRoot) => invOnly("INV-004")(proposals.prov.run({ ledger, root: fixtureRoot })), proposals.prov, "verify-art-provenance.mjs"),
    "prompt-placeholder": () => art((ledger, fixtureRoot) => invOnly("INV-005")(proposals.style.run({ ledger, root: fixtureRoot, banned })), proposals.style, "lint-prompt-style.mjs"),
    "path-hash-pair": () => art((ledger, fixtureRoot) => invOnly("INV-006")(proposals.prov.run({ ledger, root: fixtureRoot })), proposals.prov, "verify-art-provenance.mjs"),
    "banned-words": () => art((ledger, fixtureRoot) => invOnly("INV-007")(proposals.style.run({ ledger, root: fixtureRoot, banned })), proposals.style, "lint-prompt-style.mjs"),
    "one-place": () => art((ledger, fixtureRoot) => invOnly("INV-008")(proposals.prov.run({ ledger, root: fixtureRoot })), proposals.prov, "verify-art-provenance.mjs"),
    "wired-checks": () => {
      const evidence = executionEvidence(root, verifyScript);
      if (evidence.nested) return nestedResult();
      const scripts = walk(path.join(root, "scripts"), (file) => /^check-.*\.mjs$/.test(path.basename(file))).map((file) => path.relative(root, file).split(path.sep).join("/")).sort();
      const unwired = scripts.filter((rel) => !evidence.mains.has(rel));
      return unwired.length
        ? {
            status: "fail",
            problems: unwired.map((rel) => `${rel} runs in no check: npm run verify never executed it${evidence.called.has(rel) ? " (another script only called into it)" : ""}. A name in a comment, string, test, unused import or dead branch is not a run. Fix: make a verify step run it.`),
            note: stepNote(evidence),
          }
        : { status: "ok", note: stepNote(evidence) || `${scripts.length} check scripts executed by npm run verify` };
    },
    "docs-grade": () => {
      const pages = walk(path.join(root, "docs"), (file) => file.endsWith(".md"));
      const problems = [];
      const skipped = [];
      for (const page of pages) {
        const text = readText(page);
        // A generated page is a copy of source records, not authored prose. Grading it
        // would only move the words the generator copies, so it is named and left out.
        if (/generated by scripts\//.test(text.split("\n").slice(0, 4).join("\n"))) {
          skipped.push(path.relative(root, page));
          continue;
        }
        const grade = gradeOf(text);
        if (grade > 8) problems.push(`${path.relative(root, page)} reads at grade ${grade.toFixed(1)}, above 8. Cut long sentences and plain-word the jargon.`);
      }
      return {
        status: problems.length ? "fail" : "ok",
        problems,
        note: skipped.length ? `generated pages not graded: ${skipped.join(", ")}` : undefined,
      };
    },
    "server-pipeline": () => {
      const file = path.join(root, ".gitlab-ci.yml");
      if (!fs.existsSync(file)) return { status: "fail", problems: [".gitlab-ci.yml is not in the repo, so a push that skips the local hooks is never checked."] };
      return readText(file).includes("npm run verify")
        ? { status: "ok" }
        : { status: "fail", problems: [".gitlab-ci.yml exists but never runs npm run verify."] };
    },
    "publish-guard": () => {
      const missing = ["scripts/guard-publish-target.mjs", "test/publish-guard.test.mjs"].filter((rel) => !fs.existsSync(path.join(root, rel)));
      return missing.length ? { status: "fail", problems: missing.map((rel) => `${rel} is missing.`) } : { status: "ok" };
    },
    "trailers-documented": () => {
      const text = readText(path.join(root, "AGENTS.md"));
      if (!text) return { status: "skip", note: "AGENTS.md is not in this repo, so no trailer rule can be read." };
      const wanted = ["Agent:", "Delivers:", "Requested:"];
      const missing = wanted.filter((trailer) => !text.includes(trailer));
      return missing.length
        ? { status: "fail", problems: missing.map((trailer) => `AGENTS.md never names the "${trailer}" trailer, so a commit can omit it and still look correct.`) }
        : { status: "ok" };
    },
    "scratch-guard": () => {
      const file = path.join(root, "scripts", "git-hooks", "pre-commit");
      if (!fs.existsSync(file)) return { status: "fail", problems: ["scripts/git-hooks/pre-commit is missing, so a scratch file can be committed."] };
      return /scratch/i.test(readText(file)) ? { status: "ok" } : { status: "fail", problems: ["the pre-commit hook never mentions scratch files."] };
    },
    "private-gate": () => {
      const file = path.join(root, "scripts", "check-private.mjs");
      if (!fs.existsSync(file)) return { status: "fail", problems: ["scripts/check-private.mjs is missing."] };
      const evidence = executionEvidence(root, verifyScript);
      if (evidence.nested) return nestedResult();
      return evidence.mains.has("scripts/check-private.mjs") ? { status: "ok" } : { status: "fail", problems: ["check-private.mjs exists but npm run verify never executed it. Fix: make a verify step run it."], note: stepNote(evidence) };
    },
    "header-gate": () => {
      const file = path.join(root, "scripts", "check-self-explaining.mjs");
      if (!fs.existsSync(file)) return { status: "fail", problems: ["scripts/check-self-explaining.mjs is missing."] };
      const evidence = executionEvidence(root, verifyScript);
      if (evidence.nested) return nestedResult();
      return evidence.mains.has("scripts/check-self-explaining.mjs") ? { status: "ok" } : { status: "fail", problems: ["check-self-explaining.mjs exists but npm run verify never executed it. Fix: make a verify step run it."], note: stepNote(evidence) };
    },
    "no-dependencies": () => {
      // Only plugins/<name> and apps/<name> may use packages. They sit outside the engine, and the engine never loads them.
      const problems = [];
      for (const file of walk(root, (f) => path.basename(f) === "package.json")) {
        const rel = path.relative(root, file).split(path.sep).join("/");
        if (/^(plugins|apps)\/[^/]+\/package\.json$/.test(rel)) continue;
        const { dependencies = {}, devDependencies = {} } = rel === "package.json" ? pkg : JSON.parse(readText(file));
        for (const name of Object.keys({ ...dependencies, ...devDependencies })) problems.push(`${rel} depends on "${name}". The engine runs on Node's own library. Only plugins/ and apps/ may use packages.`);
      }
      const engine = ["scripts", "core", "bin"].filter((dir) => fs.existsSync(path.join(root, dir))).flatMap((dir) => walk(path.join(root, dir), (f) => f.endsWith(".mjs")));
      for (const file of engine) {
        if (/(?:from\s+|import\s*\(?\s*)["'][^"']*\/(?:plugins|apps)\//.test(readText(file))) problems.push(`${path.relative(root, file)} loads code from plugins/ or apps/. The engine must work without them.`);
      }
      return problems.length ? { status: "fail", problems } : { status: "ok" };
    },
    "files-cover-reads": () => {
      const files = Array.isArray(pkg.files) ? pkg.files : [];
      const readsSchemas = walk(path.join(root, "scripts"), (file) => file.endsWith(".mjs")).some((file) => /schemas\//.test(readText(file)));
      const problems = [];
      if (readsSchemas && !files.some((entry) => entry.startsWith("schemas"))) {
        problems.push("scripts read schemas/ but package.json files does not ship schemas/, so an installed copy fails at its first read.");
      }
      if (!files.includes("scripts/") && !files.includes("scripts")) problems.push("package.json files does not ship scripts/, so the commands it names cannot run.");
      return { status: problems.length ? "fail" : "ok", problems };
    },
    "package-identity": () => {
      const repo = repoName(root);
      const problems = [];
      if (pkg.name && pkg.name !== repo) problems.push(`package.json name is "${pkg.name}" but this repo is "${repo}". A name that points elsewhere makes every link wrong.`);
      for (const schema of walk(path.join(root, "schemas"), (file) => file.endsWith(".json"))) {
        const id = String((readJson(schema) || {}).$id || "");
        if (!id) continue;
        if (/relator-app/.test(id)) problems.push(`${path.relative(root, schema)} has $id "${id}", which names another repo.`);
      }
      return { status: problems.length ? "fail" : "ok", problems };
    },
    "relator-sync-ci": () => {
      const sibling = path.join(root, "..", "relator-app");
      const file = path.join(sibling, ".gitlab-ci.yml");
      if (!fs.existsSync(sibling)) return { status: "skip", note: "relator-app is not beside this repo. This gate needs real data and a human approval." };
      // The pipeline that decides what CI runs is the one on the default branch. A working
      // folder can be sitting on another agent's branch, and its copy of this file says
      // nothing about what main runs.
      // Read main only when the sibling is its own repo. A fixture folder sits inside some
      // other repo, and git would answer for that parent instead of for relator-app.
      let onMain = "";
      try {
        const top = execFileSync("git", ["-C", sibling, "rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: gitEnvFor() }).trim();
        if (fs.realpathSync(top) === fs.realpathSync(sibling)) {
          onMain = execFileSync("git", ["-C", sibling, "show", "origin/main:.gitlab-ci.yml"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: gitEnvFor() });
        }
      } catch {
        onMain = "";
      }
      const pipeline = onMain || (fs.existsSync(file) ? readText(file) : "");
      if (!pipeline) return { status: "skip", note: "relator-app has no .gitlab-ci.yml on main and none in the folder, so there is no pipeline to check." };
      return /sync-continuity/.test(pipeline)
        ? { status: "ok" }
        : { status: "fail", problems: ["relator-app's pipeline never runs the sync check."] };
    },
    "stories-covered": () => {
      // A story is examples/<name>/story or examples/<name> itself, holding scenes.json: the same shape core/journal.mjs tracks.
      const stories = storyFolders(root);
      if (stories.length === 0) return { status: "skip", note: "no story folder (a folder with scenes.json) is under examples/, so this gate has nothing to check" };
      const evidence = executionEvidence(root, verifyScript);
      if (evidence.nested) return nestedResult();
      const checks = evidence.runs.filter((run) => run.rel === "scripts/story.mjs" && run.args[0] === "check" && run.args[1]);
      const problems = [];
      for (const rel of stories) {
        const target = path.resolve(root, rel);
        const hits = checks.filter((run) => path.resolve(root, run.args[1]) === target);
        if (hits.length === 0) problems.push(`${rel} is never checked by npm run verify: no verify step ran node scripts/story.mjs check ${rel}. A folder name in the verify text is not a run.`);
        else if (hits.every((run) => run.code !== 0)) problems.push(`${rel} was checked during verify, but node scripts/story.mjs check ${rel} exited ${hits[0].code}. Fix: repair the story it names.`);
      }
      return problems.length ? { status: "fail", problems, note: stepNote(evidence) } : { status: "ok", note: `verify ran the story check on ${stories.join(", ")}` };
    },
    "retired-guard": () => {
      const file = path.join(root, "scripts", "check-story-retired.mjs");
      if (!fs.existsSync(file)) return { status: "skip", note: "no retired-scene check in this repo. This gate needs real data." };
      const evidence = executionEvidence(root, verifyScript);
      if (evidence.nested) return nestedResult();
      return evidence.mains.has("scripts/check-story-retired.mjs") ? { status: "ok" } : { status: "fail", problems: ["check-story-retired.mjs exists but npm run verify never executed it. Fix: make a verify step run it."], note: stepNote(evidence) };
    },
    "knowledge": () => recordGate(root, "g23-knowledge"),
    "props": () => recordGate(root, "g24-props"),
    "proposals": () => recordGate(root, "g25-proposals"),
    "world": () => recordGate(root, "g26-world"),
    "facts": () => recordGate(root, "g27-facts"),
    "production-state": () => recordGate(root, "g36-production-state"),
    "environment-plate": () => {
      const file = path.join(root, "scripts", "gates", "check-environment-plate.mjs");
      if (!fs.existsSync(file)) return { status: "fail", problems: ["missing gate implementation scripts/gates/check-environment-plate.mjs. Fix: restore scripts/gates/check-environment-plate.mjs."] };
      const run = spawnSync(process.execPath, [file, "--root", root, "--json"], { encoding: "utf8" });
      if (run.status !== 0 || !run.stdout) return { status: "fail", problems: [String(run.stderr || run.stdout || "check-environment-plate did not run").trim()] };
      const report = JSON.parse(run.stdout);
      return report.ok ? { status: "ok", note: report.note } : { status: "fail", problems: report.problems };
    },
    "receipts": () => {
      const latest = latestReceipt(root);
      if (!latest) return { status: "ok", note: "no receipt yet; this run writes the first one." };
      const check = checkReceipt(root, latest);
      return check.ok ? { status: "ok" } : { status: "fail", problems: check.mismatches.map((row) => `${row.path}: recorded ${row.recorded}, now ${row.actual || "missing"}. Fix: restore the file, or run g28-receipts --accept.`) };
    },
    "journal": () => {
      const chain = verifyChain(root);
      const edits = detectHandEdits(root);
      const problems = [...chain.problems, ...edits.map((row) => `${row.path}: ${row.why}${row.recorded ? ` (recorded ${row.recorded.slice(0, 19)}, now ${String(row.actual).slice(0, 19)})` : ""}. Fix: run the change through core/store.mjs.`)];
      return { status: problems.length ? "fail" : "ok", problems };
    },
    "inventory": () => {
      const file = path.join(root, "scripts", "check-inventory.mjs");
      if (!fs.existsSync(file)) return { status: "fail", problems: ["scripts/check-inventory.mjs is missing, so a missing legacy file passes. Fix: restore it."] };
      const out = execFileSync(process.execPath, [file, "--root", root], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      return { status: "ok", note: String(out).trim().split("\n").pop() };
    },
    "pins": () => {
      const file = path.join(root, "scripts", "check-pin-closure.mjs");
      if (!fs.existsSync(file)) return { status: "fail", problems: ["scripts/check-pin-closure.mjs is missing, so a pin can miss a file it imports."] };
      const out = execFileSync(process.execPath, [file, "--root", root], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      return { status: "ok", note: String(out).trim().split("\n").pop() };
    },
    "spine-identity": () => {
      const a = hashOf(composeAll({ spine: open(root) }));
      const b = hashOf(composeAll({ spine: open(root) }));
      const volatileA = hashOf({ id: "x", generatedAt: "2026-01-01", checkedAt: "a" });
      const volatileB = hashOf({ id: "x", generatedAt: "2026-12-11", checkedAt: "b" });
      const problems = [];
      if (a !== b) problems.push(`two fresh reads of the same files compose to ${a.slice(0, 19)} and ${b.slice(0, 19)}. Fix: the hash must drop every volatile field.`);
      if (volatileA !== volatileB) problems.push(`a volatile field changed the hash (${volatileA.slice(0, 19)} vs ${volatileB.slice(0, 19)}). Fix: add it to VOLATILE in core/hash.mjs.`);
      return { status: problems.length ? "fail" : "ok", problems, note: `compose ${a.slice(0, 19)}, volatile fields ignored` };
    },
    "gaps": () => {
      const spine = open(root);
      const unlinked = Object.entries(spine.index.platesByToken).filter(([token]) => !spine.index.byId[token]).length;
      const strays = walk(path.join(root, "scripts"), (file) => file.endsWith(".schema.json")).length;
      const guard = readJson(path.join(root, "scripts", "guard-registry-readers.config.json")) || {};
      const core = new Set(["core/registry.mjs", "core/spine.mjs", "scripts/lib.mjs", "scripts/names.mjs"]);
      const legacyReaders = (guard.loader || []).filter((file) => !core.has(file)).length;
      const problems = checkGaps(loadGaps(root), { "unlinked-plates": unlinked, "stray-script-schemas": strays, "legacy-authority-readers": legacyReaders });
      return { status: problems.length ? "fail" : "ok", problems };
    },
    "schema-home": () => {
      const problems = [];
      const ids = new Map();
      for (const file of walk(path.join(root, "schemas"), (item) => item.endsWith(".schema.json"))) {
        const id = String((readJson(file) || {}).$id || "");
        if (!id) continue;
        if (ids.has(id)) problems.push(`${path.relative(root, file)} and ${path.relative(root, ids.get(id))} share $id ${id}. Fix: one schema, one home.`);
        ids.set(id, file);
      }
      const strays = walk(path.join(root, "scripts"), (file) => file.endsWith(".schema.json")).length;
      if (strays > 0) problems.push(`${strays} schema file(s) still live under scripts/. Fix: move them under schemas/.`);
      return { status: problems.length ? "fail" : "ok", problems, note: strays ? `${strays} stray schema(s) under scripts/` : "one home for every schema" };
    },
    "silent-checks": () => {
      const evidence = executionEvidence(root, verifyScript);
      if (evidence.nested) return nestedResult();
      const retired = new Map((config.retired_checks || []).map((row) => [row.file, row]));
      const files = [...new Set([
        ...walk(path.join(root, "scripts"), (file) => /^check-.*\.mjs$/.test(path.basename(file))),
        ...walk(path.join(root, "scripts", "gates"), (file) => file.endsWith(".mjs")),
      ])].map((file) => path.relative(root, file).split(path.sep).join("/")).sort();
      const problems = [];
      for (const rel of files) {
        // A check-*.mjs file is a check: it counts only when verify runs it as a program. Any other gate module is a
        // helper or an in-process gate: it counts when verify runs it, or when at least one of its functions ran.
        const isCheck = /^check-/.test(path.basename(rel));
        const ran = evidence.mains.has(rel) || (!isCheck && evidence.called.has(rel));
        if (retired.has(rel)) {
          if (ran) problems.push(`${rel} is retired in the ledger, but npm run verify executed it. Fix: drop the stale retirement from retired_checks.`);
          continue;
        }
        if (ran) continue;
        const why = isCheck && evidence.called.has(rel) ? "only called into, never run as a check" : "never executed";
        problems.push(`${rel} runs in no check and is not retired (${why} by npm run verify). Fix: make a verify step run it, or retire it in gates/continuity.gates.json retired_checks with a reason, owner and date.`);
      }
      for (const row of config.retired_checks || []) {
        if (!row.reason || !row.owner || !row.date) problems.push(`${row.file} is retired in the ledger without a reason, owner and date. Fix: give the retirement all three.`);
        if (!fs.existsSync(path.join(root, String(row.file || "")))) problems.push(`${row.file} is retired in the ledger but is not in the repo. Fix: drop the stale retirement.`);
      }
      return problems.length ? { status: "fail", problems, note: stepNote(evidence) } : { status: "ok", note: stepNote(evidence) || `${files.length} checks and gate modules executed or retired` };
    },
  };
}

/** Run one record gate through the spine, so the gate never opens an authority file on its own. */
async function recordGate(root, name) {
  const gatePath = fs.existsSync(path.join(root, "gates", "continuity.gates.json"))
    ? path.join(root, "scripts", "gates", `${name}.mjs`)
    : path.join(HERE, "gates", `${name}.mjs`);
  if (!fs.existsSync(gatePath)) {
    return { status: "fail", problems: [`missing gate implementation "scripts/gates/${name}.mjs". Fix: restore scripts/gates/${name}.mjs.`] };
  }
  const module = await import(pathToFileURL(gatePath).href);
  const spine = open(root);
  const { problems, checked } = module.run(spine);
  return { status: problems.length ? "fail" : "ok", problems, note: checked !== undefined ? `${checked} record(s)` : undefined };
}

/** Parse the command line. */
function parseArgs(argv) {
  const options = { config: DEFAULT_CONFIG, root: process.cwd(), ledger: "", only: "", failOn: "", json: false, explain: false, consumer: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--config") options.config = argv[++i];
    else if (arg === "--root") options.root = path.resolve(argv[++i]);
    else if (arg === "--ledger") options.ledger = path.resolve(argv[++i]);
    else if (arg === "--only") options.only = argv[++i];
    else if (arg === "--fail-on") options.failOn = argv[++i];
    else if (arg === "--json") options.json = true;
    else if (arg === "--explain") options.explain = true;
    else if (arg === "--consumer") options.consumer = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else {
      process.stderr.write(`verify-continuity: unknown argument "${arg}". Run with --help.\n`);
      process.exit(2);
    }
  }
  return options;
}

/** Run every gate and return the results. */
export async function runGates(options) {
  const config = readJson(options.config);
  if (!config || config.__error) {
    process.stderr.write(`verify-continuity: cannot read the gate list at ${options.config}${config && config.__error ? ` (${config.__error})` : ""}.\n`);
    process.exit(2);
  }
  const failOn = options.failOn || config.failOn || "blocker";
  if (!FAIL_LEVELS.includes(failOn)) {
    process.stderr.write(`verify-continuity: --fail-on must be blocker, warn or info, not "${failOn}".\n`);
    process.exit(2);
  }
  const gates = options.only ? config.gates.filter((gate) => gate.id === options.only || gate.inv === options.only) : config.gates;
  if (gates.length === 0) {
    process.stderr.write(`verify-continuity: no gate matches "${options.only}".\n`);
    process.exit(2);
  }
  const ledgers = findLedgers(options.root, options.ledger, options.consumer);
  const checks = await buildChecks(options.root, ledgers, config);
  const results = [];
  for (const gate of gates) {
    if (gate.state === "retired") {
      const retired = gate.retired || {};
      const missing = ["reason", "owner", "date"].filter((key) => !String(retired[key] || "").trim());
      const result = missing.length
        ? { status: "fail", problems: [`${gate.id} is retired without ${missing.join(", ")}. Fix: a retirement needs a reason, an owner and a date.`] }
        : { status: "retired", note: `${retired.reason} (owner ${retired.owner}, ${retired.date})` };
      results.push({ ...gate, ...result });
      continue;
    }
    if ((gate.state || "firing") !== "firing") {
      results.push({ ...gate, status: "fail", problems: [`${gate.id} has state "${gate.state}". Fix: use firing or retired(reason, owner, date).`] });
      continue;
    }
    const missingReqs = [];
    for (const req of gate.requires || []) {
      if (req === "proposals/gates-phase-3/fixtures/clean/data/art-ledger.json") {
        if (options.consumer) {
          if (!fs.existsSync(path.join(options.root, "data", "art-ledger.json"))) missingReqs.push("data/art-ledger.json");
        } else if (ledgers.length === 0) {
          missingReqs.push(req);
        }
      } else if (!fs.existsSync(path.join(options.root, req))) {
        missingReqs.push(req);
      }
    }
    if (missingReqs.length > 0) {
      results.push({ ...gate, status: "fail", problems: missingReqs.map((req) => `missing required input "${req}". Fix: commit ${req}, or retire this gate in the ledger with a reason, owner and date.`) });
      continue;
    }
    const check = checks[gate.check];
    let result;
    if (!check) result = { status: "fail", problems: [`no check is implemented for "${gate.check}".`] };
    else {
      try {
        result = await check();
      } catch (error) {
        result = { status: "fail", problems: [`the check crashed: ${error.message}`] };
      }
    }
    // A SKIP is not a state a firing gate may hide in: its required input is missing, so it fails.
    if (result.status === "skip") {
      result = { status: "fail", problems: [`${result.note || "a required input is missing"}. Fix: commit the input (${(gate.requires || []).join(", ") || "see the gate"}), or retire this gate in the ledger with a reason, owner and date.`] };
    }
    results.push({ ...gate, ...result });
  }
  return { results, failOn, config };
}

/** Write the machine-readable gate ledger: one row per gate with its state and result. */
function writeLedger(root, results) {
  // Only a real repo gets the derived artifact. A fixture folder is read-only, so a run there leaves no trace.
  if (!fs.existsSync(path.join(root, "logs", "story-mutations.jsonl"))) return;
  const file = path.join(root, LEDGER_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const ledger = {
    at: new Date().toISOString(),
    count: results.length,
    firing: results.filter((row) => row.state === "firing").length,
    retired: results.filter((row) => row.state === "retired").length,
    gates: results.map((row) => ({ id: row.id, inv: row.inv, severity: row.severity, state: row.state, status: row.status, requires: row.requires || [], problems: row.problems || [] })),
  };
  fs.writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`);
}

/** Print the results, one line per gate. */
function print(results, failOn) {
  const counts = { blocker: 0, warn: 0, info: 0 };
  let below = 0;
  for (const result of results) {
    const head = `${result.id} ${result.inv} [${result.severity}]`;
    if (result.status === "ok") {
      process.stdout.write(`ok   ${head}${result.note ? `: ${result.note}` : ""}\n`);
    } else if (result.status === "retired") {
      process.stdout.write(`retired ${head}: ${result.note}\n`);
    } else if (result.status === "skip") {
      process.stdout.write(`SKIP ${head}: ${result.note}\n`);
    } else {
      const failing = SEVERITY_ORDER.indexOf(result.severity) <= SEVERITY_ORDER.indexOf(failOn);
      if (failing) counts[result.severity] += 1;
      else below += 1;
      const problems = result.problems || ["the check failed with no message."];
      problems.forEach((problem, index) => {
        const label = index === 0 ? `FAIL ${head}: ${result.message} ` : `     ${result.id}: `;
        process.stderr.write(`${label}${problem}\n`);
      });
    }
  }
  const total = counts.blocker + counts.warn + counts.info;
  const extra = below ? `; ${below} more below the line` : "";
  const line = `continuity gate: ${total === 0 ? "pass" : "fail"} (${counts.blocker} blocker, ${counts.warn} warn, ${counts.info} info; failing on ${failOn} and above${extra})`;
  process.stdout.write(`${line}\n`);
  return total;
}

if (process.argv[1] && process.argv[1].endsWith("verify-continuity.mjs")) {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write("usage: verify-continuity.mjs [--config file] [--root dir] [--ledger file] [--only G01|INV-001] [--fail-on blocker|warn|info] [--json]\n");
    process.exit(0);
  }
  const { results, failOn } = await runGates(options);
  writeLedger(options.root, results);
  if (options.explain) {
    // Explain adds each gate's metadata and status to the normal report. It never replaces the report: the FAIL lines,
    // their reasons and the verdict come from the same result objects and the same printer as a normal run.
    for (const result of results) {
      const state = result.state === "retired" ? `retired(${result.retired?.reason || "-"}; owner ${result.retired?.owner || "-"}; ${result.retired?.date || "-"})` : result.state || "firing";
      process.stdout.write(`${String(result.id).padEnd(22)} ${String(result.inv).padEnd(10)} ${String(result.severity).padEnd(7)} ${String(result.status).toUpperCase().padEnd(7)} ${state} needs: ${(result.requires || []).join(", ") || "nothing"}\n`);
    }
    const retired = results.filter((result) => result.status === "retired").length;
    process.stdout.write(`explain: ${results.length} gates, ${results.length - retired} firing, ${retired} retired\n`);
    const total = print(results, failOn);
    process.exit(total === 0 ? 0 : 1);
  }
  if (options.json) {
    process.stdout.write(`${JSON.stringify({ failOn, results }, null, 2)}\n`);
    process.exit(results.some((result) => result.status === "fail" && SEVERITY_ORDER.indexOf(result.severity) <= SEVERITY_ORDER.indexOf(failOn)) ? 1 : 0);
  }
  const total = print(results, failOn);
  process.exit(total === 0 ? 0 : 1);
}

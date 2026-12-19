#!/usr/bin/env node
/**
 * check-two-masters.mjs: the gate for the two masters, run over a range of commits.
 *
 * What this is: the check that each unit of work names the framework change and the example story change it makes.
 * Why it exists: a unit with no such line traces to neither master. Then nobody can say what moved.
 * How to use it: node scripts/check-two-masters.mjs [--range <rev>] [--blocking] [--root <dir>].
 *   Without --blocking it warns and exits 0. That is the advisory phase. With it, a missing line exits 1.
 * Next step: on a warning, add both lines to the commit body. No story change? Write the "none" line and say why.
 *
 * Terms, each with its concept page in the continuity bible:
 *   two masters: docs/4-explanation/concepts/TWO-MASTERS.md
 *   gate: docs/4-explanation/concepts/GATE.md
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const BASELINE_REL = path.join("scripts", "two-masters-baseline.json");
const STATEMENTS_REL = path.join("scripts", "two-masters-statements.json");

export const M1 = "Master 1 (framework):";
export const M2 = "Master 2 (example story):";
export const NONE = "none — no example story change";
/** A line that says nothing ("tba", "n/a") does not name a change. */
export const MIN = 20;

/** The bash-safe git call, with the hook's GIT_* exports dropped so it reads the folder it is given. */
const GIT_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
function git(root, ...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", env: GIT_ENV, stdio: ["ignore", "pipe", "ignore"] }).trim();
}

/** The commits in a range, newest first, as { sha, subject, body }. */
export function units({ root = ROOT, range = "HEAD" } = {}) {
  let out = "";
  try {
    out = execFileSync("git", ["log", "--format=%H%x1f%s%x1f%B%x1e", range], { cwd: root, encoding: "utf8", env: GIT_ENV, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return [];
  }
  return out.split("\x1e").map((chunk) => chunk.trim()).filter(Boolean).map((chunk) => {
    const [sha, subject, body] = chunk.split("\x1f");
    return { sha: sha.trim(), subject: (subject || "").trim(), body: body || "" };
  });
}

/** The problems with one unit, each naming the unit and what to write. An empty list means both masters are named. */
export function problemsWith(unit) {
  const lines = (prefix) => unit.body.split("\n").filter((line) => line.trim().startsWith(prefix));
  const enough = (line, prefix) => line.trim().slice(prefix.length).trim().length >= MIN;
  const out = [];
  const one = lines(M1);
  const two = lines(M2);
  if (one.length !== 1) out.push(`${unit.sha.slice(0, 8)}: ${one.length === 0 ? "no" : one.length} "${M1}" line${one.length > 1 ? "s" : ""}; exactly one is needed`);
  else if (!enough(one[0], M1)) out.push(`${unit.sha.slice(0, 8)}: the "${M1}" line has fewer than ${MIN} characters after the label`);
  if (two.length !== 1) out.push(`${unit.sha.slice(0, 8)}: ${two.length === 0 ? "no" : two.length} "${M2}" line${two.length > 1 ? "s" : ""}; exactly one is needed`);
  else if (!enough(two[0], M2)) out.push(`${unit.sha.slice(0, 8)}: the "${M2}" line has fewer than ${MIN} characters after the label`);
  return out;
}

/** The cutoff commit: every commit at or before it predates the gate, so it is read but never failed. */
export function baseline({ root = ROOT, file = BASELINE_REL } = {}) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) return null;
  const data = JSON.parse(fs.readFileSync(full, "utf8"));
  if (data.schema !== "continuity/two-masters-baseline@1") throw new Error(`${file}: schema is ${data.schema || "missing"}, expected continuity/two-masters-baseline@1. Fix: correct the header.`);
  if (!/^[0-9a-f]{7,40}$/.test(String(data.cutoff || ""))) throw new Error(`${file}: cutoff is ${data.cutoff || "missing"}, not a commit. Fix: name the last commit that predates the gate.`);
  return data.cutoff;
}

/**
 * The lines for published commits whose messages can no longer be changed, by full commit id. A stated commit is still
 * judged by problemsWith, so an empty or thin statement fails just as a thin commit body does.
 */
export function statements({ root = ROOT, file = STATEMENTS_REL } = {}) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) return {};
  const data = JSON.parse(fs.readFileSync(full, "utf8"));
  if (data.schema !== "continuity/two-masters-statements@1") throw new Error(`${file}: schema is ${data.schema || "missing"}, expected continuity/two-masters-statements@1. Fix: correct the header.`);
  for (const sha of Object.keys(data.statements || {})) {
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`${file}: ${sha} is not a full commit id. Fix: use all 40 characters.`);
  }
  return data.statements || {};
}

/** A unit with its stated lines in place of a message that carries neither. A message with a line of its own is left as it is. */
export function withStatement(unit, stated) {
  const said = Object.hasOwn(stated, unit.sha) ? stated[unit.sha] : null;
  if (!said || unit.body.includes(M1) || unit.body.includes(M2)) return unit;
  return { ...unit, body: `${unit.body}\n\n${M1} ${said.master_1 || ""}\n${M2} ${said.master_2 || ""}` };
}

export const MERGED = "origin/main";

/**
 * Every place the shared main line can be named. A laptop has the tracking ref; a pipeline checkout
 * often has neither that nor a local main, and carries the base commit in an environment variable
 * instead. Reading one name only makes the gate pass on a laptop and fail in CI, which is no gate.
 */
export function mainRefs({ root = ROOT, env = process.env } = {}) {
  // Only names that mean "the shared line": a tracking ref, or the commit the pipeline says it is.
  // A local branch called main is not included on purpose — inside a fixture or a story copy it can be
  // the branch being read, and then everything would look merged.
  const names = [MERGED, "refs/remotes/origin/main"];
  const target = env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME;
  if (target) names.push(`refs/remotes/origin/${target}`);
  const base = env.CI_MERGE_REQUEST_DIFF_BASE_SHA;
  if (base) names.push(base);
  const found = [];
  for (const name of names) {
    try {
      const sha = git(root, "rev-parse", "--verify", "--quiet", `${name}^{commit}`);
      if (sha && !found.includes(sha)) found.push(sha);
    } catch {
      // this name is not in this checkout, so try the next one
    }
  }
  return found;
}

/** Is this commit already on the shared main line, or at or before the cutoff? Those predate the gate. */
export function grandfathered({ root = ROOT, sha, cutoff, env = process.env }) {
  const onto = (ref) => git(root, "merge-base", "--is-ancestor", sha, ref);
  // A commit already on main predates every branch that reads it, so it is never a unit to judge.
  for (const ref of mainRefs({ root, env })) {
    try {
      onto(ref);
      return true;
    } catch {
      // not an ancestor of that name, so try the next one
    }
  }
  if (!cutoff) return false;
  try {
    onto(cutoff);
    return true;
  } catch {
    return false;
  }
}

/** The problems left after the commits that predate the gate are set aside. */
export function problemsFor({ root = ROOT, range, file = BASELINE_REL } = {}) {
  const cutoff = baseline({ root, file });
  const rows = units({ root, range }).filter((unit) => !grandfathered({ root, sha: unit.sha, cutoff }));
  const stated = statements({ root });
  const problems = rows.flatMap((unit) => problemsWith(withStatement(unit, stated)));
  return { problems, checked: rows.length };
}

/** The default range: what this branch adds on top of the shared main line. Empty is a real answer, not a fallback. */
export function defaultRange(root = ROOT) {
  const [base] = mainRefs({ root });
  if (base) return `${base}..HEAD`;
  return "HEAD";
}

/** Command line. Exit 0 is pass or a warning, 1 is a block, 2 is bad usage. */
function main(argv) {
  const known = ["--range", "--blocking", "--root", "--help"];
  const unknown = argv.filter((a, i) => a.startsWith("--") && !known.includes(a) && argv[i - 1] !== "--range" && argv[i - 1] !== "--root");
  if (unknown.length) {
    console.error(`check-two-masters: unknown argument ${unknown.join(" ")}. Fix: use --range <rev>, --blocking or --root <dir>.`);
    return 2;
  }
  const value = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const root = value("--root") ? path.resolve(value("--root")) : ROOT;
  const range = value("--range") || defaultRange(root);
  let result;
  try {
    result = problemsFor({ root, range });
  } catch (error) {
    console.error(`check-two-masters: ${error.message}`);
    return 1;
  }
  const { problems, checked } = result;
  if (!checked) {
    console.log(`check-two-masters: no commit in ${range}, so there is no unit to read.`);
    return 0;
  }
  if (!problems.length) {
    console.log(`check-two-masters: pass. ${checked} unit(s) in ${range} name both masters.`);
    return 0;
  }
  const blocking = argv.includes("--blocking");
  const head = blocking ? "fail" : "warn";
  for (const problem of problems) console.error(`check-two-masters: ${problem}. Fix: add "${M1} ..." and "${M2} ..." to the commit body, or "${M2} ${NONE}".`);
  console.error(`check-two-masters: ${head} (${problems.length} problem(s) over ${checked} unit(s) in ${range}). Rules: docs/4-explanation/concepts/TWO-MASTERS.md`);
  return blocking ? 1 : 0;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) process.exit(main(process.argv.slice(2)));

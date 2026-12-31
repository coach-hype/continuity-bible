#!/usr/bin/env node
/**
 * What this is: the one-home check. It fails when code retypes a fact that already has a home, or holds a value that belongs in a data file.
 * Why it exists: a fact typed in two places will one day disagree with itself, and a rule that is only a sentence gets skipped.
 * How to use it: run node scripts/check-one-home.mjs. It reads scripts/one-home.config.json. Add --sync to rewrite the listed copies.
 *   After you fix an old hit in the engine, add --update-baseline.
 * Next step: read the first line it prints. It names the file, the line, the home of the fact and the one fix.
 *
 * What it reads: every string, template and number in the code, with comments and regular expressions left out. It uses no model and
 * no network, so the same files always give the same answer.
 *   1. facts: a string that equals a value held by its home. With "inside", a string that holds the value anywhere.
 *   2. never_in_code: addresses, versions, colours and home folders. They belong in data, whoever owns them.
 *   3. numbers above max_plain_number, unless they are a unit (seconds in an hour).
 *   4. copies: an outside format sometimes forces a second copy. Each one is listed, must equal its home, and --sync writes it.
 * Old copies in the engine sit in a baseline that only shrinks (scripts/check-baselines.mjs guards it). New files get none.
 * What it cannot see: a value nobody has listed that looks like plain words. When you make a home, add it to facts.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { shrinkOnly } from "./shrink-only.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONFIG = path.join("scripts", "one-home.config.json");
const REGEX_AFTER = /(?:^|[(,=:[!&|?{};+\-*%~^<>]|\breturn|\btypeof|\bcase|=>)\s*$/;

/** Split JavaScript into its strings and numbers, each with its line. Comments and regular expressions are left out. */
export function literals(code) {
  const out = [], depth = [];
  let i = 0, line = 1, seen = "";
  const quoted = (end) => {
    const start = line; let text = "";
    while (i < code.length && code[i] !== end) {
      if (code[i] === "\\") { text += code[i + 1] ?? ""; i += 2; continue; }
      if (end === "`" && code[i] === "$" && code[i + 1] === "{") { i += 2; depth.push(0); out.push({ kind: "string", text, line: start }); seen = "{"; return; }
      if (code[i] === "\n") line += 1;
      text += code[i]; i += 1;
    }
    i += 1; out.push({ kind: "string", text, line: start }); seen = '"';
  };
  while (i < code.length) {
    const c = code[i], two = code.slice(i, i + 2);
    if (two === "//" || (i === 0 && two === "#!")) { while (i < code.length && code[i] !== "\n") i += 1; continue; }
    if (two === "/*") { const end = code.indexOf("*/", i + 2), stop = end < 0 ? code.length : end + 2; line += code.slice(i, stop).split("\n").length - 1; i = stop; continue; }
    if (c === "\n") { line += 1; i += 1; continue; }
    if (/\s/.test(c)) { seen += " "; i += 1; continue; }
    if (c === '"' || c === "'" || c === "`") { i += 1; quoted(c); continue; }
    if (c === "/" && REGEX_AFTER.test(seen.slice(-12))) {
      let inClass = false; i += 1;
      while (i < code.length && code[i] !== "\n" && (inClass || code[i] !== "/")) { if (code[i] === "\\") i += 1; else if (code[i] === "[") inClass = true; else if (code[i] === "]") inClass = false; i += 1; }
      i += 1; while (/[a-z]/.test(code[i] ?? "")) i += 1;
      seen = '"'; continue;
    }
    if (c === "{" && depth.length) depth[depth.length - 1] += 1;
    if (c === "}" && depth.length) { if (depth.at(-1) === 0) { depth.pop(); i += 1; quoted("`"); continue; } depth[depth.length - 1] -= 1; }
    const number = /^\d[\d_]*(?:\.\d+)?(?:e\d+)?/i.exec(code.slice(i));
    if (number && !/[\w$.]$/.test(seen)) { out.push({ kind: "number", text: number[0], line }); i += number[0].length; seen = "0"; continue; }
    seen = (seen + c).slice(-12); i += 1;
  }
  return out;
}

/** Read a dotted path from a value. A "*" step maps over a list or object and flattens the answer. */
export function at(value, dotted) {
  if (!dotted) return value;
  const [key, ...rest] = dotted.split("."), tail = rest.join(".");
  if (key === "*") {
    if (!value || typeof value !== "object") return undefined;
    return (Array.isArray(value) ? value : Object.values(value)).flatMap((item) => {
      const got = at(item, tail);
      return got === undefined ? [] : [got];
    });
  }
  return at(value?.[key], tail);
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** The values each fact's home holds now. A home that is missing or empty is a problem, never a pass. */
export function readFacts(repo, facts) {
  const problems = [];
  const found = facts.map((fact) => {
    let value;
    try { value = at(readJson(path.join(repo, fact.file)), fact.at); } catch { value = undefined; }
    const values = [value].flat(Infinity).filter((v) => typeof v === "string" && v);
    if (!values.length) problems.push(`${CONFIG}: the home of "${fact.name}" is empty. Why: ${fact.file} has nothing at ${fact.at}. Fix: correct "file" or "at", or put the fact back.`);
    return { ...fact, values };
  });
  return { found, problems };
}

/** Every problem in one file, as { line, rule, text }. */
export function checkFile(rel, code, facts, cfg) {
  const out = [];
  const allowed = (text) => cfg.allow.some((a) => a.file === rel && a.text === text);
  // A page is read as one text: its words and settings are not JavaScript.
  const parts = rel.endsWith(".html") ? code.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, " ")).split("\n").map((text, i) => ({ kind: "string", text, line: i + 1 })) : literals(code);
  for (const { kind, text, line } of parts) {
    if (kind === "number") {
      const value = Number(text.replaceAll("_", ""));
      if (value > cfg.max_plain_number && !Object.hasOwn(cfg.units, value)) out.push({ line, rule: "plain number", text: `${text} is a setting typed in code. Why: ${cfg.number_why} Fix: name it in a config file and read it.` });
      continue;
    }
    if (allowed(text)) continue;
    for (const fact of facts) {
      if (fact.paths && !fact.paths.some((p) => rel.startsWith(p))) continue;
      if (fact.file === rel || cfg.copies.some((c) => c.files.includes(rel) && c.home === fact.file && c.at === fact.at)) continue;
      const hit = fact.values.find((v) => text === v || (fact.inside && text.includes(v)));
      if (hit) out.push({ line, rule: fact.name, text: `retypes the ${fact.name} "${hit}". Why: its home is ${fact.file} (${fact.at}). Fix: read it from there.` });
    }
    for (const never of cfg.never_in_code) {
      const hit = new RegExp(never.pattern).exec(text);
      if (hit) out.push({ line, rule: never.name, text: `holds a ${never.name}, "${hit[0]}". Why: it is data, and code hides it. Fix: ${never.fix}.` });
    }
  }
  return out;
}

/** Copies an outside format forces. Each must still equal its home. With sync, write the home's value into each one. */
export function copyProblems(repo, copies, sync = false) {
  const out = [], tight = (v) => v.replace(/\s+/g, "");
  for (const copy of copies) {
    const value = at(readJson(path.join(repo, copy.home)), copy.at), want = typeof value === "string" ? value : JSON.stringify(value);
    for (const rel of copy.files) {
      const file = path.join(repo, rel), pattern = new RegExp(copy.pattern, "gm");
      const text = fs.readFileSync(file, "utf8"), wrong = [...text.matchAll(pattern)].map((m) => m[1]).filter((v) => tight(v) !== tight(want));
      if (!pattern.test(text)) out.push(`${rel}: the ${copy.name} was not found. Why: ${CONFIG} lists a copy here. Fix: put it back, or take the file out of that row.`);
      else if (wrong.length && sync) fs.writeFileSync(file, text.replace(pattern, (whole, old) => whole.replace(old, () => want)));
      else for (const v of wrong) out.push(`${rel}: the ${copy.name} says ${v}. Why: its home ${copy.home} says ${want}. Fix: run node scripts/check-one-home.mjs --sync.`);
    }
  }
  return out;
}

/** The code files the config asks for, from git's list, so ignored files never count. */
export function codeFiles(repo, cfg) {
  let list;
  try {
    list = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n");
  } catch {
    const walk = (dir) => fs.readdirSync(path.join(repo, dir), { withFileTypes: true }).flatMap((entry) => {
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return Object.keys(cfg.skip).some((s) => `/${rel}/`.includes(s)) ? [] : walk(rel);
      return [rel];
    });
    list = walk("");
  }
  return [...new Set(list)].filter((f) => cfg.scan.some((d) => f.startsWith(d)) && cfg.extensions.includes(path.extname(f)) && !Object.keys(cfg.skip).some((s) => `/${f}`.includes(s)) && fs.existsSync(path.join(repo, f)));
}

export function run(repo, { mode = "check", sync = false } = {}) {
  const cfg = readJson(path.join(repo, CONFIG)), { found, problems } = readFacts(repo, cfg.facts), files = codeFiles(repo, cfg);
  const hits = new Map(files.map((rel) => [rel, checkFile(rel, fs.readFileSync(path.join(repo, rel), "utf8"), found, cfg)]));
  const kept = shrinkOnly(repo, { baseline: cfg.baseline, about: cfg.baseline_about, hits, command: "node scripts/check-one-home.mjs", mode });
  problems.push(...kept.problems, ...copyProblems(repo, cfg.copies, sync));
  return { problems, files: files.length, facts: found.length, old: kept.old };
}

/** The mode and folder a check was asked for on its command line. */
export function askedFor(args) {
  const given = args.indexOf("--repo");
  return { repo: given >= 0 ? path.resolve(args[given + 1]) : path.resolve(HERE, ".."), mode: args.includes("--write-baseline") ? "write" : args.includes("--update-baseline") ? "update" : "check", sync: args.includes("--sync") };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { repo, ...how } = askedFor(process.argv.slice(2)), { problems, files, facts, old } = run(repo, how);
  for (const p of problems) console.error(p);
  if (problems.length) console.error(`one home: fail (${problems.length}). Why: each line above is a value typed in the wrong place. Fix: do what the first line says. Rules: docs/4-explanation/concepts/ONE-HOME-FOR-EACH-FACT.md`);
  else console.log(`one home: pass (${files} files read against ${facts} homes; ${old} old hits left, and that count only falls)`);
  process.exitCode = problems.length ? 1 : 0;
}

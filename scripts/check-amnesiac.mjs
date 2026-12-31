#!/usr/bin/env node
/**
 * What this is: the Amnesiac Protocol check. It fails when a file or an error leaves a reader with no memory stuck.
 * Why it exists: people and agents both forget, so each file and each error must carry what the reader needs.
 * How to use it: run node scripts/check-amnesiac.mjs. It reads scripts/amnesiac.config.json and uses no model and no network.
 * Next step: read the first line it prints. It names the file, what is missing and the one fix.
 *
 *   1. Every file has the four header lines: what, why, how, next. scripts/check-self-explaining.mjs holds that rule, and this runs it.
 *   2. A file named in those lines exists. A pointer to a missing file is worse than none.
 *   3. An error written in code says its fix, with "Fix:" or "Next step:".
 * What it cannot see: an error whose words come only from a variable, and whether a fix is good advice.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { askedFor, codeFiles, literals } from "./check-one-home.mjs";
import { loadConfig, partsInScope, readHeader, runCheck } from "./check-self-explaining.mjs";
import { shrinkOnly } from "./shrink-only.mjs";

const CONFIG = path.join("scripts", "amnesiac.config.json");

/** The text of a call from its first bracket to the matching one. Brackets inside strings are skipped. */
function callText(code, from) {
  let depth = 0, quote = null;
  for (let i = from; i < code.length; i += 1) {
    const c = code[i];
    if (c === "\\") { i += 1; continue; }
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(") depth += 1;
    else if (c === ")" && (depth -= 1) === 0) return code.slice(from, i + 1);
  }
  return code.slice(from);
}

/** Errors written in code that never say the fix. */
export function errorsWithoutFix(code, cfg) {
  const out = [], call = new RegExp(`^(?!\\s*(?:\\*|//)).*?(?:${cfg.error_calls.join("|")})\\(`, "gm");
  for (const m of code.matchAll(call)) {
    const text = callText(code, m.index + m[0].length - 1);
    const said = literals(text).filter((x) => x.kind === "string").map((x) => x.text).join(" ");
    if ((said.match(/[A-Za-z]{2,}/g) || []).length < cfg.min_words || cfg.fix_words.some((w) => said.includes(w))) continue;
    out.push({ line: code.slice(0, m.index).split("\n").length, text: `an error never says the fix: "${said.trim().slice(0, 60)}". Why: a reader with no memory is left stuck. Fix: end the message with "Fix: <one action>".` });
  }
  return out;
}

/** Files named in a header that are not there. A path is read from the repo, from the file's folder, or from any folder above it. */
export function deadPointers(repo, rel, sections, cfg) {
  const homes = ["", ...rel.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"))];
  const named = Object.values(sections).join(" ").replace(/https?:\/\/\S+/g, " ").match(new RegExp(cfg.pointer, "g")) || [];
  return [...new Set(named)].filter((p) => !(p in cfg.pointer_ok) && !homes.some((h) => fs.existsSync(path.join(repo, h, p))));
}

export function run(repo, { mode = "check" } = {}) {
  const cfg = JSON.parse(fs.readFileSync(path.join(repo, CONFIG), "utf8")), headers = loadConfig(repo);
  const problems = runCheck(repo, headers).errors, parts = partsInScope(repo, headers);
  const pointerHits = new Map(parts.map((part) => [part.file, deadPointers(repo, part.file, readHeader(repo, part, headers).sections, cfg).map((p) => ({ line: 1, text: `its header names ${p}. Why: that file is not there. Fix: correct the path, or take it out.` }))]));
  const hits = new Map(codeFiles(repo, cfg).map((rel) => [rel, errorsWithoutFix(fs.readFileSync(path.join(repo, rel), "utf8"), cfg)]));
  const kept = shrinkOnly(repo, { baseline: cfg.baseline, about: cfg.baseline_about, hits, command: "node scripts/check-amnesiac.mjs", mode });
  const keptPointers = shrinkOnly(repo, { baseline: cfg.pointer_baseline, about: cfg.pointer_baseline_about, hits: pointerHits, command: "node scripts/check-amnesiac.mjs", mode });
  problems.push(...kept.problems, ...keptPointers.problems);
  return { problems, parts: parts.length, files: hits.size, old: kept.old + keptPointers.old };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { repo, mode } = askedFor(process.argv.slice(2)), { problems, parts, files, old } = run(repo, { mode });
  for (const p of problems) console.error(p);
  if (problems.length) console.error(`amnesiac: fail (${problems.length}). Why: each line above leaves a reader stuck. Fix: do what the first line says. Rules: docs/4-explanation/concepts/SELF-EXPLAINING-PART.md`);
  else console.log(`amnesiac: pass (${parts} files explain themselves or sit in the old list; errors read in ${files} files; ${old} old errors left with no fix, and that count only falls)`);
  process.exitCode = problems.length ? 1 : 0;
}

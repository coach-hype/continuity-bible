#!/usr/bin/env node
/**
 * check-pin-closure.mjs: proves a sync manifest carries every file its engine files import.
 *
 * What this is: a check on examples/continuity-sync.template.json.
 * Why it exists: a pin can copy a file and miss the file it imports. That fails later, in the story repo.
 * How to use it: node scripts/check-pin-closure.mjs [--manifest file] [--root .]
 * Next step: add the missing file to the list. Run --pull in the story repo. Check again.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT = path.join("examples", "continuity-sync.template.json");

function parseArgs(argv) {
  const out = { root: process.cwd(), manifest: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") out.root = path.resolve(argv[++i] || ".");
    else if (argv[i] === "--manifest") out.manifest = path.resolve(argv[++i] || "");
    else throw new Error(`unknown argument ${argv[i]}. Fix: use --root <dir> or --manifest <file>.`);
  }
  return out;
}

const toPosix = (value) => value.split(path.sep).join("/");

/**
 * Relative imports of one .mjs file, resolved to repo-relative paths: `import x from "./a"`, `export * from "./a"`,
 * a bare `import "./a"` and a literal `import("./a")`. A file any of these loads must travel with the pin.
 */
const IMPORT_PATTERNS = [/(?:import|export)[^;]*?from\s*["'](\.[^"']+)["']/g, /\bimport\s*["'](\.[^"']+)["']/g, /\bimport\s*\(\s*["'](\.[^"']+)["']\s*\)/g];

/** Every literal relative specifier in one .mjs file, as written ("./a.mjs", "../core/b.mjs"). */
export function importSpecifiers(root, rel) {
  const text = fs.readFileSync(path.join(root, rel), "utf8");
  return [...new Set(IMPORT_PATTERNS.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1])))].sort();
}

export function localImports(root, rel) {
  const found = new Set();
  for (const spec of importSpecifiers(root, rel)) {
    const resolved = toPosix(path.normalize(path.join(path.dirname(rel), spec)));
    if (fs.existsSync(path.join(root, resolved))) found.add(resolved);
  }
  return [...found].sort();
}

/**
 * Where each import lands after a pull. A pulled file keeps its specifiers but moves to its target, so an import that
 * resolves here can point at nothing there. Each imported file's target must be reached by some literal specifier in
 * the importing file, read from that file's target folder. A file may carry two literal specifiers, one for each layout.
 */
export function targetProblems(root, manifest) {
  const problems = [];
  const bySource = new Map((manifest.files || []).filter((f) => f && f.source && f.target).map((f) => [f.source, f]));
  for (const file of bySource.values()) {
    if (!file.source.endsWith(".mjs") || !fs.existsSync(path.join(root, file.source))) continue;
    const reached = new Set(importSpecifiers(root, file.source).map((spec) => path.posix.normalize(path.posix.join(path.posix.dirname(file.target), spec))));
    for (const imported of localImports(root, file.source)) {
      const row = bySource.get(imported);
      if (row && !reached.has(row.target)) problems.push(`${file.source} imports ${imported}, but after a pull ${file.target} cannot reach ${row.target}. Fix: give the import a specifier that resolves from ${path.posix.dirname(file.target)}, or move the target.`);
    }
  }
  return problems;
}

/** Every problem a manifest has: a duplicate source, a duplicate target, an import it does not carry, or an import that breaks after a pull. */
export function closureProblems(root, manifest) {
  const problems = [];
  const sources = new Map();
  const targets = new Map();
  for (const file of manifest.files || []) {
    if (!file || !file.source || !file.target) {
      problems.push(`a manifest row is missing source or target: ${JSON.stringify(file)}. Fix: name both.`);
      continue;
    }
    if (sources.has(file.source)) problems.push(`${file.source} is pinned twice. Fix: one source, one row.`);
    sources.set(file.source, file);
    if (targets.has(file.target)) problems.push(`${file.target} is the target of two sources. Fix: one target, one source.`);
    targets.set(file.target, file);
    if (!fs.existsSync(path.join(root, file.source))) problems.push(`${file.source} is pinned but is not in this repo. Fix: correct the source path, or add the file.`);
  }
  for (const file of manifest.files || []) {
    if (!file.source || !file.source.endsWith(".mjs")) continue;
    if (!fs.existsSync(path.join(root, file.source))) continue;
    for (const imported of localImports(root, file.source)) {
      if (!sources.has(imported)) problems.push(`${file.source} imports ${imported}, which the manifest does not pin. Fix: add a row for ${imported}, then --pull.`);
    }
  }
  problems.push(...targetProblems(root, manifest));
  return problems;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const manifestPath = options.manifest || path.join(options.root, DEFAULT);
  if (!fs.existsSync(manifestPath)) {
    console.error(`check-pin-closure: ${manifestPath} is missing. Fix: restore the template.`);
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!manifest.bible || !manifest.bible.commit) {
    console.error(`check-pin-closure: ${DEFAULT} is a template, not a pulled manifest (no bible.commit). It is checked for closure only.`);
  }
  const problems = closureProblems(options.root, manifest);
  if (problems.length) {
    for (const problem of problems) console.error(`check-pin-closure: ${problem}`);
    process.exit(1);
  }
  console.log(`check-pin-closure: pass (${(manifest.files || []).length} rows, every local import is pinned once and resolves after a pull)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`check-pin-closure: ${error.message}`);
    process.exit(error.exitCode || 1);
  }
}

#!/usr/bin/env node
// What this is: the script that runs the name build for one story.
// Why it exists: built pages must show the names held in the registry.
// How to use it: node scripts/build.mjs.
// Next step: read the built output, then run npm run verify.
// build.mjs: prints a source file as written (tokens), then resolved (names). Default: examples/sample-scene.md
// By Coach Hype (https://coachhype.com). Runs the name build of a published story

import fs from "node:fs";
import path from "node:path";
import { loadNames } from "./names.mjs";

const root = process.cwd();
const names = loadNames(root);

const inputFile = process.argv[2] || "examples/sample-scene.md";
if (!fs.existsSync(inputFile)) {
  console.error(`File not found: ${inputFile}`);
  process.exit(1);
}

const raw = fs.readFileSync(inputFile, "utf8");
const resolved = names.resolveTokens(raw);

console.log("=== [Raw Source (Tokens)] ===");
console.log(raw);
console.log("\n=== [Resolved Output (Compile-Time)] ===");
console.log(resolved);

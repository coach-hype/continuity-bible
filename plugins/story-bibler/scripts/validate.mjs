#!/usr/bin/env node
/**
 * What this is: local self-check for the plugin repo before Open Design validation.
 * Why it exists: catches a missing file, wrong manifest field, or missing eval before CI.
 * How to use it: node scripts/validate.mjs
 * Next step: run npm test, then od plugin validate ~/story-bibler/plugins/story-bibler.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TOOL_NAMES, NOT_IN_BIBLE } from "./tools.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const manifest = readJson("open-design.json");
check(manifest.specVersion === "1.0.0", "open-design.json specVersion must be 1.0.0");
check(manifest.name === "story-bibler", "open-design.json name must be story-bibler");
check(manifest.version === "0.1.0", "open-design.json version must be 0.1.0");
check(manifest.od?.kind === "scenario", "od.kind must be scenario");
check(manifest.od?.taskKind === "tune-collab", "od.taskKind must be tune-collab");
check(manifest.od?.mode === "refine", "od.mode must be refine");
check(manifest.od?.featured === undefined, "od.featured must not be set");
check(JSON.stringify(manifest.od?.capabilities) === JSON.stringify(["prompt:inject", "mcp", "fs:write", "subprocess", "network"]), "capabilities must be prompt:inject, mcp, fs:write, subprocess, network");
check(manifest.od?.context?.mcp?.length === 1 && manifest.od.context.mcp[0].name === "story-bibler", "od.context.mcp must declare story-bibler");
check(manifest.od?.useCase?.exampleOutputs?.some((o) => o.path === "./examples/example.html"), "exampleOutputs must include ./examples/example.html");

const pkg = readJson("package.json");
check(pkg.name === "story-bibler-mcp" && pkg.version === "0.1.0", "package.json must be story-bibler-mcp@0.1.0");
check(pkg.dependencies?.["@modelcontextprotocol/sdk"], "package.json must depend on @modelcontextprotocol/sdk");

const evals = readJson("evals/evals.json");
check(evals.skill_name === "story-bibler", "evals skill_name must be story-bibler");
check(Array.isArray(evals.evals) && evals.evals.length === 3, "evals must hold exactly 3 cases");
const ids = (evals.evals || []).map((e) => e.id).join(",");
check(ids === "drift-fixed,bible-has-no-answer,locked-scene-protected", "eval ids must be drift-fixed,bible-has-no-answer,locked-scene-protected");

for (const file of [
  "SKILL.md", "open-design.json", "README.md", "CHANGELOG.md", "LICENSE", "SECURITY.md", "icon.svg",
  "references/mcp-contract.md", "references/mcp-tools.md", "references/RUNBOOK.md",
  "scripts/mcp-server.mjs", "scripts/story-bibler.mjs", "scripts/tools.mjs", "examples/example.html", "preview/index.html", "preview/poster.png", "preview/demo.mp4"
]) check(exists(file), `missing required file: ${file}`);

const skill = fs.readFileSync(path.join(ROOT, "SKILL.md"), "utf8");
check(/^---[\s\S]*description:\s*"Use this plugin when/.test(skill), "SKILL.md description must start with Use this plugin when");
const toolsDoc = fs.readFileSync(path.join(ROOT, "references/mcp-tools.md"), "utf8");
for (const name of TOOL_NAMES) check(toolsDoc.includes("`" + name + "`"), `references/mcp-tools.md must name ${name}`);
check(TOOL_NAMES.length === 7, "must expose exactly 7 tools");
check(NOT_IN_BIBLE === "not in Bible yet", "missing-data phrase must be 'not in Bible yet'");

if (failures.length) {
  console.error("story-bibler validate: FAIL");
  for (const line of failures) console.error(" - " + line);
  process.exit(1);
}
console.log(`story-bibler validate: PASS (${TOOL_NAMES.length} tools, ${evals.evals.length} evals)`);

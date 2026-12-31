#!/usr/bin/env node
/**
 * What this is: the plugin's own check before Open Design validation.
 * Why it exists: it catches a missing file, a wrong manifest field or an eval gap.
 * How to use it: run node scripts/validate.mjs in this folder.
 * Next step: run npm test, then run the Open Design plugin validate command.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG, TOOL_NAMES } from "./tools.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const manifest = readJson("open-design.json"), pkg = readJson("package.json");
const isVersion = (v) => /^\d+\.\d+\.\d+$/.test(v), pinned = `${pkg.name}@${pkg.version}`;
check(isVersion(manifest.specVersion), "open-design.json specVersion must be a version number");
check(manifest.name === CONFIG.plugin_name, `open-design.json name must be ${CONFIG.plugin_name}`);
check(manifest.version === pkg.version, `open-design.json version must be ${pkg.version}, as in package.json`);
check(manifest.od?.context?.mcp?.[0]?.args?.includes(pinned), `the tool server in open-design.json must run ${pinned}`);
check(manifest.od?.kind === "scenario", "od.kind must be scenario");
check(manifest.od?.taskKind === "tune-collab", "od.taskKind must be tune-collab");
check(manifest.od?.mode === "refine", "od.mode must be refine");
check(manifest.od?.featured === undefined, "od.featured must not be set");
check(JSON.stringify(manifest.od?.capabilities) === JSON.stringify(["prompt:inject", "mcp", "fs:write", "subprocess", "network"]), "capabilities must be prompt:inject, mcp, fs:write, subprocess, network");
check(manifest.od?.context?.mcp?.length === 1 && manifest.od.context.mcp[0].name === CONFIG.plugin_name, `od.context.mcp must declare ${CONFIG.plugin_name}`);
check(manifest.od?.useCase?.exampleOutputs?.some((o) => o.path === "./examples/example.html"), "exampleOutputs must include ./examples/example.html");

check(isVersion(pkg.version), "package.json version must be a version number");
check(pkg.dependencies?.["@modelcontextprotocol/sdk"], "package.json must depend on @modelcontextprotocol/sdk");

const evals = readJson("evals/evals.json");
check(evals.skill_name === CONFIG.plugin_name, `evals skill_name must be ${CONFIG.plugin_name}`);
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
check(TOOL_NAMES.length > 0, "tools.mjs must list at least one tool");

if (failures.length) {
  console.error(`plugin check: fail. Why: ${failures.length} rule(s) below are broken. Fix: correct each one, then run this again.`);
  for (const line of failures) console.error(" - " + line);
  process.exit(1);
}
console.log(`plugin check: PASS (${TOOL_NAMES.length} tools, ${evals.evals.length} evals)`);

#!/usr/bin/env node
/**
 * What this is: the story-bibler command. It runs the same tools as the MCP server.
 * Why it exists: some agents have no MCP tools. This needs only Node, with nothing to install.
 * How to use it: node scripts/story-bibler.mjs <tool> --option value. Add --help to see a tool's options.
 * Next step: start with resolve_scene_context, and finish with verify_continuity.
 *
 * Exit codes: 0 passed, 1 a check failed, 2 bad input, 3 not in Bible yet. Other codes come from the Bible's script.
 */
import { CONFIG, NOT_IN_BIBLE, TOOLS, callTool } from "./tools.mjs";

const EXIT = { usage: 2, missing: 3 };
const flagOf = (key) => `--${key.replaceAll("_", "-")}`;

class UsageError extends Error {}

function overview() {
  const width = Math.max(...TOOLS.map((tool) => tool.name.length));
  return [
    `Usage: ${CONFIG.plugin_name} <tool> [options]`,
    "",
    ...TOOLS.map((tool) => `  ${tool.name.padEnd(width)}  ${tool.title}`),
    "",
    `See one tool's options: ${CONFIG.plugin_name} <tool> --help`,
    `Exit codes: 0 passed, 1 a check failed, ${EXIT.usage} bad input, ${EXIT.missing} ${NOT_IN_BIBLE}.`,
    `${CONFIG.product} folder: ${CONFIG.engine_env[0]}, else a folder named ${CONFIG.engine_folders[0]} at home, or here.`
  ].join("\n");
}

function toolHelp(tool) {
  const rows = Object.entries(tool.params).map(([key, param]) => {
    const notes = [param.description];
    if (param.values) notes.push(`one of: ${param.values.join(", ")}`);
    if (param.like) notes.push(param.like);
    if (param.type === "strings") notes.push("repeat for more");
    if (param.required) notes.push("required");
    return `  ${flagOf(key).padEnd(15)}  ${notes.join("; ")}`;
  });
  return [`Usage: ${CONFIG.plugin_name} ${tool.name} [options]`, "", tool.description, "", ...rows].join("\n");
}

function readValue(flag, param, raw) {
  if (raw === undefined || raw === "" || raw.startsWith("--")) throw new UsageError(`${flag} needs a value. Fix: pass a value after the flag.`);
  if (param.type === "enum" && !param.values.includes(raw)) throw new UsageError(`${flag} must be one of: ${param.values.join(", ")}. Fix: pick one of those values.`);
  if (param.pattern && !param.pattern.test(raw)) throw new UsageError(`${flag} must look like ${param.like}. Fix: write the date in that form.`);
  if (param.type === "integer") {
    if (!/^\d+$/.test(raw)) throw new UsageError(`${flag} must be a whole number, 0 or more. Fix: pass a whole number.`);
    return Number(raw);
  }
  return raw;
}

function parse(tool, argv) {
  const input = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith("--")) throw new UsageError(`Unexpected "${argv[i]}". Every value needs an option name. Fix: put -- before the option name.`);
    const eq = argv[i].indexOf("=");
    const name = eq === -1 ? argv[i] : argv[i].slice(0, eq);
    const key = name.slice(2).replaceAll("-", "_");
    if (!Object.hasOwn(tool.params, key)) throw new UsageError(`Unknown option ${name}. Fix: run --help to see the options.`);
    const param = tool.params[key];
    const flag = flagOf(key);
    if (Object.hasOwn(input, key) && param.type !== "strings") throw new UsageError(`${flag} was given twice. Fix: pass it once.`);
    if (param.type === "boolean") {
      if (eq !== -1) throw new UsageError(`${flag} takes no value. Fix: write the flag alone.`);
      input[key] = true;
      continue;
    }
    const value = readValue(flag, param, eq === -1 ? argv[(i += 1)] : argv[i].slice(eq + 1));
    if (param.type === "strings") (input[key] ??= []).push(value);
    else input[key] = value;
  }
  for (const [key, param] of Object.entries(tool.params)) {
    if (param.required && !Object.hasOwn(input, key)) throw new UsageError(`${flagOf(key)} is required. Fix: add that flag and a value.`);
  }
  return input;
}

function main([command, ...rest]) {
  if (!command || command === "help" || command === "--help" || command === "-h") {
    console.log(overview());
    return 0;
  }
  const tool = TOOLS.find((item) => item.name === command.replaceAll("-", "_"));
  if (!tool) throw new UsageError(`Unknown tool "${command}". Fix: run --help to see the tools.`);
  if (rest.includes("--help") || rest.includes("-h")) {
    console.log(toolHelp(tool));
    return 0;
  }
  const result = callTool(tool.name, parse(tool, rest));
  if (result.stdout) process.stdout.write(`${result.stdout}\n`);
  if (result.stderr) process.stderr.write(`${result.stderr}\n`);
  if (result.missing) {
    process.stderr.write(`${result.text}\n`);
    return EXIT.missing;
  }
  if (!result.stdout && !result.stderr) (result.ok ? process.stdout : process.stderr).write(`${result.text}\n`);
  return result.exitCode ?? 1;
}

// Set exitCode instead of calling exit(), so long output is never cut off in a pipe.
try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof UsageError)) throw error;
  process.stderr.write(`${error.message}\nFix: run with --help to see the options.\n`);
  process.exitCode = EXIT.usage;
}

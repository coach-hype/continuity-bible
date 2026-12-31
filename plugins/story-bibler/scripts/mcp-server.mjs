#!/usr/bin/env node
/**
 * What this is: the story-bibler-mcp stdio server. It offers the tools in tools.mjs over MCP.
 * Why it exists: agents in any repo need the Bible's story truth and checks without copying rules by hand.
 * How to use it: set STORY_BIBLER_ROOT to the engine folder, then run this file with node. Settings are in plugin.config.json.
 * Next step: connect it to Open Design or a coding agent; see references/mcp-tools.md. No MCP? Use story-bibler.mjs.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { TOOLS, callTool } from "./tools.mjs";

export { NOT_IN_BIBLE, TOOL_NAMES } from "./tools.mjs";

const PACKAGE = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));

function toSchema(param) {
  let schema;
  if (param.type === "enum") schema = z.enum(param.values);
  else if (param.type === "integer") schema = z.number().int().min(0);
  else if (param.type === "boolean") schema = z.boolean();
  else if (param.type === "strings") schema = z.array(z.string().min(1)).min(1);
  else if (param.pattern) schema = z.string().regex(param.pattern);
  else schema = param.required ? z.string().min(1) : z.string();
  schema = schema.describe(param.description);
  return param.required ? schema : schema.optional();
}

export function createServer({ env = process.env, cwd = process.cwd() } = {}) {
  const server = new McpServer({ name: PACKAGE.name, version: PACKAGE.version });
  for (const { name, title, description, params } of TOOLS) {
    server.registerTool(
      name,
      {
        title,
        description,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        inputSchema: Object.fromEntries(Object.entries(params).map(([key, param]) => [key, toSchema(param)]))
      },
      async (input) => {
        const { text, missing } = callTool(name, input, { env, cwd });
        return { content: [{ type: "text", text }], ...(missing ? { isError: true } : {}) };
      }
    );
  }
  return server;
}

export async function main() {
  await createServer().connect(new StdioServerTransport());
}

// npx starts this file through a link, so compare real paths.
const invokedDirectly = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  main().catch((error) => {
    process.stderr.write(`${PACKAGE.name} stopped. Why: ${error?.stack || error}. Fix: run npm ci in the plugin folder, then start it again.\n`);
    process.exit(1);
  });
}

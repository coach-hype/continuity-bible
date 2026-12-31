#!/usr/bin/env node
/**
 * folio-server.mjs: a small local server for the folio, built on node:http alone.
 *
 * What this is: GET /api/entry?path=<repo path>[&expect=sha256:<hex>] answers {sourcePath, sha256, generatedAt}.
 *   GET / builds the folio page fresh from the spine on every request. Nothing else is served.
 * Why it exists: a person browsing scenes needs to see where each fact came from, and that the hash is current.
 *   Every answer is read from disk at request time. A refusal is a refusal: there is no cache and no old answer.
 * How to use it: node scripts/folio-server.mjs [--root .] [--port 4173]. It listens on 127.0.0.1 only.
 * Next step: open http://127.0.0.1:4173/. Stop it with Ctrl-C. It writes nothing.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { entryFor, EntryError } from "./folio-entry.mjs";
import { render } from "./folio.mjs";

const FOLIO = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "folio.config.json"), "utf8"));
const HTTP = FOLIO.http_status;
const send = (res, status, type, body) => {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(body);
};
const json = (res, status, value) => send(res, status, "application/json; charset=utf-8", JSON.stringify(value));

/** The request handler, kept apart from listen() so a test can start it on any free port. */
export function handler(root) {
  return (req, res) => {
    let url;
    try {
      url = new URL(req.url, FOLIO.server.origin);
    } catch {
      return json(res, HTTP.bad_request, { error: "invalid-path", message: "the request line is not a URL" });
    }
    if (req.method !== "GET") return json(res, HTTP.method_not_allowed, { error: "method", message: "only GET is served" });
    if (url.pathname === "/api/entry") {
      const rel = url.searchParams.get("path");
      const expect = url.searchParams.has("expect") ? url.searchParams.get("expect") : null;
      try {
        return json(res, HTTP.ok, entryFor(root, rel, { expect }));
      } catch (error) {
        if (error instanceof EntryError) return json(res, error.status, { error: error.code, message: error.message });
        return json(res, HTTP.server_error, { error: "internal", message: "the entry could not be read" });
      }
    }
    if (url.pathname === "/") {
      try {
        return send(res, HTTP.ok, "text/html; charset=utf-8", render(root, { out: path.join(root, "folio", "index.html") }));
      } catch (error) {
        return send(res, HTTP.unavailable, "text/plain; charset=utf-8", `folio refused: ${error.message}\n`);
      }
    }
    return json(res, HTTP.not_found, { error: "not-found", message: `nothing is served at ${url.pathname}` });
  };
}

export function start({ root = process.cwd(), port = FOLIO.server.port, host = FOLIO.server.host } = {}) {
  const server = http.createServer(handler(root));
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const options = { root: process.cwd(), port: FOLIO.server.port };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") options.root = path.resolve(argv[++i] || ".");
    else if (argv[i] === "--port") options.port = Number(argv[++i]);
    else {
      console.error(`folio-server: unknown argument ${argv[i]}. Fix: use --root <dir> or --port <n>.`);
      process.exit(1);
    }
  }
  const server = await start(options);
  const { port } = server.address();
  console.log(`folio-server: ${FOLIO.server.origin}:${port}/ (reads ${options.root}; no cache)`);
}

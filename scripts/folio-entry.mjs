#!/usr/bin/env node
/**
 * folio-entry.mjs: one source file's provenance, read fresh, and the check that a receipt still matches it.
 *
 * What this is: entryFor() gives {sourcePath, sha256, generatedAt} for one spine source. checkReceipt() says if a
 *   receipt still holds. The folio page and the folio server both use these two, so they agree.
 * Why it exists: a folio that shows an old hash, or a file outside the repo, reads as proof when it is not.
 *   So every read fails closed: a missing file, a bad path, a climb out of the repo, a link that leads out of the repo,
 *   a hash that does not match, or a file that changed while it was read. There is no cached answer to fall back on.
 * How to use it: node scripts/folio-entry.mjs <repo-relative path> [--expect sha256:<hex>] [--root .]
 * Next step: if the folio needs a new kind of source, add its folder to SOURCE_ROOTS and a case to test/folio.test.mjs.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The folders a folio may read. Each holds spine records or the evidence for them. */
export const SOURCE_ROOTS = ["canon", "registry", "examples", "proposals", "logs", "receipts", "schemas"];
const FOLIO = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "folio.config.json"), "utf8"));
const HTTP = FOLIO.http_status;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** A refusal the server turns into a status code. `code` names the reason in a word a test can check. */
export class EntryError extends Error {
  constructor(code, status, message) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const digestOf = (bytes) => "sha256:" + crypto.createHash("sha256").update(bytes).digest("hex");

/** The repo-relative path, checked as text before the disk is touched. Throws on anything that is not a plain path. */
export function cleanPath(rel) {
  if (typeof rel !== "string" || rel.length === 0 || rel.length > FOLIO.max_path_length) throw new EntryError("invalid-path", HTTP.bad_request, "the path is empty or too long. Fix: give a repo-relative file path.");
  if (rel.includes("\0") || rel.includes("\\") || /%[0-9a-f]{2}/i.test(rel)) throw new EntryError("invalid-path", HTTP.bad_request, `the path ${JSON.stringify(rel)} holds a NUL, a backslash or an escape. Fix: give a plain repo-relative path with / between folders.`);
  if (path.posix.isAbsolute(rel) || /^[a-z]:/i.test(rel)) throw new EntryError("invalid-path", HTTP.bad_request, `the path ${rel} is absolute. Fix: give it relative to the repo root.`);
  if (rel.split("/").some((part) => part === "..")) throw new EntryError("traversal", HTTP.bad_request, `the path ${rel} climbs out with "..". Fix: name the file from the repo root.`);
  const normal = path.posix.normalize(rel);
  if (normal !== rel || rel.split("/").some((part) => part === "" || part === ".")) throw new EntryError("invalid-path", HTTP.bad_request, `the path ${rel} is not in plain form (it reads as ${normal}). Fix: give ${normal}.`);
  if (!SOURCE_ROOTS.includes(rel.split("/")[0])) throw new EntryError("invalid-path", HTTP.bad_request, `the path ${rel} is outside the folders a folio reads (${SOURCE_ROOTS.join(", ")}). Fix: name a spine source.`);
  return rel;
}

/**
 * {sourcePath, sha256, generatedAt} for one file, read now. `expect` is a digest the caller already holds: a mismatch
 * refuses rather than answering with the new hash. `afterRead` is a test seam that runs between the two reads.
 */
export function entryFor(root, rel, { expect = null, afterRead = null, now = () => new Date() } = {}) {
  const sourcePath = cleanPath(rel);
  const realRoot = fs.realpathSync(root);
  const file = path.join(realRoot, ...sourcePath.split("/"));
  let real;
  try {
    real = fs.realpathSync(file);
  } catch {
    throw new EntryError("missing-source", HTTP.not_found, `${sourcePath} is not in the repo. Fix: commit it, or name a file that exists.`);
  }
  if (real !== realRoot && !real.startsWith(realRoot + path.sep)) throw new EntryError("symlink-escape", HTTP.forbidden, `${sourcePath} is a link that leads out of the repo. Fix: replace the link with the file itself.`);
  const before = fs.statSync(real);
  if (!before.isFile()) throw new EntryError("missing-source", HTTP.not_found, `${sourcePath} is not a file. Fix: name a file.`);
  const first = digestOf(fs.readFileSync(real));
  if (afterRead) afterRead(real);
  const after = fs.statSync(real);
  const second = digestOf(fs.readFileSync(real));
  if (first !== second || before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
    throw new EntryError("changed-source", HTTP.conflict, `${sourcePath} changed while it was read. Fix: read it again once it stops changing.`);
  }
  if (expect !== null && expect !== first) throw new EntryError("digest-mismatch", HTTP.conflict, `${sourcePath} hashes to ${first}, not the ${expect} the caller holds. Fix: the source moved on; rebuild what used the old hash.`);
  return { sourcePath, sha256: first, generatedAt: now().toISOString() };
}

/**
 * Whether a receipt still holds for the repo as it is now. Returns { ok, reason, kind } with kind one of valid,
 * malformed, incomplete, altered, refused. Nothing in a receipt is trusted until the file is hashed again.
 */
export function checkReceipt(root, receipt) {
  if (receipt === null || typeof receipt !== "object" || Array.isArray(receipt)) return { ok: false, kind: "malformed", reason: "the receipt is not an object with sourcePath, sha256 and generatedAt" };
  const missing = ["sourcePath", "sha256", "generatedAt"].filter((key) => receipt[key] === undefined || receipt[key] === null || receipt[key] === "");
  if (missing.length) return { ok: false, kind: "incomplete", reason: `the receipt has no ${missing.join(", ")}` };
  if (typeof receipt.sourcePath !== "string" || typeof receipt.sha256 !== "string" || typeof receipt.generatedAt !== "string") return { ok: false, kind: "malformed", reason: "a receipt field is not text" };
  if (!DIGEST.test(receipt.sha256)) return { ok: false, kind: "malformed", reason: `the digest ${JSON.stringify(receipt.sha256)} is not sha256: and 64 hex digits` };
  if (!ISO_TIME.test(receipt.generatedAt) || Number.isNaN(Date.parse(receipt.generatedAt))) return { ok: false, kind: "malformed", reason: `the time ${JSON.stringify(receipt.generatedAt)} is not a UTC ISO time` };
  try {
    entryFor(root, receipt.sourcePath, { expect: receipt.sha256 });
  } catch (error) {
    if (error instanceof EntryError) return { ok: false, kind: error.code === "digest-mismatch" ? "altered" : "refused", reason: error.message };
    throw error;
  }
  return { ok: true, kind: "valid", reason: `${receipt.sourcePath} still hashes to the digest this receipt names` };
}

function main(argv) {
  const args = { root: process.cwd(), rel: null, expect: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") args.root = path.resolve(argv[++i] || ".");
    else if (argv[i] === "--expect") args.expect = argv[++i] || "";
    else if (!args.rel) args.rel = argv[i];
    else throw new Error(`unknown argument ${argv[i]}. Fix: give one path, and optionally --expect or --root.`);
  }
  console.log(JSON.stringify(entryFor(args.root, args.rel, { expect: args.expect })));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`folio-entry: ${error.message}`);
    process.exit(1);
  }
}

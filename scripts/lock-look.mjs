#!/usr/bin/env node
/**
 * What this is: the one tool that locks an approved picture with the recipe that made it.
 * Why it exists: an approved look must keep its exact prompt and references, or new pictures drift.
 * How to use it: run node scripts/lock-look.mjs --config <config.json> --scene <slug> --on <YYYY-MM-DD> --words "<words>".
 * Next step: run the approved locks check on the story.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The fingerprint of a locked recipe. Scene, picture, prompt and references count; approval words do not. */
export const digestOf = (l) =>
  createHash("sha256")
    .update(JSON.stringify([l.scene, l.picture, l.sha256, l.prompt ?? null, (l.references || []).map((r) => [r.path, r.sha256])]))
    .digest("hex");

const shaFile = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const shaText = (text) => createHash("sha256").update(text).digest("hex");
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const toPosix = (p) => p.split(path.sep).join("/");
const expandHome = (p) => (p && p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : p);
const escapeRegExp = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!key?.startsWith("--") || value === undefined) throw new Error(`bad argument ${key ?? ""}. Fix: pass --name value pairs`);
    out[key.slice(2)] = value;
  }
  return out;
}

/** Every image under one folder, as absolute paths. */
function walkImages(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkImages(full));
    else if (/\.(png|jpe?g|webp)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

/** Candidate paths for a reference, relative to the story asset root. */
function refCandidates(raw, assetRootAbs, refRoots) {
  const out = [];
  if (typeof raw !== "string" || !raw) return out;
  if (!path.isAbsolute(raw)) out.push(toPosix(raw));
  if (path.isAbsolute(raw)) {
    const rel = path.relative(assetRootAbs, raw);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) out.push(toPosix(rel));
  }
  for (const rootName of refRoots) {
    const match = raw.match(new RegExp(`(?:^|[\\\\/])(${escapeRegExp(rootName)})[\\\\/]`));
    if (match) {
      const at = raw.indexOf(match[1], match.index);
      out.push(toPosix(raw.slice(at)));
    }
  }
  return [...new Set(out)];
}

/**
 * Lock one or more scenes into the story book and write the digest on each scene record.
 * @returns {{ scene: string, picture: string, how: string }[]} one line per scene locked.
 */
export function lockLooks({ root, config, scenes, on, words, jobsDir }) {
  const assetRootAbs = path.resolve(root, config.asset_root || ".");
  const registryFile = path.resolve(root, config.registry);
  const bookFile = path.resolve(root, config.book);
  const pictureDir = config.picture_dir || ".";
  const reg = read(registryFile);
  const book = read(bookFile);
  const jobRoot = path.resolve(expandHome(jobsDir || config.jobs_dir || path.join(os.homedir(), ".agents/skills/chatgpt-image-studio/queue/jobs")));
  const jobs = fs.existsSync(jobRoot)
    ? fs.readdirSync(jobRoot).map((name) => { try { return read(path.join(jobRoot, name, "job.json")); } catch { return null; } }).filter((job) => job?.result?.sha256)
    : [];
  const byHash = new Map(jobs.map((job) => [job.result.sha256, job]));
  const picturesAbs = path.resolve(assetRootAbs, pictureDir);
  const pictureFiles = walkImages(picturesAbs);
  const findRefByHash = (want) => {
    for (const file of pictureFiles) if (shaFile(file) === want) return toPosix(path.relative(assetRootAbs, file));
    return null;
  };
  const done = [];
  for (const scene of scenes) {
    const record = reg.scenes?.[scene];
    if (!record) throw new Error(`lock-look: no scene "${scene}" in ${config.registry}`);
    if (!record.filename) throw new Error(`lock-look: scene "${scene}" has no filename. Fix: add its picture filename first`);
    const picture = path.posix.join(toPosix(pictureDir), record.filename);
    const pictureAbs = path.resolve(assetRootAbs, picture);
    if (!fs.existsSync(pictureAbs)) throw new Error(`lock-look: ${scene}: picture ${picture} is not in the story. Fix: draw it or correct its filename`);
    const hash = shaFile(pictureAbs);
    const job = byHash.get(hash);
    const row = { scene, picture, sha256: hash };
    if (job) {
      row.prompt = job.prompt;
      row.prompt_sha256 = shaText(job.prompt);
      row.references = (job.refs || []).map((ref) => {
        const seen = (job.preflight?.refs || []).find((q) => q.path === ref.path);
        const want = seen?.sha256 || (fs.existsSync(ref.path) ? shaFile(ref.path) : "");
        const candidates = refCandidates(ref.path, assetRootAbs, config.ref_roots || []);
        let local = candidates.find((rel) => fs.existsSync(path.resolve(assetRootAbs, rel)) && (!want || shaFile(path.resolve(assetRootAbs, rel)) === want));
        if (!local && want) local = findRefByHash(want);
        if (!local) throw new Error(`lock-look: ${scene}: reference ${ref.path} is not in this story. Fix: bring it in first`);
        return { role: ref.role, path: local, sha256: shaFile(path.resolve(assetRootAbs, local)) };
      });
      row.settings = {
        maker: config.maker_label || job.maker || "queued image job",
        aspect: job.output?.aspect || "9:16",
        made_on: String(job.updated_at || "").slice(0, 10),
        job: job.id,
      };
    } else {
      row.prompt = null;
      row.prompt_missing = config.prompt_missing_text || "Made outside the queue. The exact prompt was never saved, so the picture itself is the lock.";
      row.references = [];
    }
    row.approved = { on, words };
    book.locks = [...book.locks.filter((l) => l.scene !== scene), row].sort((a, b) => a.scene.localeCompare(b.scene));
    record.lock = digestOf(row);
    done.push({ scene, picture, how: job ? "exact prompt and references" : "picture only" });
  }
  fs.writeFileSync(bookFile, `${JSON.stringify(book, null, 2)}\n`);
  fs.writeFileSync(registryFile, `${JSON.stringify(reg, null, 2)}\n`);
  return done;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const scenes = String(args.scene || "").split(",").map((s) => s.trim()).filter(Boolean);
  const on = args.on || "";
  const words = args.words || "";
  if (!args.config || !scenes.length || !/^\d{4}-\d\d-\d\d$/.test(on) || !words) {
    console.error("lock-look: needs --config, --scene, --on and --words");
    return 2;
  }
  const root = path.resolve(args.root || ".");
  const configFile = path.isAbsolute(args.config) ? args.config : path.resolve(root, args.config);
  if (!fs.existsSync(configFile)) {
    console.error(`lock-look: config ${args.config} is not there. Fix: pass the path to your story config`);
    return 2;
  }
  try {
    const done = lockLooks({ root, config: read(configFile), scenes, on, words, jobsDir: args.jobs });
    for (const line of done) console.log(`locked ${line.scene}: ${line.picture} (${line.how})`);
    return 0;
  } catch (error) {
    console.error(error.message);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());

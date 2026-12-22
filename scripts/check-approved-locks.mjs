#!/usr/bin/env node
/**
 * What this is: the approved locks check for a story. It guards locked pictures, their recipes and the story roster.
 * Why it exists: approved pictures and whole scenes went missing with no error, so a check must know what stays.
 * How to use it: node scripts/check-approved-locks.mjs --config <config.json> [--root <dir>].
 * Next step: fix the item the line names. A lock moves only through lock-look.mjs with the owner's dated words.
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { digestOf } from "./lock-look.mjs";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const toPosix = (p) => p.split(path.sep).join("/");
const article = (word) => (/^[aeiou]/i.test(word) ? "an" : "a");
const getPath = (value, dotted) => String(dotted || "").split(".").filter(Boolean).reduce((node, key) => (node == null ? undefined : node[key]), value);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith("--")) throw new Error(`unexpected argument ${key}. Fix: use --config <file> and --root <dir>`);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) throw new Error(`${key} needs a value. Fix: give it one`);
    out[key.slice(2)] = next;
    i++;
  }
  return out;
}

function gitEnv() {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) if (!key.startsWith("GIT_")) env[key] = value;
  return env;
}

function resolveConfig(root, configArg) {
  if (path.isAbsolute(configArg)) return configArg;
  const underRoot = path.resolve(root, configArg);
  if (fs.existsSync(underRoot)) return underRoot;
  return path.resolve(process.cwd(), configArg);
}

/**
 * Check one story against its approved locks config.
 * @returns {{ problems: string[], summary: string }}
 */
export function checkApprovedLocks({ root, config }) {
  const ROOT = path.resolve(root);
  const R = (rel, base = ROOT) => path.resolve(base, rel);
  const assetRoot = R(config.asset_root || ".");
  const problems = [];
  const bad = (what, fix) => problems.push(`${what}. Fix: ${fix}.`);

  if (!config.registry || !config.book || !config.roster) throw new Error("config needs registry, book and roster paths. Fix: add them to the story config");
  if (!Array.isArray(config.orders) || !config.orders.length) throw new Error("config needs an orders list. Fix: add at least one reading order");
  const registry = read(R(config.registry)).scenes;
  const locks = read(R(config.book));
  const roster = read(R(config.roster));
  const orders = {};
  const orderRows = config.orders.map((row) => {
    const order = read(R(row.file))[row.key || "order"];
    if (!Array.isArray(order)) throw new Error(`${row.file}: ${row.key || "order"} is not a list. Fix: point the config at the order list`);
    orders[row.name] = order;
    return row;
  });
  const pictureDir = config.picture_dir || ".";

  // 1. Every lock still holds, byte for byte, and the registry points at it.
  let previous = null;
  if (config.baseline?.ref && config.baseline?.book) {
    const r = spawnSync("git", ["-C", ROOT, "show", `${config.baseline.ref}:${toPosix(config.baseline.book)}`], { encoding: "utf8", maxBuffer: 64 << 20, env: gitEnv() });
    try { previous = r.status === 0 ? JSON.parse(r.stdout) : null; } catch { previous = null; }
  }
  for (const row of locks.locks || []) {
    const scene = registry[row.scene];
    const file = R(row.picture, assetRoot);
    if (!scene) { bad(`locked scene ${row.scene} is not in the scene registry`, "put the scene back"); continue; }
    if (path.basename(row.picture) !== scene.filename) bad(`${row.scene} is locked to ${path.basename(row.picture)}, but the registry shows ${scene.filename}`, "restore the locked picture, or re-lock with the owner's dated words");
    if (!fs.existsSync(file)) bad(`the locked picture for ${row.scene} is gone`, `restore ${toPosix(path.relative(ROOT, file))} from git`);
    else if (sha(fs.readFileSync(file)) !== row.sha256) bad(`the locked picture for ${row.scene} was changed`, `restore ${toPosix(path.relative(ROOT, file))} from git`);
    if (row.prompt != null && sha(row.prompt) !== row.prompt_sha256) bad(`the locked prompt for ${row.scene} was changed`, "restore it in the locked looks file");
    if (row.prompt == null && !row.prompt_missing) bad(`${row.scene} has no prompt and does not say why`, "add prompt_missing");
    for (const ref of row.references || []) {
      const refFile = R(ref.path, assetRoot);
      if (!fs.existsSync(refFile)) bad(`${row.scene}: its reference ${ref.path} is gone`, "restore it from git");
      else if (sha(fs.readFileSync(refFile)) !== ref.sha256) bad(`${row.scene}: its reference ${ref.path} was changed`, "restore it from git");
    }
    if (!row.approved?.words || !/^\d{4}-\d\d-\d\d$/.test(row.approved?.on || "")) bad(`${row.scene} is locked without the owner's dated words`, "add approved.on and approved.words");
    if (scene.lock !== digestOf(row)) bad(`the registry's lock on ${row.scene} does not match its recipe`, "undo the edit; a locked recipe moves only through lock-look.mjs");
  }
  const now = new Map((locks.locks || []).map((row) => [row.scene, row]));
  for (const old of previous?.locks || []) {
    const row = now.get(old.scene);
    if (!row) bad(`the lock on ${old.scene} was removed`, "put it back");
    else if (digestOf(row) !== digestOf(old) && row.approved.words === old.approved.words) bad(`the lock on ${old.scene} changed with no new words from the owner`, "undo it, or re-lock with dated words");
  }
  for (const [slug, scene] of Object.entries(registry)) if (scene.lock && !now.has(slug)) bad(`${slug} says it is locked, but no recipe is on file`, "restore its row in the locked looks file");
  for (const look of locks.looks || []) {
    if (sha(look.text) !== look.sha256) bad(`the locked look "${look.id}" was reworded`, "restore it in the locked looks file");
    for (const use of config.look_uses || []) {
      const file = R(use.file);
      if (!fs.existsSync(file)) { bad(`${use.file} is gone, so no scene can show the locked look "${look.id}"`, "restore the story file"); continue; }
      const list = getPath(read(file), use.path);
      if (!Array.isArray(list)) { bad(`${use.file} has no list at ${use.path}`, "fix look_uses in the config"); continue; }
      const lockKey = use.lock_key || "lock";
      const textKey = use.text_key || "look";
      for (const q of list.filter((item) => item?.[lockKey] === look.id)) if (!String(q[textKey] || "").includes(look.text)) bad(`scenes ${(q.scenes || []).join(", ")} no longer use the locked look "${look.id}"`, `put its words back in ${use.file}`);
      if (!list.some((item) => item?.[lockKey] === look.id)) bad(`no scene uses the locked look "${look.id}"`, "point a scene look at it");
    }
  }

  // 2. Every scene on the roster is in each reading order, with its picture and its beats.
  const beatFields = config.beat_fields || ["paragraphs", "dialogue", "marginNote"];
  const plain = (scene) => JSON.stringify(beatFields.map((field) => scene[field])).replace(/\{\{[^}]+\}\}/g, "_").replace(/[‘’]/g, "'").toLowerCase();
  const listed = new Set((roster.scenes || []).map((row) => row.slug));
  for (const row of roster.scenes || []) {
    const scene = registry[row.slug];
    if (!scene) { bad(`scene "${row.slug}" is missing from the registry`, "put it back from git; a scene leaves only with the owner's dated words, in the roster's retired list"); continue; }
    for (const [name, order] of Object.entries(orders)) if (!order.includes(row.slug)) bad(`scene "${row.slug}" was dropped from the ${name} order`, "put it back in the story order");
    if (!fs.existsSync(R(scene.filename || "-", R(pictureDir, assetRoot)))) bad(`scene "${row.slug}" has no picture (${scene.filename})`, "restore or draw it");
    for (const beat of row.beats || []) if (!beat.says.every((word) => plain(scene).includes(word.toLowerCase()))) bad(`scene "${row.slug}" lost a beat: ${beat.beat}`, `its words must include: ${beat.says.join(" / ")}`);
  }
  for (const [name, order] of Object.entries(orders)) for (const slug of order) if (!listed.has(slug)) bad(`scene "${slug}" is in the ${name} order but not on the roster`, "add it to the story roster, so it cannot vanish later");
  for (const row of roster.retired || []) if (!row.why || !row.on) bad(`retired scene "${row.slug}" has no reason or date`, "add both");
  for (const row of roster.merged || []) if (!listed.has(row.now)) bad(`"${row.was}" is said to live on in "${row.now}", which is not on the roster`, "name the scene that holds it");
  for (const [first, second, why] of roster.must_follow || []) for (const [name, order] of Object.entries(orders)) if (order.indexOf(second) !== order.indexOf(first) + 1) bad(`in the ${name} order "${second}" must come right after "${first}" (${why})`, "fix the order");

  // 3. No builder cut the list: the site pages are the first N scenes, and the totals agree.
  const site = config.site;
  if (site) {
    const limit = Number(getPath(read(R(site.store)), site.store_spreads_path));
    const pages = (getPath(read(R(site.spreads)), site.spreads_key || "spreads") || []).map((row) => row[site.spreads_id_key || "id"]);
    const orderName = site.order || orderRows[0].name;
    const order = orders[orderName];
    const orderFile = orderRows.find((row) => row.name === orderName)?.file || "story-order.json";
    const want = order.slice(0, limit);
    for (const slug of want) if (!pages.includes(slug)) bad(`scene "${slug}" is in the free opening but has no page on the site`, "run the story build again and read its errors");
    if (pages.length !== want.length) bad(`the site has ${pages.length} story pages, but the free opening is ${want.length}`, "run the story build again");
    const total = getPath(read(R(site.story)), site.story_total_key || "total");
    if (total !== roster.scenes.length) bad(`the site says the story has ${total} scenes, but the roster has ${roster.scenes.length}`, "run the story build again");
    const full = fs.readFileSync(R(site.book_template), "utf8");
    const attr = site.scene_attr || "data-scene";
    for (const row of roster.scenes) if (!full.includes(`${attr}="${row.slug}"`)) bad(`the full book was built without "${row.slug}"`, "run the story build again");
    if (order.length !== total) bad(`${path.basename(orderFile)} has ${order.length} scenes, but the site says ${total}`, "run the story build again");
  }

  // 4. One story, one order: no second order, template or edition name may come back.
  const scanned = [];
  const one = config.one_order;
  if (one) {
    if (one.editions_dir && fs.existsSync(R(one.editions_dir))) bad(`${toPosix(one.editions_dir)}/ is back`, `the story has one order, ${path.basename(orderRows[0].file)}; delete the folder`);
    if (one.other_order_pattern) {
      const anyOrder = new RegExp(one.other_order_pattern, one.other_order_flags || "");
      for (const dir of one.other_order_dirs || []) {
        if (!fs.existsSync(R(dir))) continue;
        for (const file of fs.readdirSync(R(dir))) if (anyOrder.test(file)) bad(`${toPosix(path.posix.join(dir, file))} is a second reading order`, `delete it; ${path.basename(orderRows[0].file)} is the only order`);
      }
    }
    if (one.templates_dir && fs.existsSync(R(one.templates_dir))) {
      const templates = fs.readdirSync(R(one.templates_dir)).filter((file) => file.endsWith(".html")).sort();
      const allowed = [...(one.allowed_templates || [])].sort();
      if (templates.join() !== allowed.join()) bad(`the PDF templates are ${templates.join(", ")}`, `keep only templates/${allowed.join(", ")}, the one story`);
    }
    for (const row of one.forbidden_keys || []) {
      const file = R(row.file);
      if (!fs.existsSync(file)) continue;
      const data = read(file);
      if (data && typeof data === "object" && Object.prototype.hasOwnProperty.call(data, row.key)) bad(`${toPosix(row.file)} has ${article(row.key)} ${row.key} block`, "regenerate it: the story has one set of acts and runs");
    }
    const editionName = one.edition_name_pattern ? new RegExp(one.edition_name_pattern, one.edition_name_flags || "") : null;
    if (editionName) {
      const records = new Set(one.records || []);
      const scan = (target) => {
        const abs = R(target);
        const rel = toPosix(path.relative(ROOT, abs));
        if (records.has(rel) || !fs.existsSync(abs)) return;
        if (fs.statSync(abs).isDirectory()) {
          for (const file of fs.readdirSync(abs).sort()) scan(path.join(rel, file));
          return;
        }
        if (!/\.(astro|ts|js|mjs|json|html|md|txt|css)$/.test(rel)) return;
        scanned.push(rel);
        const match = fs.readFileSync(abs, "utf8").match(editionName);
        if (match) bad(`${rel} says "${match[0]}"`, "the story has one order and one title; take the edition wording out");
      };
      for (const dir of one.scan_dirs || []) scan(dir);
      for (const listings of one.listing_dirs || []) {
        if (!fs.existsSync(R(listings))) continue;
        for (const slug of fs.readdirSync(R(listings))) scan(path.posix.join(listings, slug, "gumroad.json"));
      }
    }
  }

  const beats = (roster.scenes || []).reduce((n, row) => n + (row.beats?.length || 0), 0);
  const summary = `${(locks.locks || []).length} locked pictures unchanged, ${(roster.scenes || []).length} scenes and ${beats} beats present, nothing cut, one order and no edition names in ${scanned.length} files`;
  return { problems, summary };
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
    if (!args.config) {
      console.error("check-approved-locks: needs --config <file>. Fix: pass the story approved locks config");
      return 2;
    }
    const root = path.resolve(args.root || ".");
    const config = read(resolveConfig(root, args.config));
    const { problems, summary } = checkApprovedLocks({ root, config });
    if (problems.length) {
      console.error(`check-approved-locks: FAIL — ${problems.length} problem(s)`);
      for (const problem of problems) console.error(`  ${problem}`);
      return 1;
    }
    console.log(`check-approved-locks: PASS — ${summary}`);
    return 0;
  } catch (error) {
    console.error(`check-approved-locks: ERROR: ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());

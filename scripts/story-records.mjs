/**
 * What this is: the rules for the records a story layout names: the period lock, the credit, the picture history and the verdicts.
 * Why it exists: the writer and both prompt makers need the same rules, and two copies would drift apart.
 * How to use it: import { neverFor, readSetting, recordProblems } from "./story-records.mjs". It runs nothing by itself.
 * Next step: name a record in your layout file, then run node scripts/mutate.mjs verify --layout <file>.
 *
 * Every function returns plain problem lines, or throws an Error with exitCode 1. Nothing here writes a file.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readJson, resolveSchema, validate } from "./lib.mjs";

/** The layout keys that name one file or folder each. */
export const RECORD_PATH_KEYS = ["cards", "places", "setting", "locks", "provenance"];
/** The rule files a layout may point at. */
const RULE_KEYS = ["agents", "art"];
const SCHEMA_OF = { cards: "continuity-cards.v1.schema.json", setting: "setting.v1.schema.json", locks: "locked-looks.v1.schema.json", provenance: "image-provenance.v1.schema.json" };
/** The verdicts a judge may give. Their one home is the picture history schema. */
export const VERDICTS = readJson(resolveSchema(SCHEMA_OF.provenance)).properties.records.additionalProperties.properties.verdict.properties.result.enum;
/** What a layout means when it leaves a key out. The writer and the viewer both read this. */
export const LAYOUT_DEFAULTS = { root: ".", scenes_key: "scenes", art_name: "{name}" };

const CREDIT_SHAPE = {
  type: "object",
  additionalProperties: false,
  required: ["creator", "line", "url", "rights", "ai_made"],
  properties: {
    creator: { type: "string", minLength: 1 },
    line: { type: "string", minLength: 1 },
    url: { type: "string", pattern: "^https://", description: "a link that starts with https://" },
    rights: { type: "string", minLength: 1 },
    rights_url: { type: "string", pattern: "^https://", description: "a link that starts with https://" },
    ai_made: { type: "boolean" },
  },
};

const fail = (message) => { const e = new Error(message); e.exitCode = 1; return e; };
const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
export const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
/** A file's hash as the journal writes it, or null when the file is not there. */
export const hashFile = (file) => (fs.existsSync(file) ? `sha256:${sha256(fs.readFileSync(file))}` : null);
/** A hash without the name of its method in front. */
export const bareHash = (hash) => String(hash || "").replace(/^sha256:/, "");

/** True when a path, read from the repo root, stays inside the repo. */
function insidePath(p) {
  if (typeof p !== "string" || !p.trim() || path.isAbsolute(p) || p.includes("\\")) return false;
  const n = path.posix.normalize(p);
  return n !== "." && n !== ".." && !n.startsWith("../");
}

/** The usage problems in a layout's record keys, one line each. */
export function layoutRecordProblems(L) {
  const out = [];
  const checkPath = (key, value) => { if (!insidePath(value)) out.push(`"${key}" must be a path inside the repo, written from its root`); };
  for (const key of RECORD_PATH_KEYS) if (L[key] !== undefined) checkPath(key, L[key]);
  if (L.provenance !== undefined && !String(L.provenance).endsWith(".json")) out.push(`"provenance" must name a .json file`);
  if (L.rules !== undefined) {
    if (!isObject(L.rules)) out.push(`"rules" must be { "agents": "<file>", "art": "<file>" }`);
    else {
      const extra = Object.keys(L.rules).filter((k) => !RULE_KEYS.includes(k));
      if (extra.length) out.push(`"rules" has unknown key(s) ${extra.join(", ")}. The keys are ${RULE_KEYS.join(", ")}`);
      for (const key of RULE_KEYS) if (L.rules[key] !== undefined) checkPath(`rules.${key}`, L.rules[key]);
    }
  }
  if (L.credit !== undefined) for (const p of validate(CREDIT_SHAPE, L.credit)) out.push(`"credit": ${p}`);
  return out;
}

const shapeProblems = (key, value) => validate(readJson(resolveSchema(SCHEMA_OF[key])), value);

/** Read a period lock and check its shape. Throws when it is missing or broken, so no prompt is made without it. */
export function readSetting(file) {
  if (!fs.existsSync(file)) throw fail(`setting ${file} is missing. Fix: give the period lock file of the story`);
  const setting = readJson(file);
  const problems = shapeProblems("setting", setting);
  if (problems.length) throw fail(problems.map((p) => `${file}: ${p}`).join("\n"));
  return setting;
}

const sameWords = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** The things a picture of this scene may not show: the never list, less the exceptions that name the scene. */
export function neverFor(setting, slug) {
  const allowed = (setting?.exceptions || []).filter((e) => e.scenes.includes(slug)).map((e) => e.thing);
  return (setting?.never || []).filter((thing) => !allowed.some((a) => sameWords(a, thing)));
}

/** A thing as a whole-word search that takes one or many: "flip phones" also finds "Flip Phone". */
function thingRe(thing) {
  const stem = String(thing).trim().replace(/([^s])s$/i, "$1").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}])${stem}s?(?![\\p{L}\\p{N}])`, "iu");
}

/** The never things a scene's picture line shows. */
export function neverProblems(setting, slug, picture) {
  const text = typeof picture === "string" ? picture : JSON.stringify(picture ?? "");
  return neverFor(setting, slug).filter((thing) => thingRe(thing).test(text))
    .map((thing) => `${slug}: picture shows "${thing}", which the period lock never allows. Fix: take it out of the picture line (the prompt adds the never list itself), or add an exception with a reason for ${slug}`);
}

function settingProblems({ setting, shown, scenes, placed, pictureField, placesDir }) {
  const out = [];
  if (setting.period.from > setting.period.to) out.push(`${shown}: the period starts in ${setting.period.from} and ends in ${setting.period.to}. Fix: swap the years`);
  if (setting.home_place !== undefined) {
    if (!placesDir) out.push(`${shown}: home_place is set, but the layout names no "places" folder. Fix: name it in the layout`);
    else if (![".json", ""].some((end) => fs.existsSync(path.join(placesDir, `${setting.home_place}${end}`)))) out.push(`${shown}: home_place "${setting.home_place}" has no file in the places folder. Fix: add the place, or correct the id`);
  }
  for (const e of setting.exceptions || []) {
    if (!setting.never.some((n) => sameWords(n, e.thing))) out.push(`${shown}: the exception "${e.thing}" is not in never, so it lifts nothing. Fix: write it the same way in both lists`);
    for (const slug of e.scenes) if (!scenes[slug]) out.push(`${shown}: the exception "${e.thing}" names scene "${slug}", which is not in the story`);
  }
  for (const slug of placed) if (scenes[slug]) out.push(...neverProblems(setting, slug, scenes[slug][pictureField]));
  return out;
}

const nameOf = (who) => String(who || "").replace(/^[a-z]+:/i, "").toLowerCase();
/** True when both names are the same worker, whatever the case or the agent:/human: part. */
export const sameWorker = (a, b) => Boolean(nameOf(a)) && nameOf(a) === nameOf(b);

/** A file changed after its record was written, or is gone. Null when the bytes still match. */
export function pictureChange(root, record) {
  const file = path.join(root, record.file);
  if (!fs.existsSync(file)) return `${record.file} is not there, but its record is. Fix: put the picture back from git`;
  if (sha256(fs.readFileSync(file)) === bareHash(record.sha256)) return null;
  return `${record.file} changed after it was recorded, so its ${record.source || "recorded"} mark is void. Fix: put the old picture back, save the new one under a new name, and record that with add-picture`;
}

/** The problems in a picture history: a changed file, or a verdict that its own record does not support. */
export function bookProblems(root, book, shown) {
  const out = [];
  for (const [id, r] of Object.entries(book.records)) {
    if (!insidePath(r.file)) { out.push(`${shown}: ${id}: file must be a path inside the repo`); continue; }
    const changed = pictureChange(root, r);
    if (changed) out.push(`${shown}: ${changed}`);
    // A record with no maker was written by check-image-provenance.mjs, which reads its approval from other files.
    if (!r.maker && !r.verdict) continue;
    if (r.verdict && sameWorker(r.maker, r.verdict.by)) out.push(`${shown}: ${r.file}: ${r.verdict.by} made it and judged it, and the maker never judges its own picture. Fix: have someone else look at it`);
    if (VERDICTS.includes(r.source) && (r.verdict?.result !== r.source || bareHash(r.verdict.sha256) !== bareHash(r.sha256))) out.push(`${shown}: ${r.file} is marked ${r.source} with no matching verdict. Fix: record one with judge-picture`);
    if (!VERDICTS.includes(r.source) && r.verdict) out.push(`${shown}: ${r.file} holds a verdict but is marked ${r.source}. Fix: restore the file from git`);
  }
  return out;
}

/** Every problem in the records a layout names: a missing file, a wrong shape, a broken period lock, a void approval. */
export function recordProblems({ root, records, rules, scenes, placed, pictureField }) {
  const out = [];
  const shownOf = (f) => path.relative(root, f).split(path.sep).join("/");
  const there = (key, file, folder) => {
    const ok = fs.existsSync(file) && fs.statSync(file).isDirectory() === folder;
    if (!ok) out.push(`${shownOf(file)} is missing (${key} in the layout). Fix: add the ${folder ? "folder" : "file"}, or correct the path`);
    return ok;
  };
  for (const [key, file] of Object.entries(rules)) there(`rules.${key}`, file, false);
  if (records.places) there("places", records.places, true);
  for (const key of ["cards", "setting", "locks", "provenance"]) {
    const file = records[key];
    // The first add-picture makes the picture history, so a new story may not have one yet.
    if (!file || (key === "provenance" && !fs.existsSync(file)) || !there(key, file, false)) continue;
    let value;
    try { value = readJson(file); } catch (e) { out.push(e.message); continue; }
    const shape = shapeProblems(key, value).map((p) => `${shownOf(file)}: ${p}`);
    out.push(...shape);
    if (shape.length) continue;
    if (key === "setting") out.push(...settingProblems({ setting: value, shown: shownOf(file), scenes, placed, pictureField, placesDir: records.places }));
    if (key === "provenance") out.push(...bookProblems(root, value, shownOf(file)));
  }
  return out;
}

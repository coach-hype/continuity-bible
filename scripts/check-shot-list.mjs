#!/usr/bin/env node
/**
 * check-shot-list.mjs: the shot list check. It fails any shot that leaves a required field empty.
 *
 * What this is: the check that every row of a shot list answers the same questions, such as shot size, angle, lens,
 *   movement, what happens, where and in what light. A music video adds purpose, song times and what the mouths do.
 * Why it exists: a shot list is only useful when no row is missing a field. A missing field turns into a guess in the
 *   picture prompt later. The fields live in scripts/shot-list-profiles.v1.json, so this script names none of them.
 * How to use it: node scripts/check-shot-list.mjs <folder or shot-sheet.json> [--profile <id>] [--json]. The sheet's
 *   profile field picks the profile when you leave out --profile. A folder with voice-map.json is checked for song
 *   sections too: every section of the song needs at least one shot.
 * Next step: read docs/3-reference/MUSIC-VIDEO-SHOT-LIST-AND-STORYBOARD.md for where each field comes from.
 *
 * Terms, each with its concept page in the continuity bible:
 *   gate: docs/4-explanation/concepts/GATE.md
 *   one home for each fact (no hard coding): docs/4-explanation/concepts/ONE-HOME-FOR-EACH-FACT.md
 *
 * Rules it checks (each failure says what failed, why, and the fix):
 *   1. the profile exists, and every profile it extends exists;
 *   2. every shot fills every shot field of the profile, unless the field lists the shot's purpose under unless_purpose;
 *   3. every scene fills every scene field of the profile (a shot may fill a scene field for itself);
 *   4. when the profile needs sections, the voice map lists the song's sections and each one has at least one shot.
 *
 *   node scripts/check-shot-list.mjs <folder or shot-sheet.json> [--profile <id>] [--json]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJson } from "./lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PROFILES_FILE = path.join(HERE, "shot-list-profiles.v1.json");

const valueAt = (obj, dotted) => dotted.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj);
const filled = (v) => {
  if (v === null || v === undefined) return false;
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
};

/** A profile with the profiles it extends folded in, parents first. Throws on a missing profile or a loop. */
export function resolveProfile(profiles, id, seen = []) {
  const p = profiles.profiles?.[id];
  if (!p) throw new Error(`shot list profile "${id}" is not in scripts/shot-list-profiles.v1.json. Fix: use one of ${Object.keys(profiles.profiles || {}).join(", ")}.`);
  if (seen.includes(id)) throw new Error(`shot list profile "${id}" extends itself through ${seen.join(" > ")}. Fix: remove the loop.`);
  const base = p.extends ? resolveProfile(profiles, p.extends, [...seen, id]) : { shot: [], scene: [], song: {} };
  const merge = (a = [], b = []) => [...a.filter((f) => !b.some((g) => g.field === f.field)), ...b];
  return { id, label: p.label, shot: merge(base.shot, p.shot), scene: merge(base.scene, p.scene), song: { ...base.song, ...(p.song || {}) } };
}

/** Problems with a shot sheet against a profile, plus one row per shot listing what it misses. */
export function checkShotList(sheet, { profile: wanted, map = null, profiles = readJson(PROFILES_FILE) } = {}) {
  const id = wanted || sheet.profile;
  if (!id) return { problems: [`shot sheet: no profile. Why: the check needs to know which fields every shot must fill. Fix: set "profile" in the sheet, such as "music-video", or pass --profile.`], rows: [] };
  const profile = resolveProfile(profiles, id);
  const problems = [];
  const rows = [];
  const spans = [];
  for (const [slug, scene] of Object.entries(sheet.scenes || {})) {
    for (const f of profile.scene) {
      const shotsFill = (scene.shots || []).length > 0 && (scene.shots || []).every((s) => filled(valueAt(s, f.field)));
      if (!filled(valueAt(scene, f.field)) && !shotsFill) problems.push(`scene ${slug}: ${f.column} (${f.field}) is empty. Why: ${f.why} Fix: fill ${f.field} on the scene.`);
    }
    for (const shot of scene.shots || []) {
      const missing = profile.shot.filter((f) => !(f.unless_purpose || []).includes(shot.purpose) && !filled(valueAt(shot, f.field)));
      rows.push({ scene: slug, id: shot.id, purpose: shot.purpose ?? "", missing: missing.map((f) => f.column) });
      for (const f of missing) problems.push(`scene ${slug} shot ${shot.id}: ${f.column} (${f.field}) is empty. Why: ${f.why} Fix: fill ${f.field}.`);
      const v = shot.vocal;
      if (v && typeof v.song_in_s === "number" && typeof v.song_out_s === "number") spans.push([v.song_in_s, v.song_out_s]);
    }
  }
  if (profile.song?.needs_sections && map) {
    const sections = map.sections || [];
    if (!sections.length) problems.push(`voice map: no sections. Why: ${profile.song.why} Fix: list the song's parts in sections, each with kind, start_s and end_s.`);
    for (const s of sections) {
      if (!spans.some(([a, b]) => a < s.end_s && b > s.start_s)) problems.push(`voice map section ${s.id} (${s.kind}, ${s.start_s}-${s.end_s} s) has no shot. Why: ${profile.song.why} Fix: plan at least one shot whose song times fall in it.`);
    }
  }
  return { profile: profile.id, problems, rows };
}

function main(argv) {
  const args = argv.slice(2);
  const target = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--profile");
  const flag = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  if (!target) { process.stderr.write("shot list check: give a folder or a shot sheet. Fix: node scripts/check-shot-list.mjs <folder or shot-sheet.json> [--profile <id>]\n"); return 2; }
  const isDir = fs.existsSync(target) && fs.statSync(target).isDirectory();
  const sheetFile = isDir ? path.join(target, "shot-sheet.json") : target;
  const mapFile = path.join(isDir ? target : path.dirname(target), "voice-map.json");
  if (!fs.existsSync(sheetFile)) { process.stderr.write(`shot list check: ${sheetFile} is not there. Fix: point at a shot sheet.\n`); return 2; }
  let result;
  try {
    result = checkShotList(readJson(sheetFile), { profile: flag("--profile"), map: fs.existsSync(mapFile) ? readJson(mapFile) : null });
  } catch (e) { process.stderr.write(`shot list check: ${e.message}\n`); return 2; }
  if (args.includes("--json")) process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  else if (result.problems.length) process.stdout.write(result.problems.map((p) => `FAIL ${p}`).join("\n") + "\n");
  else process.stdout.write(`shot list check: ${result.rows.length} shots fill every field of the ${result.profile} profile.\n`);
  return result.problems.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv);

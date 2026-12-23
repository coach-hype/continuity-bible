#!/usr/bin/env node
/**
 * check-vocal.mjs: the vocal check for a music video.
 *
 * What this is: the vocal check (vocal means sung or voiced). It reads a voice map and a shot sheet, and says who you hear in each shot and what the mouths do.
 * Why it exists: the voice you hear is not always the face you see. Video makers that hear a song tend to make every
 *   face sing it. This check makes each shot say what the mouths do, and it fails a plan that invites the wrong mouth.
 * How to use it: node scripts/check-vocal.mjs <folder>. The folder holds voice-map.json, and shot-sheet.json if you
 *   have shots yet. Add --prompts to print the guard lines for each shot. Add --json for the report as data.
 * Next step: read docs/2-how-to/HOW-TO-MAP-WHO-SINGS-IN-A-MUSIC-VIDEO.md for the whole method.
 *
 * Terms, each with its concept page in the continuity bible:
 *   gate: docs/4-explanation/concepts/GATE.md
 *   one home for each fact (no hard coding): docs/4-explanation/concepts/ONE-HOME-FOR-EACH-FACT.md
 *
 * Rules it checks (each failure says what failed, why, and the fix):
 *   1. the voice map fits schemas/voice-map.v1.schema.json, and the shot sheet fits schemas/shot-sheet.v2.schema.json;
 *   2. each line has one voice id per word, every id is a voice in the map, and each line sits inside the song;
 *   3. a shot that sings names a performer who is in the shot, a voice that is heard in the shot, a voice that the
 *      performer owns (when the map lists owners), and a way to match the mouth (sync_pass is not none);
 *   4. a shot that does not sing, while a voice is heard, gives the maker no sound and runs no lip-sync pass;
 *   5. every shot that covers a sung word says what the mouths do (it has a vocal block);
 *   6. a shot's song times sit inside the song, and agree with its timing.duration_s when it has one;
 *   7. the song's sections, when the map lists them, are in time order, do not overlap and sit inside the song.
 *
 *   node scripts/check-vocal.mjs <folder> [--prompts] [--json]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJson, validate, resolveSchema } from "./lib.mjs";
import { wordTimes, heardBetween } from "./music-video-core.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MAP_SCHEMA_FILE = resolveSchema("voice-map.v1.schema.json");
export const SHEET_SCHEMA_FILE = resolveSchema("shot-sheet.v2.schema.json");
export const GUARDS_FILE = path.join(HERE, "vocal-guards.v1.json");
const TOLERANCE_S = 0.05;

const who = (c) => (typeof c === "string" ? c : c?.who);

// wordTimes and heardBetween live in scripts/music-video-core.mjs, the one home the maker page shares.
export { wordTimes, heardBetween };

/** Problems in a voice map alone. */
export function checkVoiceMap(map, schema = readJson(MAP_SCHEMA_FILE)) {
  const problems = validate(schema, map).map((p) => `voice map: ${p}. Why: the file must fit schemas/voice-map.v1.schema.json. Fix: correct that field.`);
  if (problems.length) return problems;
  const ids = new Set(Object.keys(map.voices));
  let lastStart = -Infinity;
  for (const line of map.lines) {
    const at = `voice map line ${line.id}`;
    if (line.word_voices.length !== line.words.length) problems.push(`${at}: ${line.words.length} words but ${line.word_voices.length} voice ids. Why: each word needs its own voice id. Fix: give one id per word, or "" for not tagged.`);
    line.word_voices.forEach((v, i) => { if (v && !ids.has(v)) problems.push(`${at}: word ${i + 1} names voice "${v}", which is not in voices. Fix: add it to voices or use one of ${[...ids].join(", ")}.`); });
    if (!(line.end_s > line.start_s)) problems.push(`${at}: ends at ${line.end_s} s, not after its start at ${line.start_s} s. Fix: set end_s later than start_s.`);
    if (line.end_s > map.song.duration_s + TOLERANCE_S) problems.push(`${at}: ends at ${line.end_s} s, after the song ends at ${map.song.duration_s} s. Fix: measure the line on the same sound file as song.duration_s.`);
    if (line.start_s < lastStart) problems.push(`${at}: starts before the line above it. Why: lines are read in time order. Fix: sort lines by start_s.`);
    lastStart = line.start_s;
  }
  let lastEnd = -Infinity;
  for (const sec of map.sections || []) {
    const at = `voice map section ${sec.id}`;
    if (!(sec.end_s > sec.start_s)) problems.push(`${at}: ends at ${sec.end_s} s, not after its start at ${sec.start_s} s. Fix: set end_s later than start_s.`);
    if (sec.start_s < lastEnd - TOLERANCE_S) problems.push(`${at}: starts at ${sec.start_s} s, before the section above it ends at ${lastEnd} s. Why: a moment of the song is in one section only. Fix: sort sections by start_s and make them meet, not overlap.`);
    if (sec.end_s > map.song.duration_s + TOLERANCE_S) problems.push(`${at}: ends at ${sec.end_s} s, after the song ends at ${map.song.duration_s} s. Fix: measure it on the same sound file as song.duration_s.`);
    lastEnd = Math.max(lastEnd, sec.end_s);
  }
  return problems;
}

/** Every shot of a sheet in order, with its scene slug. */
export function shotsOf(sheet) {
  return Object.entries(sheet.scenes || {}).flatMap(([scene, s]) => (s.shots || []).map((shot) => ({ scene, shot })));
}

/** Problems in the shots of a sheet, read against a voice map, and one report row per shot. */
export function checkVocalShots(map, sheet, sheetSchema = readJson(SHEET_SCHEMA_FILE)) {
  const problems = validate(sheetSchema, sheet).map((p) => `shot sheet: ${p}. Why: the sheet must fit schemas/shot-sheet.v2.schema.json. Fix: correct that field.`);
  const rows = [];
  if (problems.length) return { problems, rows };
  const covered = [];
  for (const { scene, shot } of shotsOf(sheet)) {
    const at = `shot ${scene}/${shot.id}`;
    const v = shot.vocal;
    if (!v) { rows.push({ scene, id: shot.id, vocal: null }); continue; }
    covered.push([v.song_in_s, v.song_out_s, at]);
    const heard = heardBetween(map, v.song_in_s, v.song_out_s);
    const heardIds = Object.keys(heard.voices);
    rows.push({ scene, id: shot.id, vocal: v, heard: heard.voices, untagged: heard.untagged });
    if (!(v.song_out_s > v.song_in_s)) problems.push(`${at}: song_out_s ${v.song_out_s} is not after song_in_s ${v.song_in_s}. Fix: set where the shot ends on the song.`);
    if (v.song_out_s > map.song.duration_s + TOLERANCE_S) problems.push(`${at}: ends at ${v.song_out_s} s, after the song ends at ${map.song.duration_s} s. Fix: measure on the same sound file as the voice map.`);
    const dur = shot.timing?.duration_s;
    if (dur !== undefined && Math.abs(dur - (v.song_out_s - v.song_in_s)) > TOLERANCE_S) problems.push(`${at}: timing.duration_s is ${dur} s but its song times span ${(v.song_out_s - v.song_in_s).toFixed(2)} s. Why: one fact, two values. Fix: make them agree.`);
    const inShot = new Set((shot.characters || []).map(who));
    if (v.mouth === "sings") {
      if (!v.performer) problems.push(`${at}: mouth is sings but no performer is named. Fix: name who lip syncs, as a token.`);
      else if (!inShot.has(v.performer)) problems.push(`${at}: ${v.performer} lip syncs but is not in the shot's characters. Fix: add them to characters, or pick someone who is in the shot.`);
      if (!v.voice) problems.push(`${at}: mouth is sings but no voice is named. Fix: name the voice id they mouth.`);
      else if (!map.voices[v.voice]) problems.push(`${at}: voice "${v.voice}" is not in the voice map. Fix: use one of ${Object.keys(map.voices).join(", ")}.`);
      else {
        if (!heard.voices[v.voice]) problems.push(`${at}: ${v.performer || "the performer"} mouths "${v.voice}", but that voice is not heard between ${v.song_in_s} s and ${v.song_out_s} s${heardIds.length ? ` (heard: ${heardIds.join(", ")})` : ""}. Why: a mouth moving with no matching voice is phantom lip motion. Fix: move the shot, change the voice, or set mouth to closed.`);
        const owners = map.voices[v.voice].performers;
        if (owners?.length && v.performer && !owners.includes(v.performer)) problems.push(`${at}: ${v.performer} mouths "${v.voice}", which belongs to ${owners.join(", ")}. Why: the wrong face singing a voice is a wrong-speaker error. Fix: pick an owner as performer, or set mouth to closed.`);
      }
      if ((v.sync_pass || "none") === "none") problems.push(`${at}: mouth is sings but sync_pass is none, so nothing matches the mouth to the voice. Fix: set sync_pass to after (silent clip, then a lip-sync pass) or native.`);
      if (v.sync_pass === "native" && (v.generator_audio || "none") === "none") problems.push(`${at}: sync_pass is native but the maker gets no sound. Fix: set generator_audio to guide, or use sync_pass after.`);
    } else {
      if (v.performer || v.voice) problems.push(`${at}: mouth is ${v.mouth} but the shot names a performer or voice. Why: only a shot that sings has one. Fix: remove them, or set mouth to sings.`);
      if (heardIds.length || heard.untagged) {
        if ((v.generator_audio || "none") !== "none") problems.push(`${at}: a voice is heard here and the mouth is ${v.mouth}, but the maker gets ${v.generator_audio} sound. Why: a maker that hears singing tends to make faces sing it (phantom lip motion). Fix: set generator_audio to none and lay the song under the shot in the edit.`);
        if ((v.sync_pass || "none") !== "none") problems.push(`${at}: mouth is ${v.mouth} but sync_pass is ${v.sync_pass}. Fix: set sync_pass to none, or set mouth to sings.`);
      }
    }
  }
  for (const line of map.lines) {
    if (!line.word_voices.some(Boolean) && !line.words.length) continue;
    const mid = (line.start_s + line.end_s) / 2;
    if (!covered.some(([a, b]) => mid >= a && mid < b)) problems.push(`voice map line ${line.id} (${line.start_s} s) falls in no shot that has a vocal block. Why: every sung moment needs a shot that says what the mouths do. Fix: give the shot over it a vocal block.`);
  }
  return { problems, rows };
}

/** The guard lines for one shot's prompt, from scripts/vocal-guards.v1.json. */
export function guardFor(vocal, guards = readJson(GUARDS_FILE)) {
  const g = guards.mouths[vocal.mouth];
  const fill = (s) => s.replace(/<performer>/g, vocal.performer || "the singer");
  return { prompt: g.prompt.map(fill), audio: g.audio, reference_images: vocal.mouth === "sings" ? null : guards.reference_images };
}

function main(argv) {
  const folder = argv.find((a) => !a.startsWith("--"));
  if (!folder) { process.stderr.write("vocal check: give a folder. Why: it reads voice-map.json there. Fix: node scripts/check-vocal.mjs <folder>\n"); return 2; }
  const mapFile = path.join(folder, "voice-map.json");
  if (!fs.existsSync(mapFile)) { process.stderr.write(`vocal check: no ${mapFile}. Why: the voice map is where the voices live. Fix: copy examples/music-video/voice-map.json there and fill it in.\n`); return 2; }
  const map = readJson(mapFile);
  const problems = checkVoiceMap(map);
  let rows = [];
  const sheetFile = path.join(folder, "shot-sheet.json");
  if (!problems.length && fs.existsSync(sheetFile)) {
    const res = checkVocalShots(map, readJson(sheetFile));
    problems.push(...res.problems);
    rows = res.rows;
  }
  const lines = map.lines || [];
  const words = lines.reduce((n, l) => n + l.words.length, 0);
  const tagged = lines.reduce((n, l) => n + (l.word_voices || []).filter(Boolean).length, 0);
  if (argv.includes("--json")) {
    process.stdout.write(JSON.stringify({ problems, words, tagged, shots: rows }, null, 2) + "\n");
  } else if (argv.includes("--prompts")) {
    const guards = readJson(GUARDS_FILE);
    for (const r of rows.filter((x) => x.vocal)) {
      const g = guardFor(r.vocal, guards);
      const heard = Object.entries(r.heard).map(([k, n]) => `${map.voices[k]?.label || k} (${n})`).join(", ") || "no voice";
      process.stdout.write(`${r.scene}/${r.id}  ${r.vocal.song_in_s}-${r.vocal.song_out_s} s  heard: ${heard}  mouth: ${r.vocal.mouth}\n`);
      for (const p of g.prompt) process.stdout.write(`  prompt: ${p}\n`);
      process.stdout.write(`  sound: ${g.audio}\n`);
      if (g.reference_images) process.stdout.write(`  pictures: ${g.reference_images}\n`);
    }
  }
  for (const p of problems) process.stderr.write(`${p}\n`);
  if (!argv.includes("--json")) process.stdout.write(`vocal check: ${problems.length ? "fail" : "pass"} (${tagged} of ${words} words tagged, ${rows.filter((r) => r.vocal).length} shot(s) with a vocal block${problems.length ? `, ${problems.length} problem(s)` : ""})\n`);
  return problems.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));

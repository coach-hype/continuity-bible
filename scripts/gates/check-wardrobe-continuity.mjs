#!/usr/bin/env node
/**
 * check-wardrobe-continuity.mjs: a person's clothes may not change in one story day without a named reason.
 *
 * What this is: the wardrobe continuity gate. It compares each person's clothes with the last time a reader saw them that day.
 * Why it exists: a coat changed colour between two train scenes. The old check only looked at the scene just before,
 *   so four scenes about someone else hid the change.
 * How to use it: node scripts/gates/check-wardrobe-continuity.mjs --wardrobe <file.json> --edition <file.json> [--edition <file.json>] [--weak-limit <n>]
 * Next step: fix the clothes in the scene the first failure names, or record the change there.
 *
 * Story data it reads (none of it lives in the bible):
 *   --wardrobe: { "story_day_matrix": { "<scene>": { "story_day": "<day>", "layers": { "<person>": { "<layer>": "<garment>" } },
 *                 "wardrobe_changes": [{ "character", "layer", "from", "to", "why" }] } } }
 *   --edition: { "order": ["<scene>", ...] }, one reading order. Pass it once for each edition.
 * A layer a scene does not state is unknown, so it is never compared. Days are never compared with each other.
 * An older story may hold one free-text wardrobe_transition_reason for a whole scene. It does not say who or what
 * changed, so it counts as weak. --weak-limit holds that count. It may only go down, and the default is 0.
 * Exit codes: 0 pass, 1 a clothes problem, 2 bad input.
 *
 * Also called: wardrobe continuity, costume continuity, script supervision.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const filled = (value) => typeof value === "string" && value.trim() !== "";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Every clothes change a reader would see in one reading order, against the last scene that day that states the layer. */
export function findChanges(matrix, order) {
  const lastSeen = new Map();
  const changes = [];
  for (const scene of order) {
    const row = matrix[scene];
    if (!row) continue;
    for (const [character, layers] of Object.entries(row.layers || {})) {
      for (const [layer, garment] of Object.entries(layers || {})) {
        const key = JSON.stringify([row.story_day, character, layer]);
        const before = lastSeen.get(key);
        if (before && !same(before.garment, garment)) {
          changes.push({ scene, character, layer, from: before.garment, to: garment, since: before.scene, day: row.story_day });
        }
        lastSeen.set(key, { scene, garment });
      }
    }
  }
  return changes;
}

/**
 * Check one wardrobe file against every reading order of the story.
 * @param {{ wardrobe: object, editions: { order: string[] }[], weakLimit?: number }} input
 * @returns {{ ok: boolean, errors: string[], stats: { scenes: number, changes: number, weak: number } }}
 */
export function checkWardrobeContinuity({ wardrobe, editions, weakLimit = 0 }) {
  const matrix = wardrobe?.story_day_matrix;
  if (!matrix || typeof matrix !== "object" || Object.keys(matrix).length === 0) {
    throw new Error("the wardrobe file has no story_day_matrix. Fix: add one row for each scene");
  }
  if (!editions?.length || editions.some((edition) => !Array.isArray(edition?.order) || edition.order.length === 0)) {
    throw new Error("an edition has no order. Fix: pass a file with the scenes in reading order");
  }
  const errors = [];
  for (const scene of new Set(editions.flatMap((edition) => edition.order))) {
    const row = matrix[scene];
    if (row && Object.keys(row.layers || {}).length && !filled(row.story_day)) {
      errors.push(`${scene} states clothes but no story_day. Fix: name the day, so its clothes can be compared`);
    }
  }

  // The same change can show in more than one edition. Report it once.
  const changes = new Map();
  for (const edition of editions) {
    for (const change of findChanges(matrix, edition.order)) {
      changes.set(JSON.stringify([change.scene, change.character, change.layer, change.from]), change);
    }
  }

  const used = new Set();
  let weak = 0;
  for (const change of changes.values()) {
    const row = matrix[change.scene];
    const record = (row.wardrobe_changes || []).find(
      (item) => item.character === change.character && item.layer === change.layer && same(item.from, change.from) && same(item.to, change.to)
    );
    if (record) {
      used.add(record);
      if (!filled(record.why)) errors.push(`${change.scene} records a ${change.layer} change for ${change.character} with no why. Fix: say what happened`);
    } else if (filled(row.wardrobe_transition_reason)) {
      weak += 1;
    } else {
      errors.push(
        `${change.scene} changes ${change.layer} for ${change.character} from "${change.from}" to "${change.to}". ` +
          `It was last seen in ${change.since}, the same day (${change.day}). Fix: match the clothes, or add a wardrobe_changes record with a why`
      );
    }
  }

  for (const [scene, row] of Object.entries(matrix)) {
    for (const record of row.wardrobe_changes || []) {
      if (!used.has(record)) {
        errors.push(`${scene} records a ${record.layer} change for ${record.character} that no edition shows. Fix: correct its from and to, or remove it`);
      }
    }
  }

  if (weak > weakLimit) {
    errors.push(`${weak} changes rest on a free-text reason, and the limit is ${weakLimit}. Fix: replace the newest with a wardrobe_changes record`);
  } else if (weak < weakLimit) {
    errors.push(`only ${weak} changes rest on a free-text reason now, and the limit is ${weakLimit}. Fix: lower the limit to ${weak}, so it cannot grow back`);
  }
  return { ok: errors.length === 0, errors, stats: { scenes: Object.keys(matrix).length, changes: changes.size, weak } };
}

function main(argv) {
  if (argv.includes("--test")) return selfTest();
  const options = { editions: [] };
  for (let i = 0; i < argv.length; i += 2) {
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`${argv[i]} has no value. Fix: give it one`);
    if (argv[i] === "--wardrobe") options.wardrobe = value;
    else if (argv[i] === "--edition") options.editions.push(value);
    else if (argv[i] === "--weak-limit") options.weakLimit = Number(value);
    else throw new Error(`unknown option ${argv[i]}. Fix: use --wardrobe, --edition or --weak-limit`);
  }
  if (!options.wardrobe || !options.editions.length) throw new Error("it needs --wardrobe <file> and at least one --edition <file>");
  if (options.weakLimit !== undefined && !(Number.isInteger(options.weakLimit) && options.weakLimit >= 0)) {
    throw new Error("--weak-limit must be a whole number, 0 or more");
  }
  const read = (file) => JSON.parse(fs.readFileSync(path.resolve(file), "utf8"));
  const result = checkWardrobeContinuity({ wardrobe: read(options.wardrobe), editions: options.editions.map(read), weakLimit: options.weakLimit });
  for (const error of result.errors) console.error(`FAIL: ${error}`);
  if (!result.ok) return 1;
  console.log(`wardrobe-continuity: pass (${result.stats.scenes} scenes, ${result.stats.changes} changes explained, ${result.stats.weak} of them weak)`);
  return 0;
}

/** Proves the gate can pass and can fail, with the case that made it. */
function selfTest() {
  const day = (garment) => ({ story_day: "day-1", layers: { lead: { outer: garment } } });
  const other = { story_day: "day-1", layers: { friend: { outer: "grey jacket" } } };
  const editions = [{ order: ["gate", "friend-alone", "train"] }];
  const run = (train) => checkWardrobeContinuity({ wardrobe: { story_day_matrix: { gate: day("tan coat"), "friend-alone": other, train } }, editions });
  if (!run(day("tan coat")).ok || run(day("blue coat")).ok) {
    console.error("check-wardrobe-continuity --test: it missed a coat change, or failed a coat that stayed the same");
    return 1;
  }
  console.log("check-wardrobe-continuity --test: pass (same coat accepted, changed coat rejected across another person's scene)");
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`check-wardrobe-continuity: ${error.message}`);
    process.exitCode = 2;
  }
}

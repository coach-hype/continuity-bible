#!/usr/bin/env node
/**
 * check-environment-plate.mjs: the environment plate gate. It checks place records and empty set plates.
 *
 * What this is: the gate for place facts in world entries and separate environment plate records.
 * Why it exists: a set must stay empty and locked, and place data must not copy character identity or wardrobe.
 * How to use it: node scripts/gates/check-environment-plate.mjs --root . Use --test to prove the gate itself.
 * Next step: fix the first line it prints, then run it again.
 *
 * Also called: environment plate check, place profile check, set plate check.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { validate } from "../../core/registry.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const BANNED_KEYS = ["character_ids", "outfit_ids", "character_token", "wardrobe", "model_sheet", "facial_dna", "signature_items"];

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const inside = (root, rel) => {
  const full = path.resolve(root, rel);
  return full === path.resolve(root) || full.startsWith(path.resolve(root) + path.sep) ? full : null;
};
const walk = (dir) => {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
};
const pngSize = (file) => {
  const b = fs.readFileSync(file);
  if (b.length < 24 || b.slice(1, 4).toString("ascii") !== "PNG") return null;
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
};
const bannedKeys = (value, trail = "") => {
  if (!value || typeof value !== "object") return [];
  const out = [];
  for (const [key, child] of Object.entries(value)) {
    const here = trail ? `${trail}.${key}` : key;
    if (BANNED_KEYS.includes(key)) out.push(here);
    out.push(...bannedKeys(child, here));
  }
  return out;
};

export function checkPlace(place, schema) {
  const problems = validate(schema, place, "$.fields.place", schema).map((line) => `place: ${line}`);
  if (place?.fictional === true && place.real_world) problems.push("place: a fictional place must not carry real_world");
  if (place?.fictional === false && !place.real_world) problems.push("place: a real place must carry real_world");
  if (place?.fictional === true && place.reference_only === true) problems.push("place: a fictional place must not be reference_only");
  const status = place?.real_world?.status;
  if (status === "reference_only") {
    if (place.reference_only !== true) problems.push("place: reference_only status needs reference_only true");
    if (place.naming !== "unnamed") problems.push("place: reference_only status needs naming unnamed");
    if (place.prompt_policy !== "never_name") problems.push("place: reference_only status needs prompt_policy never_name");
    if (place.visibility?.reader !== "reference_card") problems.push("place: reference_only status needs visibility.reader reference_card");
  }
  const url = place?.real_world?.maps?.url;
  if (typeof url === "string" && !/[?&]api=1(&|$)/.test(url)) problems.push("place: Maps URL must use api=1");
  return problems;
}

export function checkPlate(record, root, schema, config) {
  const problems = validate(schema, record, "$", schema).map((line) => `plate: ${line}`);
  const status = record?.status;
  if (["candidate", "verified", "approved", "superseded", "archived"].includes(status)) {
    for (const key of ["file", "sha256", "format", "storage"]) if (!record?.[key]) problems.push(`plate: ${key} is required for status ${status}`);
  }
  if (status === "approved" && !record?.approval) problems.push("plate: approved status needs approval");
  if ((record?.version ?? 0) > 1 && !record?.change_reason) problems.push("plate: version above 1 needs change_reason");
  for (const key of ["camera", "light", "geometry", "occupancy"]) if (!record?.[key]) problems.push(`plate: ${key} is required`);
  if (record?.camera && record.camera.locked !== true) problems.push("plate: camera lock is missing");
  for (const key of ["projection", "lens_equiv_mm", "height_m", "elevation_deg", "azimuth_deg"]) if (record?.camera && record.camera[key] === undefined) problems.push(`plate: camera.${key} is missing`);
  for (const key of ["regime", "time_of_day", "weather", "key_direction", "practicals"]) if (record?.light && record.light[key] === undefined) problems.push(`plate: light.${key} is missing`);
  for (const key of ["scale", "horizon", "foreground", "midground", "background", "standing_space"]) if (record?.geometry && record.geometry[key] === undefined) problems.push(`plate: geometry.${key} is missing`);
  if (record?.occupancy) {
    if (record.occupancy.empty !== true) problems.push("plate: occupancy.empty must be true");
    if (record.occupancy.people !== 0) problems.push("plate: occupancy.people must be 0");
    if (record.occupancy.dolls !== 0) problems.push("plate: occupancy.dolls must be 0");
    if (record.occupancy.text !== false) problems.push("plate: occupancy.text must be false");
    if (record.occupancy.logos !== false) problems.push("plate: occupancy.logos must be false");
  }
  const identity = BANNED_KEYS.filter((key) => JSON.stringify(record).includes(`"${key}"`));
  if (identity.length) problems.push(`plate: character identity moved into plate (${identity.join(", ")})`);
  if (record?.generation) {
    for (const key of ["source", "model", "generated_at"]) if (!record.generation[key]) problems.push(`plate: generation.${key} is missing`);
    if (!record.generation.prompt_ref && !record.generation.prompt_sha256) problems.push("plate: prompt_ref or prompt_sha256 is required");
  }
  if (!record?.provenance?.digital_source_type) problems.push("plate: provenance.digital_source_type is missing");
  if (record?.status === "approved" && record?.approval && record?.generation && record.approval.verified_by && record.approval.verified_by === record.generation.model) {
    problems.push("plate: maker and judge must differ");
  }
  if (record?.file) {
    const full = inside(root, record.file);
    if (!full || !fs.existsSync(full)) problems.push(`plate: file is missing: ${record.file}`);
    else {
      const actual = sha256(full);
      if (record.sha256 && record.sha256 !== actual) problems.push(`plate: sha256 mismatch for ${record.file}`);
      const size = pngSize(full);
      if (record.format?.mime === "image/png") {
        if (!size) problems.push("plate: file is not a PNG");
        else {
          if (record.format.width !== size.width || record.format.height !== size.height) problems.push(`plate: measured ${size.width}x${size.height} does not match format`);
          if (size.width * 9 !== size.height * 16) problems.push("plate: aspect mismatch: expected 16:9");
        }
      }
      if (size && config?.policy) {
        if (size.width < config.policy.min_width || size.height < config.policy.min_height) problems.push(`plate: image is below ${config.policy.min_width}x${config.policy.min_height}`);
      }
    }
  }
  if (record?.format) {
    if (record.format.aspect !== config?.policy?.aspect) problems.push(`plate: format.aspect must be ${config?.policy?.aspect}`);
    if (record.format.color_space !== config?.policy?.color_space) problems.push(`plate: format.color_space must be ${config?.policy?.color_space}`);
    if (record.format.has_alpha !== false) problems.push("plate: composite must have no alpha");
  }
  return problems;
}

export function run(root = ROOT) {
  const schemas = {
    place: readJson(path.join(root, "schemas/continuity/place-profile.v1.schema.json")),
    plate: readJson(path.join(root, "schemas/continuity/environment-plate.v1.schema.json")),
  };
  const config = readJson(path.join(root, "scripts/gates/environment-plate.config.json"));
  const problems = [];
  const entries = new Map();
  for (const file of walk(path.join(root, "registry", "world")).filter((name) => /^v[0-9]+\.json$/.test(path.basename(name)))) {
    const record = readJson(file);
    const rel = path.relative(root, file).split(path.sep).join("/");
    if (record.fields?.place) problems.push(...checkPlace(record.fields.place, schemas.place).map((line) => `${rel}: ${line}`));
    entries.set(record.entry, record);
  }
  let plates = 0;
  for (const file of walk(path.join(root, "registry", "plates")).filter((name) => /^v[0-9]+\.json$/.test(path.basename(name)))) {
    const record = readJson(file);
    const rel = path.relative(root, file).split(path.sep).join("/");
    plates += 1;
    problems.push(...checkPlate(record, root, schemas.plate, config).map((line) => `${rel}: ${line}`));
    if (!entries.has(record.place_entry)) problems.push(`${rel}: place_entry ${record.place_entry} does not resolve to a world entry`);
  }
  return { ok: problems.length === 0, problems, note: `check-environment-plate: ${problems.length ? "fail" : "pass"} (${entries.size} place record(s), ${plates} plate record(s))` };
}

export function selfTest(root = ROOT) {
  const valid = readJson(path.join(root, "scripts/fixtures/gates/environment-plate/valid-world-v2.json"));
  const validPlate = readJson(path.join(root, "registry/plates/porch-day/v1.json"));
  const validConfig = readJson(path.join(root, "scripts/gates/environment-plate.config.json"));
  const schemas = {
    place: readJson(path.join(root, "schemas/continuity/place-profile.v1.schema.json")),
    plate: readJson(path.join(root, "schemas/continuity/environment-plate.v1.schema.json")),
  };
  const problems = [];
  if (checkPlace(valid.fields.place, schemas.place).length) problems.push("valid place fixture failed");
  if (checkPlate(validPlate, root, schemas.plate, validConfig).length) problems.push("valid plate fixture failed");
  const badPlace = readJson(path.join(root, "scripts/fixtures/gates/environment-plate/invalid-place-fictional-real.json"));
  if (!checkPlace(badPlace.fields.place, schemas.place).length) problems.push("fictional place with real_world passed");
  const badPlate = readJson(path.join(root, "scripts/fixtures/gates/environment-plate/invalid-plate-character.json"));
  if (!checkPlate(badPlate, root, schemas.plate, validConfig).length) problems.push("plate with character identity passed");
  const badOccupancy = JSON.parse(JSON.stringify(validPlate));
  badOccupancy.occupancy.people = 1;
  if (!checkPlate(badOccupancy, root, schemas.plate, validConfig).length) problems.push("plate with a person passed");
  const badAspect = JSON.parse(JSON.stringify(validPlate));
  badAspect.format.aspect = "4:3";
  if (!checkPlate(badAspect, root, schemas.plate, validConfig).length) problems.push("plate with wrong aspect passed");
  const badHash = JSON.parse(JSON.stringify(validPlate));
  badHash.sha256 = "0".repeat(64);
  if (!checkPlate(badHash, root, schemas.plate, validConfig).length) problems.push("plate with wrong hash passed");
  const badCamera = JSON.parse(JSON.stringify(validPlate));
  badCamera.camera.locked = false;
  if (!checkPlate(badCamera, root, schemas.plate, validConfig).length) problems.push("plate with unlocked camera passed");
  const badProvenance = JSON.parse(JSON.stringify(validPlate));
  badProvenance.provenance.digital_source_type = "";
  if (!checkPlate(badProvenance, root, schemas.plate, validConfig).length) problems.push("plate with no source type passed");
  const result = run(root);
  if (!result.ok) problems.push(...result.problems);
  if (problems.length) throw new Error(problems.join("; "));
  console.log("check-environment-plate --test: pass (valid place and plate accepted; bad place, identity, occupancy, aspect, hash, camera and provenance rejected)");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--root");
  const root = at >= 0 ? path.resolve(args[at + 1]) : ROOT;
  try {
    if (args.includes("--test")) selfTest(root);
    else {
      const result = run(root);
      if (args.includes("--json")) console.log(JSON.stringify(result));
      else {
        for (const line of result.problems) console.error(`FAIL: ${line}`);
        console.log(result.note);
      }
      if (!result.ok) process.exitCode = 1;
    }
  } catch (error) {
    console.error(`check-environment-plate: ${error.message}`);
    process.exitCode = 1;
  }
}

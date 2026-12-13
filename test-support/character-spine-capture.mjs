/**
 * character-spine-capture.mjs: records what the eight character-spine functions return on fixed inputs.
 *
 * What this is: a test helper. It copies character-spine.mjs, its schema, config and two registries to a temp folder,
 *   adds exports for three inner functions, and runs fixed inputs through all eight functions.
 * Why it exists: Block D must prove the character spine still behaves as it did at the baseline. Same inputs and
 *   same output is that proof; a byte diff in the output is a behavior change.
 * How to use it: await captureCharacterSpine({ script, schema, registries }) with file text, or
 *   captureFromRoot(root). Nothing is written inside the repo.
 * Next step: if a change to character-spine.mjs is meant, regenerate the golden file and say why in the commit.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const REGISTRIES = ["character-registry.json", "examples/character-spine/character-registry.json"];
const SCHEMA = "character-registry.v2.schema.json";

/** Text in, JSON text out. script, schema, config and each registry are file contents, not paths. */
export async function captureCharacterSpine({ script, schema, config, registries }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cs-capture-"));
  try {
    fs.mkdirSync(path.join(dir, "scripts"));
    fs.mkdirSync(path.join(dir, "schemas"));
    fs.writeFileSync(path.join(dir, "schemas", SCHEMA), schema);
    fs.writeFileSync(path.join(dir, "scripts", SCHEMA), schema);
    fs.writeFileSync(path.join(dir, "scripts", "character-spine.config.json"), config);
    const probe = path.join(dir, "scripts", "character-spine.mjs");
    fs.writeFileSync(probe, `${script}\nexport { evaluateAbsencePredicate as __eap, proportionContract as __pc, resolvePromptTokens as __rpt };\n`);
    const m = await import(`${pathToFileURL(probe).href}?t=${Date.now()}`);
    const root = dir;
    const parsed = registries.map((text) => JSON.parse(text));
    const out = {};
    const safe = (fn) => { try { return { ok: fn() }; } catch (e) { return { threw: String(e.message).split(root).join("<root>") }; } };
    const topologies = [{}, { shoulder: "exposed" }, { shoulder: "covered", elbow: "exposed", wrist: "covered", knee: "exposed" }, { knee: "covered", elbow: "covered" }];
    out.garmentTopologyConstraints = topologies.map((t) => safe(() => m.garmentTopologyConstraints(t)));
    const states = [null, {}, { seated: true }, { location: "home", time_of_day: "night", hands_free: false }, { activity: "swimming", age: 12 }];
    out.evaluateAbsencePredicate = [];
    out.isDevicePresent = [];
    out.filterSpineForContext = [];
    out.referencePrompt = [];
    out.renderSheet = [];
    out.proportionContract = [];
    out.resolvePromptTokens = [];
    const rules = [
      { field: "seated", op: "eq", value: true }, { field: "location", op: "in", value: ["home", "work"] }, { field: "age", op: "lt", value: 10 },
      { any: [{ field: "seated", op: "eq", value: true }, { field: "activity", op: "eq", value: "swimming" }] }, "when swimming", null,
    ];
    for (const rule of rules) for (const s of states) { const w = []; out.evaluateAbsencePredicate.push({ r: safe(() => m.__eap(rule, s, w)), w }); }
    for (const registry of parsed) for (const [id, entry] of Object.entries(registry.characters)) {
      const spine = entry.spine || entry;
      for (const device of (spine.devices || [])) for (const s of states) out.isDevicePresent.push({ id, r: safe(() => m.isDevicePresent(device, s, { warnings: [] })) });
      for (const age of [null, 8, 30, 70]) for (const s of states) { const w = []; out.filterSpineForContext.push({ id, age, r: safe(() => m.filterSpineForContext(spine, { age, sceneState: s, warnings: w })), w }); }
      for (const layer of ["base", "outfit"]) for (const view of ["front", "side", "back", "three-quarter"]) for (const sheet of [undefined, "lineup", "turnaround"]) out.referencePrompt.push({ id, layer, view, sheet, r: safe(() => m.referencePrompt(entry, { layer, view, sheet, registry })) });
      for (const asOf of [undefined, "2020-01-01", "year 1990"]) out.referencePrompt.push({ id, asOf, r: safe(() => m.referencePrompt(entry, { asOf, sceneState: { seated: true }, registry, warnings: [] })) });
      out.renderSheet.push({ id, r: safe(() => m.renderSheet(entry, { id, asOf: "2020-01-01", registry })) });
      if (spine.body) for (const sheet of [undefined, "lineup"]) for (const view of ["front", "side"]) out.proportionContract.push({ id, r: safe(() => m.__pc(spine.body, { sheet, view, spine })) });
    }
    for (const registry of parsed) for (const t of ["{{jordan-lee}} holds {{brass-key}}", "no tokens", "{{unknown-id}} waits", "{{ jordan-lee }}", "{{ida-north}} stands"]) out.resolvePromptTokens.push(safe(() => m.__rpt(t, registry)));
    return JSON.stringify(out, null, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Reads the current files under root and captures them. */
export function captureFromRoot(root) {
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
  return captureCharacterSpine({ script: read("scripts/character-spine.mjs"), schema: read(`schemas/${SCHEMA}`), config: read("scripts/character-spine.config.json"), registries: REGISTRIES.map(read) });
}

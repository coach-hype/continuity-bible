/**
 * What this is: the viewer's vocabulary: every status, kind, view and name it uses, read from the one file that owns each.
 * Why it exists: the viewer must never keep its own copy of an engine word. If the engine drops a word, this stops and says so.
 * How to use it: import { VOCAB }. The main process also sends it to the window with the story.
 * Next step: to add a word, add it to the schema first, then give it a label in viewer.config.json.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJson, resolveSchema } from "../../../scripts/lib.mjs";
import { VERDICTS } from "../../../scripts/story-records.mjs";

const VIEWER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** The engine's folder. The packed app keeps the same folders as the repo, so this is right in both. */
export const ENGINE = path.resolve(VIEWER, "../..");

/** Stop when the config names a word its schema does not have, or leaves out one it must have. */
export function sameWords(name, used, owned, { all = false } = {}) {
  const extra = used.filter((w) => !owned.includes(w)), missing = all ? owned.filter((w) => !used.includes(w)) : [];
  if (extra.length || missing.length) throw new Error(`viewer.config.json: "${name}" does not match its schema. Why: ${[extra.length && `the schema has no ${extra.join(", ")}`, missing.length && `the config leaves out ${missing.join(", ")}`].filter(Boolean).join("; ")}. Fix: correct "${name}" in apps/viewer/viewer.config.json.`);
}

export function buildVocabulary(config = readJson(path.join(VIEWER, "viewer.config.json"))) {
  const defs = readJson(resolveSchema("character-registry.v2.schema.json")).$defs;
  const views = defs.view.enum, kinds = defs.identity.properties.kind.enum;
  sameWords("verdicts", Object.keys(config.verdicts), VERDICTS, { all: true });
  sameWords("dial", Object.keys(config.dial), views, { all: true });
  sameWords("kinds", Object.keys(config.kinds), kinds);
  const kindWith = (flag) => Object.keys(config.kinds).find((k) => config.kinds[k][flag]);
  const statusWith = (flag) => Object.keys(config.other_statuses).find((k) => config.other_statuses[k][flag]);
  const css = fs.readFileSync(path.join(VIEWER, "ui/style.css"), "utf8");
  return {
    ...config,
    product: readJson(path.join(ENGINE, "product.json")),
    statuses: { ...config.verdicts, ...config.other_statuses },
    recorded: [...Object.keys(config.verdicts), ...Object.keys(config.other_statuses).filter((k) => config.other_statuses[k].from_record)],
    views: Object.fromEntries(config.tabs.map((tab) => [tab.role, tab.id])),
    default_kind: kindWith("default"),
    wardrobe_kind: kindWith("from_wardrobe"),
    changed_status: statusWith("when_changed"),
    default_status: statusWith("default_status"),
    // The schema lists the views turning to the character's left. The dial turns the other way.
    angles: [views[0], ...views.slice(1).reverse()],
    table_colour: /--table:\s*([^;]+);/.exec(css)[1],
  };
}
export const VOCAB = buildVocabulary();

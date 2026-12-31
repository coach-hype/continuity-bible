/**
 * What this is: the story loader. It reads the story's layout file and the files it names, and returns one plain object the viewer draws.
 * Why it exists: the window must show what the files say, and say so when a fact is missing. It never fills a gap.
 * How to use it: import { loadStory } and pass the folder that holds the layout file. It only reads.
 * Next step: to show a new record, read it here, add it to the returned object, then draw it in ui/app.js.
 */
import fs from "node:fs";
import path from "node:path";
import { LAYOUT_DEFAULTS, bareHash as bare, hashFile } from "../../../scripts/story-records.mjs";
import { VOCAB } from "./vocabulary.mjs";

export const LAYOUT_NAME = VOCAB.product.layout_file;
const isBlank = (word) => VOCAB.blank_words.includes(word);

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const hashes = new Map();

/** A file's sha256. Kept until its size or time changes, so a reload stays quick. */
function hashOf(file) {
  const s = fs.statSync(file), key = `${s.size}:${s.mtimeMs}`, old = hashes.get(file);
  if (old?.key === key) return old.hash;
  const hash = bare(hashFile(file));
  hashes.set(file, { key, hash });
  return hash;
}

export class StoryError extends Error {
  constructor(file, why, fix) { super(`${file}: ${why}`); Object.assign(this, { file, why, fix }); }
}

/** Find the picture files a scene's art field names, whatever its shape: a name, a list, or groups of names. */
const artNames = (art) => (typeof art === "string" ? [art] : Array.isArray(art) ? art.flatMap(artNames) : isObject(art) ? Object.values(art).flatMap(artNames) : []);

export function loadStory(folder) {
  const layoutFile = path.join(folder, LAYOUT_NAME);
  if (!fs.existsSync(layoutFile)) throw new StoryError(LAYOUT_NAME, "this folder has no story file", `Fix: pick the folder that holds ${LAYOUT_NAME}.`);
  const base = fs.realpathSync(folder);
  const readFile = (file, shown) => {
    let text;
    try { text = fs.readFileSync(file, "utf8"); } catch { throw new StoryError(shown, "the file is missing", `Fix: put ${shown} back, or correct its path in ${LAYOUT_NAME}.`); }
    try { return JSON.parse(text); } catch (e) {
      const at = Number(/position (\d+)/.exec(e.message)?.[1]);
      const line = Number.isFinite(at) ? ` on line ${text.slice(0, at).split("\n").length}` : "";
      throw new StoryError(shown, `the JSON is broken${line}`, "Fix: correct that line. The view updates by itself.");
    }
  };
  const L = readFile(layoutFile, LAYOUT_NAME);
  const root = fs.realpathSync(path.resolve(base, L.root || LAYOUT_DEFAULTS.root));
  const inside = (p) => { const r = path.relative(root, p); return r !== "" && !r.startsWith("..") && !path.isAbsolute(r); };
  const at = (rel) => { const p = path.resolve(root, rel); if (!inside(p)) throw new StoryError(LAYOUT_NAME, `"${rel}" leaves the story folder`, "Fix: use a path inside the folder."); return p; };
  const need = (rel) => readFile(at(rel), rel);
  const maybe = (rel) => (rel ? need(rel) : null);
  const folderOf = (rel) => {
    if (!rel) return [];
    if (!fs.existsSync(at(rel))) throw new StoryError(rel, "the folder is missing", `Fix: put it back, or correct its path in ${LAYOUT_NAME}.`);
    return fs.readdirSync(at(rel)).filter((n) => n.endsWith(".json")).sort().map((n) => ({ id: n.slice(0, -5), ...need(path.posix.join(rel, n)) }));
  };
  if (!L.scenes?.file || !L.registry) throw new StoryError(LAYOUT_NAME, "it names no scenes or no registry", 'Fix: add "scenes" and "registry".');

  const key = L.scenes.key || LAYOUT_DEFAULTS.scenes_key, sceneFile = need(L.scenes.file), records = sceneFile[key];
  if (!isObject(records)) throw new StoryError(L.scenes.file, `it has no "${key}" map`, "Fix: put the scene records under that key.");
  const registry = need(L.registry).characters || {};
  const cards = maybe(L.cards) || {}, wardrobe = maybe(L.wardrobe) || {}, setting = maybe(L.setting);
  const book = L.provenance && fs.existsSync(at(L.provenance)) ? need(L.provenance).records || {} : {};
  const props = { ...(wardrobe.props || {}) };
  for (const c of Object.values(wardrobe.characters || {})) for (const p of c.props || []) props[p.item_id] = { name: p.name, look: p.prompt_tokens, meaning: p.meaning, never: [p.negative_tokens || []].flat() };
  const editions = folderOf(L.editions), places = folderOf(L.places);

  const entry = (id) => registry[id];
  const nameOf = (id) => entry(id)?.identity?.name || entry(id)?.name || id;
  const words = (text) => String(text ?? "").replace(/\{\{([a-z0-9-]+)(?::([a-z_]+))?\}\}/g, (_, id, form) => {
    const e = entry(id), who = e?.identity || e || {};
    return (form && (who.forms?.[form] || who.pronouns?.[form])) || nameOf(id);
  });
  const idOf = (token) => /^\{\{([a-z0-9-]+)/.exec(token)?.[1] || token;
  const deep = (v) => (typeof v === "string" ? words(v) : Array.isArray(v) ? v.map(deep) : isObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v);

  const files = new Set(), checks = [];
  const flag = (level, kind, title, where, why, fix, go) => checks.push({ level, kind, title, where, why, fix, go });
  /** One picture as the window needs it. Only pictures listed here can be loaded by the window. */
  const picture = (rel, approved) => {
    const abs = path.resolve(root, rel), there = inside(abs) && fs.existsSync(abs) && inside(fs.realpathSync(abs));
    const hash = there ? hashOf(abs) : null;
    if (there) files.add(rel);
    return { file: rel, there, hash, changed: Boolean(there && approved && bare(approved) !== hash) };
  };

  const master = L.art?.groups?.[0]?.master || LAYOUT_DEFAULTS.art_name;
  const order = [...new Set([...(editions[0]?.order || []), ...Object.keys(records)])].filter((s) => records[s]);
  const bySlot = {};
  for (const r of Object.values(book)) (bySlot[r.slot] ||= []).push(r);

  const scenes = order.map((slug, i) => {
    const s = records[slug], go = { view: VOCAB.views.viewStory, id: slug }, title = words(s.title || slug);
    const listed = artNames(s.art).map((n) => master.replace(LAYOUT_DEFAULTS.art_name, n));
    const all = [...new Set([...listed, ...(bySlot[slug] || []).map((r) => r.file)])];
    const pictures = all.map((rel) => {
      const r = Object.values(book).find((x) => x.file === rel), p = picture(rel, r?.sha256);
      const status = p.changed ? VOCAB.changed_status : VOCAB.recorded.includes(r?.source) ? r.source : VOCAB.default_status;
      if (!p.there) flag("break", "picture", "A picture is missing", title, `${rel} is named by this scene, but the file is not there.`, `Put ${rel} back, or take it out of the scene.`, go);
      else if (p.changed) flag("break", "picture", "A picture changed after it was recorded", title, `${rel} no longer matches its record, so any approval is void.`, `Put the old ${rel} back. Save the new picture under a new name and record that one.`, go);
      return { ...p, status, recorded: Boolean(r), current: listed.includes(rel), prompt: words(r?.prompt && !isBlank(r.prompt) ? r.prompt : ""), tool: r?.tool, model: r?.model, maker: r?.maker, verdict: r?.verdict || null };
    });
    if (!all.length) flag("gap", "picture", "No picture yet", title, "This scene names no picture.", `Make a picture for scene "${slug}" and record it with node scripts/mutate.mjs add-picture.`, go);
    const cast = (s.characters || []).map(idOf), held = (s.props || []).map(idOf);
    const day = s.story_day || s.header?.story_day || null, place = s.place || s.location || s.header?.place || null;
    for (const id of [...cast, ...held]) if (!entry(id) && !props[id]) flag("break", "cast", `"${id}" is not in the registry`, title, "The scene names someone or something with no record, so nothing says how it looks.", `Add "${id}" to ${L.registry}, or correct the name in scene "${slug}".`, go);
    if (!day) flag("gap", "day", "No story day", title, "Without a day, clothes cannot be checked.", `Add "story_day" to scene "${slug}" in ${L.scenes.file}.`, go);
    if (!place) flag("gap", "place", "No place", title, "The scene does not say where it happens, so the room cannot be checked.", `Add "place" to scene "${slug}" in ${L.scenes.file}. Use an id from ${L.places || "the places folder"}.`, go);
    else if (L.places && !places.some((p) => p.id === place)) flag("break", "place", `"${place}" has no place file`, title, "The scene names a place with no record.", `Add ${L.places}/${place}.json, or correct the id in scene "${slug}".`, go);
    const people = cast.map((id) => {
      const card = day ? cards.cards?.[id]?.[day] : null, w = card?.wardrobe;
      if (day && !card && entry(id) && L.cards) flag("gap", "clothes", `No clothes set for ${nameOf(id)}`, title, `Nothing says what ${nameOf(id)} wears on this day.`, `Add cards.${id}.${day} to ${L.cards}.`, go);
      return { id, name: nameOf(id), known: Boolean(entry(id)), wears: w ? words(typeof w === "string" ? w : Object.values(w).filter((x) => !isBlank(x)).join(", ")) : null };
    });
    return {
      slug, n: i + 1, title, part: words(s.part), day, dayLabel: day ? words(cards.story_days?.[day]?.label || day) : null, time: words(s.time), place, placeName: place ? words(places.find((p) => p.id === place)?.name || place) : null,
      people, props: held.map((id) => ({ id, name: nameOf(id) === id ? words(props[id]?.name || id) : nameOf(id) })),
      paragraphs: (s.paragraphs || []).map(words), dialogue: (s.dialogue || []).map((d) => ({ who: words(d.speaker), text: words(d.text || d.line) })), note: words(s.margin_note), about: words(s.picture), pictures,
    };
  });

  const cast = [], things = [];
  for (const [id, e] of Object.entries(registry)) {
    const who = e.identity || e, kind = who.kind || VOCAB.default_kind, rule = VOCAB.kinds[kind], sp = e.spine || {}, pack = sp.reference_pack || {};
    const inScenes = scenes.filter((s) => s.dialogue.some((d) => d.who === nameOf(id)) || s.people.some((p) => p.id === id) || s.props.some((p) => p.id === id)).map((s) => s.slug);
    const go = { view: VOCAB.views.viewCast, id };
    const ref = (r, label) => {
      if (!r?.image) return null;
      const p = picture(r.image, r.sha256);
      if (!p.there) flag("break", "picture", "A reference picture is missing", nameOf(id), `${r.image} (${label}) is not there.`, `Put ${r.image} back.`, go);
      else if (p.changed) flag("break", "picture", "A reference picture changed", nameOf(id), `${r.image} (${label}) no longer matches its approval.`, `Put the approved ${r.image} back.`, go);
      return { ...p, label, status: p.changed ? VOCAB.changed_status : r.status || VOCAB.default_status };
    };
    const turns = Object.entries(pack.turnarounds || {}).map(([look, set]) => ({ look, angles: VOCAB.angles.map((a) => ({ angle: a, ...(ref(set[a], `${look} ${a}`) || { empty: true }) })) }));
    const faces = Object.entries(pack.expressions || {}).map(([k, r]) => ref(r, k)).filter(Boolean);
    const hands = ref(pack.hands, "hands");
    if (rule?.needs_turnaround && inScenes.length && !turns.length) flag("gap", "turnaround", `No turnaround for ${nameOf(id)}`, nameOf(id), "There is no reference picture to match against.", `Make a front view of ${id} first, then the other angles.`, go);
    for (const t of turns) { const empty = t.angles.filter((a) => a.empty).map((a) => a.angle.replaceAll("_", " ")); if (empty.length) flag("gap", "turnaround", `${nameOf(id)}: ${empty.length} empty ${empty.length === 1 ? "angle" : "angles"} in "${t.look}"`, nameOf(id), `${t.look[0].toUpperCase()}${t.look.slice(1)} look is missing ${empty.join(" and ")}.`, `Make the ${empty.join(" and ")} view of ${id} in the "${t.look}" look.`, go); }
    const row = {
      id, name: nameOf(id), kind, role: words(who.role || e.role), scenes: inScenes, turns, faces, hands,
      look: deep([sp.body?.face, sp.body?.hair, sp.body?.skin, sp.body?.build].flat().filter(Boolean)).concat(sp.body ? [] : [words(who.forms?.look || "")].filter(Boolean)), never: deep(sp.never || e.negative_tokens || []),
      outfits: (sp.wardrobe || []).map((w) => ({ name: words(w.name || w.id), layers: deep(w.layers || []), colours: (w.palette_hex || []).filter((h) => /^#[0-9a-f]{3,8}$/i.test(h)) })),
      days: Object.entries(cards.cards?.[id] || {}).map(([d, c]) => ({ day: words(cards.story_days?.[d]?.label || d), wears: words(typeof c.wardrobe === "string" ? c.wardrobe : Object.values(c.wardrobe || {}).join(", ")) })),
    };
    const castList = VOCAB.kinds[VOCAB.default_kind].list, thingsList = VOCAB.kinds[VOCAB.wardrobe_kind].list;
    if (rule?.list === castList) cast.push(row);
    else if (rule?.list === thingsList) things.push({ ...row, look: row.look.length ? row.look : [], meaning: "" });
  }
  for (const [id, p] of Object.entries(props)) {
    const old = things.find((t) => t.id === id), extra = { look: [words(p.look)].filter(Boolean), meaning: words(p.meaning), never: deep(p.never || []) };
    if (old) Object.assign(old, extra);
    else things.push({ id, name: words(p.name || id), kind: VOCAB.wardrobe_kind, scenes: scenes.filter((s) => s.props.some((x) => x.id === id)).map((s) => s.slug), ...extra });
  }
  cast.sort((a, b) => b.scenes.length - a.scenes.length);
  things.sort((a, b) => b.scenes.length - a.scenes.length);
  if (!setting) flag("gap", "period", "No time period set", "Whole story", "Nothing stops a picture from showing the wrong decade.", `Add a setting.json with the years and a "never" list, and name it in ${LAYOUT_NAME}.`, { view: VOCAB.views.viewWorld });

  const credit = L.credit && /^https:\/\//.test(L.credit.url || "") ? { line: L.credit.line, url: L.credit.url } : null;
  return {
    folder: base, root, title: words(sceneFile.title || editions[0]?.title || L.story), credit, canJudge: Boolean(L.provenance), scenes, cast, things,
    places: places.map((p) => { const f = p.fields || p; return { id: p.id, name: words(f.name || p.id), look: words(f.look || f.description || ""), city: words(f.city), views: deep(f.views || {}), scenes: scenes.filter((s) => s.place === p.id).map((s) => s.slug) }; }),
    setting: setting ? deep(setting) : null, checks: checks.sort((a, b) => (a.level === b.level ? 0 : a.level === "break" ? -1 : 1)), files: [...files],
  };
}

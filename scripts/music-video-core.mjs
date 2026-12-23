/**
 * music-video-core.mjs: the music video maker's rules, with no files, no network and no AI.
 *
 * What this is: every step of the music video flow as plain functions. It reads timed lyrics, builds the voice map
 *   (who you hear on each word), plans shots, decides what each mouth does, builds the shot sheet, and writes the
 *   shot list and the prompts. The maker page (scripts/music-video-maker.mjs page) and the command line
 *   (scripts/music-video-maker.mjs build or check) both run this same file, so the page and the script never disagree.
 * Why it exists: the flow has to repeat for any song, cast and story, by anyone, with any picture or video maker.
 *   Plain functions do the same thing every time. No language model decides anything here.
 * How to use it: import it in Node or paste it into a page. It imports nothing, so it runs in both. Data that lives in
 *   its own file (vocal guard lines, shot list profile fields) is passed in, never typed here.
 * Next step: read docs/2-how-to/HOW-TO-MAKE-A-MUSIC-VIDEO-SHOT-LIST.md.
 *
 * Terms, each with its concept page in the continuity bible:
 *   one home for each fact (no hard coding): docs/4-explanation/concepts/ONE-HOME-FOR-EACH-FACT.md
 */

export const CORE_VERSION = 1;

/** Colors for singers, in order. Easy to tell apart and readable on white. */
export const COLORS = ["#2463c9", "#c2307a", "#a86a00", "#3f7d5a", "#7a4cc2", "#b4441f", "#0f7c8c", "#5c6b00"];
export const EVERYONE_ID = "everyone";

/** Song parts a child can tap. Each is a section kind in schemas/voice-map.v1.schema.json. */
export const PART_CHOICES = [
  { kind: "intro", label: "Intro" },
  { kind: "verse", label: "Verse" },
  { kind: "pre-chorus", label: "Pre-chorus" },
  { kind: "chorus", label: "Chorus" },
  { kind: "bridge", label: "Bridge" },
  { kind: "instrumental", label: "Music only" },
  { kind: "outro", label: "Outro" },
];

/** Shot sizes in plain words, each with the lens a shot list writes for it. size is a shot-size term. */
export const SIZE_CHOICES = [
  { size: "extreme-wide-shot", label: "Very far, the whole place", lens: 18 },
  { size: "wide-shot", label: "Far, whole body and place", lens: 24 },
  { size: "medium-wide-shot", label: "Knees up", lens: 35 },
  { size: "medium-shot", label: "Waist up", lens: 50 },
  { size: "medium-close-up", label: "Chest up", lens: 50 },
  { size: "close-up", label: "Face", lens: 85 },
  { size: "extreme-close-up", label: "Eyes or lips only", lens: 100 },
  { size: "two-shot", label: "Two people together", lens: 35 },
  { size: "over-the-shoulder", label: "Over a shoulder", lens: 50 },
  { size: "insert", label: "A thing up close, like hands or a cup", lens: 100 },
  { size: "point-of-view", label: "What a person sees", lens: 28 },
];

/** Camera height in plain words. elevation_deg: down is minus (schemas/shot-sheet.v2.schema.json). */
export const ANGLE_CHOICES = [
  { id: "eye", label: "Eye level", elevation_deg: 0 },
  { id: "down", label: "Looking down at them", elevation_deg: -20 },
  { id: "up", label: "Looking up at them", elevation_deg: 15 },
  { id: "top", label: "Straight down from the sky", elevation_deg: -90 },
];

/** Camera moves in plain words. Each move is a camera_move value in the shot sheet schema. */
export const MOVE_CHOICES = [
  { move: "static", label: "Camera stays still" },
  { move: "push-in", label: "Camera moves closer" },
  { move: "pull-out", label: "Camera moves away" },
  { move: "drift", label: "Camera floats a little" },
  { move: "pan", label: "Camera turns side to side" },
  { move: "truck", label: "Camera slides along beside them" },
  { move: "orbit", label: "Camera circles around them" },
  { move: "crane", label: "Camera rises up high" },
  { move: "handheld", label: "Camera is held in a hand" },
  { move: "aerial", label: "Camera flies, like a drone" },
];

/** Light in plain words. Each regime is a lighting.regime value in the shot sheet schema. */
export const LIGHT_CHOICES = [
  { regime: "day-hard", label: "Sunny day" },
  { regime: "day-soft", label: "Bright day, soft shadows" },
  { regime: "overcast", label: "Cloudy day" },
  { regime: "golden-hour", label: "Sunset glow" },
  { regime: "blue-hour", label: "Just after sunset, blue sky" },
  { regime: "night-moonlight", label: "Night, moonlight" },
  { regime: "night-practical", label: "Night, street lights or signs" },
  { regime: "interior-practical", label: "Inside, lamps on" },
  { regime: "mixed", label: "Mixed light" },
];

export const LIGHT_FROM = ["frame left", "frame right", "in front of them", "behind them", "above them"];

export const MOUTH_WORDS = {
  sings: "sings (lips move with the song)",
  closed: "lips closed",
  free: "mouth moves only for the action",
  unseen: "no face in the picture",
};

const round = (n) => Math.round(n * 100) / 100;

/** A name as an id: lower case, letters and numbers, dashes between. "Ana Diaz" becomes ana-diaz. */
export function slug(name) {
  const s = String(name || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s || "x";
}

/** A time as seconds. Reads 75, 75.5, 1:15, 1:15.5, 01:01:15,500 and [01:15.50]. Returns NaN when it cannot. */
export function parseTime(raw) {
  const t = String(raw ?? "").trim().replace(/^\[|\]$/g, "").replace(",", ".");
  if (!t) return NaN;
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const parts = t.split(":");
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => /^\d+(\.\d+)?$/.test(p))) return NaN;
  return parts.reduce((total, p) => total * 60 + Number(p), 0);
}

/** A time for people: 75.5 becomes 1:15.5. */
export function clock(s) {
  if (!Number.isFinite(s)) return "?";
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const sec = rest.toFixed(1).padStart(4, "0");
  return `${m}:${sec}`;
}

const TIME = String.raw`(?:\d+:)?\d+:\d+(?:[.,]\d+)?|\d+(?:\.\d+)?`;

/**
 * Timed lyrics as lines. Reads LRC ([0:12.5] words), SRT or VTT subtitles, CSV or tab rows (start, end, words or
 * start, words) and plain lines (0:12 words, or 0:12-0:15 words). A line with a time and no words marks where the
 * line above it ends. Returns { lines: [{ start_s, end_s, text }], skipped: [the lines it could not read] }.
 */
export function parseTimedLyrics(text, { duration_s } = {}) {
  const src = String(text || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const rows = [];
  const skipped = [];
  if (/-->/.test(src)) {
    for (const block of src.split(/\n\s*\n/)) {
      const ls = block.split("\n").map((l) => l.trim()).filter(Boolean);
      const at = ls.findIndex((l) => l.includes("-->"));
      if (at < 0) { if (ls.length && !/^WEBVTT/i.test(ls[0]) && !/^\d+$/.test(ls[0])) skipped.push(ls.join(" ")); continue; }
      const [a, b] = ls[at].split("-->").map((x) => parseTime(x.trim().split(/\s+/)[0]));
      const words = ls.slice(at + 1).join(" ").replace(/<[^>]+>/g, "").trim();
      if (Number.isFinite(a) && Number.isFinite(b) && words) rows.push({ start_s: a, end_s: b, text: words });
      else if (words) skipped.push(ls.join(" "));
    }
  } else {
    for (const rawLine of src.split("\n")) {
      const line = rawLine.trim();
      if (!line) continue;
      const lrc = [...line.matchAll(/\[(\d+:\d+(?:[.:]\d+)?)\]/g)];
      if (lrc.length) {
        const words = line.replace(/\[[^\]]*\]/g, "").replace(/<[^>]+>/g, "").trim();
        for (const m of lrc) {
          const t = m[1].split(":");
          rows.push({ start_s: parseTime(t.length === 3 ? `${t[0]}:${t[1]}.${t[2]}` : m[1]), end_s: NaN, text: words });
        }
        continue;
      }
      if (/^\[[a-z]+:/i.test(line)) continue;
      const cells = line.includes("\t") ? line.split("\t") : line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
      const unq = (c) => c.trim().replace(/^"|"$/g, "").replace(/""/g, '"');
      if (cells.length >= 3 && Number.isFinite(parseTime(cells[0])) && Number.isFinite(parseTime(cells[1]))) {
        rows.push({ start_s: parseTime(cells[0]), end_s: parseTime(cells[1]), text: unq(cells.slice(2).join(",")) });
        continue;
      }
      if (cells.length === 2 && Number.isFinite(parseTime(cells[0]))) { rows.push({ start_s: parseTime(cells[0]), end_s: NaN, text: unq(cells[1]) }); continue; }
      const m = line.match(new RegExp(String.raw`^(${TIME})\s*(?:(?:-|–|to)\s*(${TIME}))?\s+(.*)$`)) || line.match(new RegExp(String.raw`^(${TIME})$`));
      if (m && Number.isFinite(parseTime(m[1]))) { rows.push({ start_s: parseTime(m[1]), end_s: m[2] ? parseTime(m[2]) : NaN, text: (m[3] || "").trim() }); continue; }
      if (cells.length >= 2 && /start|time|begin/i.test(cells[0])) continue;
      skipped.push(line);
    }
  }
  rows.sort((a, b) => a.start_s - b.start_s);
  const lines = [];
  rows.forEach((r, i) => {
    const next = rows[i + 1];
    let end = Number.isFinite(r.end_s) ? r.end_s : next ? next.start_s : (duration_s || r.start_s + 4);
    if (!r.text) return;
    if (Number.isFinite(duration_s)) end = Math.min(end, duration_s);
    if (!(end > r.start_s)) end = r.start_s + 0.5;
    lines.push({ start_s: round(r.start_s), end_s: round(end), text: r.text.replace(/\s+/g, " ") });
  });
  return { lines, skipped };
}

/**
 * The cast as people and voices. people: [{ name, looks }]. Each person sings their own voice; with two or more people
 * there is also an Everyone voice for lines they sing together.
 */
export function castOf(people) {
  const seen = new Set();
  const cast = [];
  for (const p of people || []) {
    const name = String(p.name || "").trim();
    if (!name) continue;
    let id = slug(name);
    if (id === EVERYONE_ID) id = `${id}-1`;
    while (seen.has(id)) id = `${id}-2`;
    seen.add(id);
    cast.push({ id, name, looks: String(p.looks || "").trim(), token: `{{${id}}}`, color: COLORS[cast.length % COLORS.length] });
  }
  return cast;
}

export function voicesOf(cast) {
  const voices = {};
  for (const c of cast) voices[c.id] = { label: c.name, kind: "solo", performers: [c.token], color: c.color };
  if (cast.length > 1) voices[EVERYONE_ID] = { label: "Everyone", kind: "group", performers: cast.map((c) => c.token), color: "#555555" };
  return voices;
}

/** Song parts from the times a child tapped. marks: [{ kind, start_s }]. Fills an intro when the first mark is late. */
export function sectionsOf(marks, duration_s, lines = []) {
  let list = (marks || []).filter((m) => Number.isFinite(m.start_s) && m.start_s < duration_s).map((m) => ({ kind: m.kind, start_s: Math.max(0, m.start_s) })).sort((a, b) => a.start_s - b.start_s);
  if (!list.length) {
    const first = lines.length ? lines[0].start_s : 0;
    const last = lines.length ? lines[lines.length - 1].end_s : duration_s;
    if (first > 0.5) list.push({ kind: "intro", start_s: 0 });
    list.push({ kind: "verse", start_s: first > 0.5 ? first : 0 });
    if (duration_s - last > 0.5) list.push({ kind: "outro", start_s: last });
  }
  if (list[0].start_s > 0.5) list.unshift({ kind: "intro", start_s: 0 });
  else list[0].start_s = 0;
  list = list.filter((m, i) => i === 0 || m.start_s - list[i - 1].start_s > 0.05);
  const counts = {};
  return list.map((m, i) => {
    counts[m.kind] = (counts[m.kind] || 0) + 1;
    return { id: `${m.kind}-${counts[m.kind]}`, kind: m.kind, start_s: round(m.start_s), end_s: round(i + 1 < list.length ? list[i + 1].start_s : duration_s) };
  });
}

/**
 * The voice map (voice-map.v1). project: { song: { title, file, duration_s }, people, lines: [{ start_s, end_s, text,
 * voice, word_voices? }], parts }. A line's voice tags every word; word_voices overrides single words.
 */
export function buildVoiceMap(project) {
  const cast = castOf(project.people);
  const voices = voicesOf(cast);
  const duration = Number(project.song?.duration_s);
  const lines = (project.lines || []).map((l, i) => {
    const words = String(l.text).split(/\s+/).filter(Boolean);
    const base = voices[l.voice] ? l.voice : "";
    const word_voices = words.map((_, j) => {
      const w = l.word_voices?.[j];
      return w === undefined || w === null ? base : voices[w] ? w : "";
    });
    return { id: String(i + 1), start_s: round(l.start_s), end_s: round(l.end_s), words, word_voices };
  });
  const song = { duration_s: round(duration) };
  if (project.song?.file) song.audio_ref = project.song.file;
  song.note = `${project.song?.title ? `${project.song.title}. ` : ""}Every time is seconds from the first sample of this one sound file. Made with the music video maker.`;
  return { schema: "voice-map.v1", song, voices, sections: sectionsOf(project.parts, duration, lines), lines };
}

/** Rough time of each word: the line's time split evenly across its words. */
export function wordTimes(line) {
  const n = line.words.length;
  const step = (line.end_s - line.start_s) / n;
  return line.words.map((w, i) => ({ word: w, voice: line.word_voices[i] || "", start_s: line.start_s + i * step, end_s: line.start_s + (i + 1) * step, line: line.id }));
}

/** The voices heard between two song times, with counts, plus the words nobody has tagged yet. */
export function heardBetween(map, inS, outS) {
  const voices = {};
  let untagged = 0;
  for (const line of map.lines || []) {
    if (line.end_s <= inS || line.start_s >= outS) continue;
    for (const w of wordTimes(line)) {
      const overlap = Math.min(w.end_s, outS) - Math.max(w.start_s, inS);
      if (overlap <= 0) continue;
      if (!w.voice) untagged += 1;
      else voices[w.voice] = (voices[w.voice] || 0) + 1;
    }
  }
  return { voices, untagged };
}

/** The words heard in a shot, as one string. */
export function wordsBetween(map, inS, outS) {
  const out = [];
  for (const line of map.lines || []) for (const w of wordTimes(line)) if (Math.min(w.end_s, outS) - Math.max(w.start_s, inS) > 0) out.push(w.word);
  return out.join(" ");
}

/**
 * What the mouths do in one shot. The rule: if someone on screen owns a voice you hear, the one heard most sings it,
 * and the clip is made silent with a lip-sync pass after. Otherwise lips stay closed (or no face is seen), and the
 * maker gets no sound. override "closed" or "free" keeps the singer's lips still or lets the mouth move for the action.
 */
export function mouthFor(map, { in_s, out_s, on_screen = [], override = "auto" }) {
  const tokens = on_screen.map((id) => `{{${id}}}`);
  const heard = heardBetween(map, in_s, out_s).voices;
  const ranked = Object.entries(heard).sort((a, b) => b[1] - a[1]);
  if (override === "auto" || !override) {
    for (const [voice] of ranked) {
      const owners = map.voices[voice]?.performers || [];
      const singer = tokens.find((t) => owners.includes(t));
      if (singer) return { mouth: "sings", performer: singer, voice, generator_audio: "none", sync_pass: "after" };
    }
  }
  if (!tokens.length) return { mouth: "unseen", generator_audio: "none", sync_pass: "none" };
  return { mouth: override === "free" ? "free" : "closed", generator_audio: "none", sync_pass: "none" };
}

/** The song part a time falls in. */
export function partAt(map, t) {
  return (map.sections || []).find((s) => t >= s.start_s && t < s.end_s) || (map.sections || [])[map.sections.length - 1] || null;
}

/**
 * A first shot plan: one shot per sung line, a mood shot for each gap with no singing, and no shot longer than
 * max_s seconds (most video makers make short clips). The singer of each line is on screen. Edit it after.
 */
export function planShots(map, { places = [], max_s = 8 } = {}) {
  const duration = map.song.duration_s;
  const spans = [];
  const lines = map.lines || [];
  let at = 0;
  lines.forEach((l, i) => {
    const next = lines[i + 1];
    const start = Math.max(at, l.start_s);
    if (start - at >= 1) spans.push({ in_s: at, out_s: start, line: null });
    else if (spans.length && start > at) spans[spans.length - 1].out_s = start;
    const nextStart = next ? next.start_s : duration;
    const end = nextStart - l.end_s >= 2 ? Math.min(nextStart, l.end_s + 0.5) : nextStart;
    spans.push({ in_s: spans.length ? Math.max(start, spans[spans.length - 1].out_s) : 0, out_s: end, line: l });
    at = end;
  });
  if (duration - at >= 0.5 || !spans.length) spans.push({ in_s: at, out_s: duration, line: null });
  else spans[spans.length - 1].out_s = duration;
  const shots = [];
  for (const sp of spans) {
    const parts = Math.max(1, Math.ceil((sp.out_s - sp.in_s) / max_s - 1e-9));
    const step = (sp.out_s - sp.in_s) / parts;
    for (let k = 0; k < parts; k++) {
      const in_s = round(sp.in_s + k * step);
      const out_s = round(k === parts - 1 ? sp.out_s : sp.in_s + (k + 1) * step);
      if (!(out_s > in_s)) continue;
      const heard = heardBetween(map, in_s, out_s).voices;
      const top = Object.entries(heard).sort((a, b) => b[1] - a[1])[0];
      const on_screen = top ? (map.voices[top[0]]?.performers || []).map((t) => t.slice(2, -2)) : [];
      const part = partAt(map, (in_s + out_s) / 2);
      const partIndex = Math.max(0, (map.sections || []).indexOf(part));
      const n = shots.length;
      const size = !on_screen.length ? (n === 0 ? "extreme-wide-shot" : "wide-shot") : on_screen.length > 1 ? (on_screen.length === 2 ? "two-shot" : "medium-wide-shot") : part?.kind === "chorus" ? ["close-up", "medium-shot"][n % 2] : ["medium-close-up", "medium-shot", "close-up"][n % 3];
      shots.push({
        in_s,
        out_s,
        on_screen,
        size,
        angle: "eye",
        move: !on_screen.length ? "drift" : ["static", "push-in", "static", "drift"][n % 4],
        place: places.length ? places[partIndex % places.length].id : "",
        action: "",
        mouth: "auto",
      });
    }
  }
  return shots;
}

/** One place as a scene name and light, from the child's choices. */
export function placesOf(rawPlaces) {
  const seen = new Set();
  return (rawPlaces || []).filter((p) => String(p.name || "").trim()).map((p) => {
    let id = slug(p.name);
    while (seen.has(id)) id = `${id}-2`;
    seen.add(id);
    const light = LIGHT_CHOICES.find((l) => l.regime === p.light) || LIGHT_CHOICES[1];
    return { id, name: String(p.name).trim(), light: light.regime, from: LIGHT_FROM.includes(p.from) ? p.from : "frame left" };
  });
}

const nameOf = (cast, id) => cast.find((c) => c.id === id)?.name || id;
const list = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** The action line for a shot that the child left empty. */
export function defaultAction(shot, vocal, cast, place) {
  const names = shot.on_screen.map((id) => nameOf(cast, id));
  if (vocal.mouth === "sings") {
    const singer = nameOf(cast, vocal.performer.slice(2, -2));
    const others = names.filter((n) => n !== singer);
    return `${singer} sings to the camera${others.length ? `, while ${list(others)} ${others.length > 1 ? "listen" : "listens"}` : ""}`;
  }
  if (names.length && vocal.mouth === "free") return `${list(names)} ${names.length > 1 ? "move" : "moves"} through the scene`;
  if (names.length) return `${list(names)} ${names.length > 1 ? "listen" : "listens"} to the music, lips closed`;
  return `${place ? place.name : "the place"}, with nobody in the picture`;
}

/**
 * The shot sheet (shot-sheet.v2, music-video profile): one scene per place, every shot numbered in song order.
 * Fills every field the profile needs, so a child's empty box never fails the check.
 */
export function buildShotSheet(project, map = buildVoiceMap(project)) {
  const cast = castOf(project.people);
  const places = placesOf(project.places);
  const fallback = { id: "set", name: "the set", light: "day-soft", from: "frame left" };
  const scenes = {};
  const shots = [...(project.shots || [])].sort((a, b) => a.in_s - b.in_s);
  shots.forEach((s, i) => {
    const place = places.find((p) => p.id === s.place) || places[0] || fallback;
    if (!scenes[place.id]) scenes[place.id] = { location: place.name, lighting: { regime: place.light, key_direction: place.from }, shots: [] };
    const on_screen = (s.on_screen || []).filter((id) => cast.some((c) => c.id === id));
    const vocal = mouthFor(map, { in_s: s.in_s, out_s: s.out_s, on_screen, override: s.mouth });
    const size = SIZE_CHOICES.find((c) => c.size === s.size) || SIZE_CHOICES[3];
    const angle = ANGLE_CHOICES.find((a) => a.id === s.angle) || ANGLE_CHOICES[0];
    const move = MOVE_CHOICES.find((m) => m.move === s.move) || MOVE_CHOICES[0];
    const purpose = vocal.mouth === "sings" ? "performance" : on_screen.length ? "narrative" : "mood";
    const shot = {
      id: String(i + 1),
      purpose,
      size: size.size,
      camera: { elevation_deg: angle.elevation_deg, lens_equiv_mm: Number(s.lens) > 0 ? Number(s.lens) : size.lens, camera_move: move.move },
    };
    if (on_screen.length) shot.characters = on_screen.map((id) => `{{${id}}}`);
    shot.action = String(s.action || "").trim() || defaultAction({ on_screen }, vocal, cast, place);
    shot.vocal = { song_in_s: round(s.in_s), song_out_s: round(s.out_s), ...vocal };
    scenes[place.id].shots.push(shot);
  });
  return { profile: "music-video", scenes };
}

/** Every shot of a sheet in song order, with its scene. */
export function shotsInOrder(sheet) {
  return Object.entries(sheet.scenes || {}).flatMap(([scene, s]) => (s.shots || []).map((shot) => ({ scene, sceneData: s, shot })))
    .sort((a, b) => (a.shot.vocal?.song_in_s ?? 0) - (b.shot.vocal?.song_in_s ?? 0));
}

const valueAt = (obj, dotted) => dotted.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj);
const csvCell = (v) => {
  const s = Array.isArray(v) ? v.join(" ") : v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * The shot list as CSV for any spreadsheet. fields: the profile's shot and scene fields, from
 * scripts/shot-list-profiles.v1.json, so the columns are the profile's columns.
 */
export function shotListCsv(sheet, map, fields) {
  const cols = [
    { column: "Shot", get: (r) => r.shot.id },
    { column: "Scene", get: (r) => r.scene },
    { column: "Song part", get: (r) => partAt(map, r.shot.vocal?.song_in_s ?? 0)?.id || "" },
    ...fields.shot.map((f) => ({ column: f.column, get: (r) => valueAt(r.shot, f.field) })),
    ...fields.scene.map((f) => ({ column: f.column, get: (r) => { const v = valueAt(r.shot, f.field) ?? valueAt(r.sceneData, f.field); return f.field === "lighting" && v ? `${v.regime}, key light ${v.key_direction}` : v; } })),
    { column: "Performer", get: (r) => r.shot.vocal?.performer || "" },
    { column: "Voice", get: (r) => r.shot.vocal?.voice || "" },
    { column: "Words heard", get: (r) => (r.shot.vocal ? wordsBetween(map, r.shot.vocal.song_in_s, r.shot.vocal.song_out_s) : "") },
  ];
  const rows = shotsInOrder(sheet);
  return [cols.map((c) => csvCell(c.column)).join(","), ...rows.map((r) => cols.map((c) => csvCell(c.get(r))).join(","))].join("\n") + "\n";
}

const label = (choices, key, value) => choices.find((c) => c[key] === value)?.label;
const angleWords = (deg) => (deg === 0 ? "eye level" : deg <= -80 ? "straight down from above" : deg < 0 ? `camera ${-deg} degrees above them, looking down` : `camera ${deg} degrees below them, looking up`);

/** A performer token as a name: the label of the solo voice only they sing, or the id in words ({{lead-singer}} is Lead Singer). */
export function nameOfPerformer(map, token) {
  const id = String(token).replace(/^\{\{|\}\}$/g, "");
  const own = Object.entries(map.voices || {}).find(([vid, v]) => v.kind !== "group" && (vid === id || (v.performers || []).length === 1 && v.performers[0] === `{{${id}}}`));
  return own ? own[1].label : id.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/**
 * The prompts, one plain-text block per shot, for any picture or video maker. guards: the vocal guard lines from
 * scripts/vocal-guards.v1.json. looks: { personId: "what they look like" }, optional.
 */
export function promptsText(sheet, map, guards, { title = "", looks = {} } = {}) {
  const rows = shotsInOrder(sheet);
  const nameOfToken = (t) => nameOfPerformer(map, t);
  const out = [
    `PROMPTS${title ? ` FOR ${title.toUpperCase()}` : ""}`,
    "",
    "What this is: one block per shot, in song order. Each block is a complete prompt for any picture or video maker.",
    "How to use it: copy one block into the maker. Make each clip with no sound. Put the song under the clips in your editor.",
    "For a shot where someone sings, run a lip-sync tool on that clip after, with the song part named in its SOUND line.",
    `Reference pictures: ${guards.reference_images}`,
    "",
  ];
  for (const { sceneData, shot } of rows) {
    const v = shot.vocal || {};
    const dur = round((v.song_out_s ?? 0) - (v.song_in_s ?? 0));
    const part = partAt(map, v.song_in_s ?? 0);
    const g = guards.mouths[v.mouth] || { prompt: [], audio: "" };
    const fill = (s) => s.replace(/<performer>/g, v.performer ? nameOfToken(v.performer) : "the singer");
    const people = (shot.characters || []).map((c) => (typeof c === "string" ? c : c.who));
    const light = shot.lighting || sceneData.lighting || {};
    out.push(`=== SHOT ${shot.id} | ${clock(v.song_in_s)} to ${clock(v.song_out_s)} | ${dur} seconds | ${part ? part.id : ""} ===`);
    out.push(`SHOT: ${label(SIZE_CHOICES, "size", shot.size) ? `${shot.size.replace(/-/g, " ")} (${label(SIZE_CHOICES, "size", shot.size).toLowerCase()})` : shot.size}, ${shot.purpose} shot.`);
    out.push(`CAMERA: ${angleWords(shot.camera?.elevation_deg ?? 0)}, ${shot.camera?.lens_equiv_mm} mm lens, ${(label(MOVE_CHOICES, "move", shot.camera?.camera_move) || shot.camera?.camera_move || "").toLowerCase()}.`);
    out.push(`TIMING: ${dur} seconds.`);
    if (people.length) for (const p of people) out.push(`CHARACTER: ${nameOfToken(p)}${looks[p.slice(2, -2)] ? `, ${looks[p.slice(2, -2)]}` : ""}.`);
    else out.push("CHARACTER: nobody in the picture.");
    out.push(`ACTION: ${shot.action}.`.replace(/\.\.$/, "."));
    out.push(`SETTING: ${shot.location || sceneData.location}.`);
    out.push(`LIGHT: ${(label(LIGHT_CHOICES, "regime", light.regime) || light.regime || "").toLowerCase()}, main light from ${String(light.key_direction || "").replace(/^from\s+/i, "")}.`);
    for (const line of g.prompt) out.push(`MOUTH: ${fill(line)}`);
    out.push(`SOUND: ${g.audio}${v.mouth === "sings" ? ` Lip-sync words: "${wordsBetween(map, v.song_in_s, v.song_out_s)}".` : ""}`);
    out.push("");
  }
  return out.join("\n");
}

/**
 * A quick check the page can run with no files: what is left for the child to do. Each item is { ok, text, fix }.
 * The command line runs the full checks (scripts/check-vocal.mjs and scripts/check-shot-list.mjs).
 */
export function whatIsLeft(project) {
  const items = [];
  const add = (ok, text, fix) => items.push({ ok, text, fix });
  const dur = Number(project.song?.duration_s);
  add(dur > 0, "The song is loaded and its length is known.", "Go to step 1 and pick your song file, or type its length.");
  const lines = project.lines || [];
  add(lines.length > 0, `${lines.length} lyric line(s) are read.`, "Go to step 2 and paste your timed lyrics.");
  const cast = castOf(project.people);
  add(cast.length > 0, `${cast.length} singer(s) are named.`, "Go to step 3 and type at least one name.");
  const voices = voicesOf(cast);
  const untagged = lines.filter((l) => !voices[l.voice] && !(l.word_voices || []).some((w) => voices[w])).length;
  add(lines.length > 0 && untagged === 0, untagged ? `${untagged} line(s) have no singer yet.` : "Every line has a singer.", "Go to step 4 and tap a name on each line.");
  add(placesOf(project.places).length > 0, `${placesOf(project.places).length} place(s) are named.`, "Go to step 6 and type at least one place.");
  const shots = project.shots || [];
  add(shots.length > 0, `${shots.length} shot(s) are planned.`, "Go to step 7 and press Make my shots.");
  if (dur > 0 && shots.length && lines.length) {
    const sorted = [...shots].sort((a, b) => a.in_s - b.in_s);
    let gap = null;
    let at = 0;
    for (const s of sorted) { if (s.in_s - at > 0.05 && !gap) gap = [at, s.in_s]; at = Math.max(at, s.out_s); }
    if (dur - at > 0.05 && !gap) gap = [at, dur];
    add(!gap, gap ? `The song has no shot from ${clock(gap[0])} to ${clock(gap[1])}.` : "Every moment of the song has a shot.", "Go to step 7 and stretch a shot over that time, or press Make my shots again.");
    const bad = sorted.filter((s) => !(s.out_s > s.in_s));
    add(!bad.length, bad.length ? `${bad.length} shot(s) end before they start.` : "Every shot ends after it starts.", "Go to step 7 and fix the start and end times.");
  }
  return items;
}

/** A blank project. The page and the command line both save and read this shape as project.json. */
export function emptyProject() {
  return { kind: "music-video-project", version: CORE_VERSION, song: { title: "", file: "", duration_s: 0 }, lyrics_text: "", lines: [], people: [], parts: [], places: [], shots: [] };
}

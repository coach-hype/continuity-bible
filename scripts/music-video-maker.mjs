#!/usr/bin/env node
/**
 * music-video-maker.mjs: the music video maker. One offline page and one command, for any song, cast and story.
 *
 * What this is: the music video maker. It is one page and one command. It works for any song and any cast.
 *   You need the song, its words, and a time for each line. The page has eight steps. Tap through them.
 * Why it exists: you will make many music videos. The page does each step, so no one has to remember them.
 *   No AI is used. The page and this command run the same rules, from scripts/music-video-core.mjs.
 * How to use it: run one of these.
 *   node scripts/music-video-maker.mjs page           writes examples/music-video/music-video-maker.html (open it)
 *   node scripts/music-video-maker.mjs page --check   fails when that page is older than its parts
 *   node scripts/music-video-maker.mjs build <project.json> [folder]
 *       turns the project the page saved into voice-map.json, shot-sheet.json, shot-list.csv and prompts.txt,
 *       then runs every check on them
 *   node scripts/music-video-maker.mjs check <folder>
 *       runs every check on a folder that has voice-map.json and shot-sheet.json, and rewrites shot-list.csv and
 *       prompts.txt from them
 * Next step: open examples/music-video/music-video-maker.html in a browser and do step 1.
 *
 * Terms, each with its concept page in the continuity bible:
 *   one home for each fact (no hard coding): docs/4-explanation/concepts/ONE-HOME-FOR-EACH-FACT.md
 *   gate: docs/4-explanation/concepts/GATE.md
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJson } from "./lib.mjs";
import * as core from "./music-video-core.mjs";
import { checkVoiceMap, checkVocalShots, GUARDS_FILE } from "./check-vocal.mjs";
import { checkShotList, resolveProfile, PROFILES_FILE } from "./check-shot-list.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CORE_FILE = path.join(HERE, "music-video-core.mjs");
export const PAGE_FILE = path.join(HERE, "..", "examples", "music-video", "music-video-maker.html");

const HELP = `NAME
  music-video-maker.mjs: make a music video voice map, shot list and prompts for any song.

PURPOSE
  One offline page does every step by tapping. One command checks the result. No AI and no internet are needed.
  You only need the song file, its lyrics, and a start time for each lyric line.

USAGE
  node scripts/music-video-maker.mjs page [--check]
  node scripts/music-video-maker.mjs build <project.json> [folder]
  node scripts/music-video-maker.mjs check <folder>

RECOMMENDED NEXT STEP
  Open examples/music-video/music-video-maker.html in a browser and follow its eight steps.
`;

/** The vocal guard lines and the music video profile's fields, the two data files the page needs. */
function pageData() {
  const guards = readJson(GUARDS_FILE);
  const profile = resolveProfile(readJson(PROFILES_FILE), "music-video");
  return { guards: { mouths: guards.mouths, reference_images: guards.reference_images }, fields: { shot: profile.shot.map(({ field, column }) => ({ field, column })), scene: profile.scene.map(({ field, column }) => ({ field, column })) } };
}

/** The core as a plain script: export words dropped, wrapped so its names stay inside one object. */
function coreAsScript() {
  const src = fs.readFileSync(CORE_FILE, "utf8");
  const names = [...src.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
  return `const CORE = (() => {\n${src.replace(/^export /gm, "")}\nreturn { ${names.join(", ")} };\n})();`;
}

const json = (v) => JSON.stringify(v).replace(/</g, "\\u003c");

/** The whole page as one string. It loads nothing from the web, so it works offline from any folder. */
export function buildMakerPage() {
  return `<!doctype html>
<!-- Made by scripts/music-video-maker.mjs page. Do not edit by hand: edit that script or scripts/music-video-core.mjs, then run it again. -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Music video maker</title>
<style>
:root { --bg:#f7f7f4; --card:#ffffff; --ink:#1d1d1b; --soft:#5d5d57; --line:#d9d9d2; --go:#1f7a3f; --warn:#a14a00; --bad:#b3261e; --accent:#2463c9; --hi:#fff4c2; }
@media (prefers-color-scheme: dark) { :root { --bg:#161615; --card:#21211f; --ink:#ecece6; --soft:#a8a8a0; --line:#3a3a36; --go:#5cc283; --warn:#f0a35c; --bad:#f2827a; --accent:#7aa7f0; --hi:#3d3720; } }
* { box-sizing:border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:17px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
header { padding:14px 16px 6px; max-width:980px; margin:0 auto; }
h1 { font-size:24px; margin:0 0 4px; }
.sub { color:var(--soft); margin:0; }
nav { display:flex; flex-wrap:wrap; gap:6px; padding:8px 16px; max-width:980px; margin:0 auto; }
nav button { border:1px solid var(--line); background:var(--card); color:var(--ink); border-radius:999px; padding:6px 12px; font-size:15px; cursor:pointer; }
nav button.on { background:var(--accent); border-color:var(--accent); color:#fff; }
nav button .tick { color:var(--go); font-weight:700; }
nav button.on .tick { color:#fff; }
main { max-width:980px; margin:0 auto; padding:8px 16px 120px; }
.card { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:16px; margin:10px 0; }
h2 { font-size:22px; margin:0 0 6px; }
p { margin:6px 0; }
.hint { color:var(--soft); font-size:15px; }
button, .btn { font:inherit; border-radius:10px; border:1px solid var(--line); background:var(--card); color:var(--ink); padding:8px 14px; cursor:pointer; }
button.big { font-size:19px; padding:12px 20px; }
button.go { background:var(--go); border-color:var(--go); color:#fff; }
button.mini { padding:3px 9px; font-size:14px; }
button:disabled { opacity:.45; cursor:default; }
input[type=text], input[type=number], select, textarea { font:inherit; color:var(--ink); background:var(--bg); border:1px solid var(--line); border-radius:8px; padding:7px 9px; }
input[type=number] { width:7em; }
textarea { width:100%; min-height:220px; font-family:ui-monospace,Menlo,Consolas,monospace; font-size:15px; }
label.file { display:inline-block; }
.row { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin:6px 0; }
.grow { flex:1 1 220px; }
.line { border:1px solid var(--line); border-radius:10px; padding:8px 10px; margin:6px 0; }
.line.now { background:var(--hi); }
.line.sel { outline:3px solid var(--accent); }
.words span { display:inline-block; padding:1px 4px; margin:1px; border-radius:5px; cursor:pointer; border-bottom:3px solid transparent; }
.who { color:#fff; border:none; }
.who.off { opacity:.35; }
.chip { display:inline-block; border-radius:999px; padding:2px 10px; margin:2px; font-size:14px; border:1px solid var(--line); }
.ok { color:var(--go); } .no { color:var(--bad); } .warn { color:var(--warn); }
.bar { position:sticky; top:0; z-index:5; background:var(--card); border:1px solid var(--line); border-radius:14px; padding:10px; margin:8px 0; box-shadow:0 2px 6px rgba(0,0,0,.08); }
.time { font-variant-numeric:tabular-nums; font-weight:600; min-width:5.5em; display:inline-block; }
.shot { border:1px solid var(--line); border-radius:12px; padding:10px; margin:8px 0; }
.shot h3 { font-size:17px; margin:0 0 4px; }
.mouth { font-weight:600; }
pre { white-space:pre-wrap; font-size:13px; background:var(--bg); border:1px solid var(--line); border-radius:8px; padding:10px; max-height:420px; overflow:auto; }
footer.nav { position:fixed; left:0; right:0; bottom:0; background:var(--card); border-top:1px solid var(--line); padding:10px 16px; }
footer.nav .in { max-width:980px; margin:0 auto; display:flex; justify-content:space-between; gap:8px; }
.err { color:var(--bad); font-weight:600; }
@media (max-width:600px) { body { font-size:16px; } button.big { font-size:17px; padding:10px 14px; } }
</style>
</head>
<body>
<header>
  <h1>Music video maker</h1>
  <p class="sub">Song, words and times in. Voice map, shot list and prompts out. Everything stays on this computer.</p>
</header>
<nav id="steps"></nav>
<main id="main"></main>
<footer class="nav"><div class="in"><button id="back" class="big">Back</button><span id="saved" class="hint"></span><button id="next" class="big go">Next</button></div></footer>
<audio id="audio" preload="auto"></audio>
<script>
${coreAsScript()}
const DATA = ${json(pageData())};
${PAGE_SCRIPT}
</script>
</body>
</html>
`;
}

const PAGE_SCRIPT = String.raw`
const C = CORE;
const KEY = "music-video-maker.v1";
const STEPS = ["Song", "Words", "Singers", "Who sings", "Song parts", "Places", "Shots", "Check and save"];
const audio = document.getElementById("audio");
const main = document.getElementById("main");
let P = C.emptyProject();
let step = 1;
let selLine = 0;
let audioName = "";
let lastLine = -1;

function store(get) { try { return get(); } catch (e) { return null; } }
function load() { const raw = store(() => localStorage.getItem(KEY)); if (!raw) return; const saved = store(() => JSON.parse(raw)); if (saved && saved.project && saved.project.kind === "music-video-project") { P = Object.assign(C.emptyProject(), saved.project); step = saved.step || 1; } }
let saveTimer = null;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { const ok = store(() => { localStorage.setItem(KEY, JSON.stringify({ project: P, step })); return true; }); document.getElementById("saved").textContent = ok ? "Saved on this computer" : "Use Save project in step 8 to keep your work"; }, 300); }

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  return el;
}
const cast = () => C.castOf(P.people);
const voices = () => C.voicesOf(cast());
const voiceList = () => Object.entries(voices()).map(([id, v]) => ({ id, ...v }));
const dur = () => Number(P.song.duration_s) || 0;
const mapNow = () => C.buildVoiceMap(P);
const placesNow = () => C.placesOf(P.places);

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: type || "text/plain" }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function readFile(file) { return new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = bad; r.readAsText(file); }); }
function playFrom(t, until) {
  if (!audio.src) { alert("Pick your song in step 1 first, so you can hear it."); return; }
  audio.currentTime = t; audio.play();
  if (until) { const stop = () => { if (audio.currentTime >= until) { audio.pause(); audio.removeEventListener("timeupdate", stop); } }; audio.addEventListener("timeupdate", stop); }
}
function playBar() {
  const t = h("span", { className: "time", id: "now" }, C.clock(audio.currentTime || 0));
  return h("div", { className: "row" },
    h("button", { className: "big", onclick: () => (audio.paused ? audio.play() : audio.pause()), disabled: !audio.src }, audio.paused ? "Play" : "Pause"),
    h("button", { onclick: () => { audio.currentTime = Math.max(0, audio.currentTime - 5); }, disabled: !audio.src }, "Back 5 s"),
    t,
    !audio.src ? h("span", { className: "warn" }, "Pick your song in step 1 to hear it.") : null);
}

// What makes each step look done, for the ticks along the top.
function doneSteps() {
  const v = voices();
  return {
    1: dur() > 0,
    2: P.lines.length > 0,
    3: cast().length > 0,
    4: P.lines.length > 0 && P.lines.every((l) => v[l.voice] || (l.word_voices || []).some((w) => v[w])),
    5: true,
    6: placesNow().length > 0,
    7: P.shots.length > 0,
    8: C.whatIsLeft(P).every((i) => i.ok),
  };
}

function renderNav() {
  const done = doneSteps();
  const nav = document.getElementById("steps");
  nav.replaceChildren(...STEPS.map((name, i) => h("button", { className: step === i + 1 ? "on" : "", onclick: () => go(i + 1) }, done[i + 1] ? h("span", { className: "tick" }, "✓ ") : "", (i + 1) + ". " + name)));
  document.getElementById("back").disabled = step === 1;
  const next = document.getElementById("next");
  next.textContent = step === STEPS.length ? "Start a new song" : "Next: " + STEPS[step];
}
function go(n) { step = n; save(); render(); window.scrollTo(0, 0); }
document.getElementById("back").onclick = () => go(Math.max(1, step - 1));
document.getElementById("next").onclick = () => {
  if (step < STEPS.length) return go(step + 1);
  if (confirm("Start a new song? Save your project first if you want to keep it.")) { P = C.emptyProject(); audio.removeAttribute("src"); audioName = ""; go(1); }
};

function render() {
  renderNav();
  const steps = [stepSong, stepWords, stepSingers, stepWhoSings, stepParts, stepPlaces, stepShots, stepSave];
  main.replaceChildren(steps[step - 1]());
}

// Step 1: the song.
function stepSong() {
  const lenBox = h("input", { type: "number", min: "0", step: "0.1", value: dur() || "", oninput: (e) => { P.song.duration_s = Number(e.target.value) || 0; save(); renderNav(); } });
  return h("div", {},
    h("div", { className: "card" },
      h("h2", {}, "1. Your song"),
      h("p", {}, "Pick the song's sound file. It does not leave this computer."),
      h("div", { className: "row" }, h("input", { type: "file", accept: "audio/*,video/*", onchange: (e) => pickSong(e.target.files[0]) })),
      P.song.file && !audio.src ? h("p", { className: "warn" }, "Pick " + P.song.file + " again so you can hear it. Your work is kept.") : null,
      audioName ? h("p", { className: "ok" }, "Loaded " + audioName + ".") : null,
      h("div", { className: "row" }, h("span", {}, "Song name"), h("input", { type: "text", className: "grow", value: P.song.title, placeholder: "My song", oninput: (e) => { P.song.title = e.target.value; save(); } })),
      h("div", { className: "row" }, h("span", {}, "Song length in seconds"), lenBox, h("span", { className: "hint" }, dur() ? C.clock(dur()) : "Filled in when you pick the song."))),
    h("div", { className: "card" },
      h("h2", {}, "Already started?"),
      h("p", {}, "Open the project.json you saved before, and keep going."),
      h("div", { className: "row" }, h("input", { type: "file", accept: ".json,application/json", onchange: (e) => openProject(e.target.files[0]) }))));
}
function pickSong(file) {
  if (!file) return;
  audio.src = URL.createObjectURL(file);
  audioName = file.name;
  P.song.file = file.name;
  if (!P.song.title) P.song.title = file.name.replace(/\.[^.]+$/, "");
  audio.onloadedmetadata = () => { if (Number.isFinite(audio.duration)) P.song.duration_s = Math.round(audio.duration * 100) / 100; save(); render(); };
  save(); render();
}
async function openProject(file) {
  if (!file) return;
  let data = null;
  try { data = JSON.parse(await readFile(file)); } catch (e) { data = null; }
  if (!data || data.kind !== "music-video-project") { alert("That file is not a music video project. Pick the project.json this page saved."); return; }
  P = Object.assign(C.emptyProject(), data);
  save(); render();
}

// Step 2: the words and their times.
function stepWords() {
  const box = h("textarea", { value: P.lyrics_text, placeholder: "[00:12.50] First line of the song\n[00:16.00] Second line", oninput: (e) => { P.lyrics_text = e.target.value; save(); } });
  const out = h("div", {});
  const read = () => {
    const res = C.parseTimedLyrics(P.lyrics_text, { duration_s: dur() || undefined });
    const old = new Map(P.lines.map((l) => [l.start_s + "|" + l.text, l]));
    P.lines = res.lines.map((l) => { const was = old.get(l.start_s + "|" + l.text); return was ? { ...l, voice: was.voice, word_voices: was.word_voices } : { ...l, voice: "" }; });
    save(); renderNav();
    out.replaceChildren(
      h("p", { className: res.lines.length ? "ok" : "err" }, res.lines.length ? "Read " + res.lines.length + " lines." : "No lines with times were found. Check the examples below."),
      res.skipped.length ? h("div", {}, h("p", { className: "warn" }, res.skipped.length + " line(s) had no time and were skipped:"), h("pre", {}, res.skipped.join("\n"))) : null,
      res.lines.length ? h("pre", {}, res.lines.map((l) => C.clock(l.start_s) + " to " + C.clock(l.end_s) + "  " + l.text).join("\n")) : null);
  };
  return h("div", {},
    h("div", { className: "card" },
      h("h2", {}, "2. Your words and their times"),
      h("p", {}, "Paste your timed lyrics, or open the file. Then press Read my words."),
      h("div", { className: "row" }, h("input", { type: "file", accept: ".lrc,.srt,.vtt,.csv,.tsv,.txt,text/*", onchange: async (e) => { const f = e.target.files[0]; if (!f) return; P.lyrics_text = await readFile(f); box.value = P.lyrics_text; read(); } })),
      box,
      h("div", { className: "row" }, h("button", { className: "big go", onclick: read }, "Read my words")),
      out,
      h("details", {}, h("summary", {}, "What can I paste?"),
        h("p", {}, "Any of these. A time can be 75, 1:15 or 1:15.5."),
        h("pre", {}, "LRC:        [01:15.50] I keep walking\nSubtitles:  an .srt or .vtt file\nCSV:        75.5,79,I keep walking\nPlain:      1:15.5 I keep walking\nWith ends:  1:15.5-1:19 I keep walking"),
        h("p", {}, "A time with no words after it marks where the line above it stops."))));
}

// Step 3: the singers.
function stepSingers() {
  if (!P.people.length) P.people = [{ name: "", looks: "" }];
  const rows = h("div", {});
  const draw = () => rows.replaceChildren(...P.people.map((p, i) => h("div", { className: "row line" },
    h("input", { type: "text", placeholder: "Name, like Mia", value: p.name, oninput: (e) => { p.name = e.target.value; save(); renderNav(); } }),
    h("input", { type: "text", className: "grow", placeholder: "What they look like (optional), like tall, red jacket, curly hair", value: p.looks || "", oninput: (e) => { p.looks = e.target.value; save(); } }),
    h("button", { className: "mini", onclick: () => { P.people.splice(i, 1); save(); draw(); renderNav(); } }, "Remove"))));
  draw();
  return h("div", { className: "card" },
    h("h2", {}, "3. Your singers"),
    h("p", {}, "Type each person who sings or is on screen. With two or more, you also get Everyone, for lines they sing together."),
    rows,
    h("button", { className: "big", onclick: () => { P.people.push({ name: "", looks: "" }); save(); draw(); } }, "Add a singer"));
}

// Step 4: who sings each line.
function lineAt(t) { return P.lines.findIndex((l) => t >= l.start_s && t < l.end_s); }
function tag(i, voice) { const l = P.lines[i]; if (!l) return; l.voice = voice; l.word_voices = undefined; save(); }
function stepWhoSings() {
  const vs = voiceList();
  if (!P.lines.length) return h("div", { className: "card" }, h("h2", {}, "4. Who sings each line"), h("p", { className: "err" }, "No words yet. Go to step 2 and read your words."));
  if (!vs.length) return h("div", { className: "card" }, h("h2", {}, "4. Who sings each line"), h("p", { className: "err" }, "No singers yet. Go to step 3 and type a name."));
  const list = h("div", {});
  const drawLine = (i) => {
    const l = P.lines[i];
    const words = l.text.split(/\s+/).filter(Boolean);
    const wv = words.map((_, j) => (l.word_voices && l.word_voices[j] !== undefined ? l.word_voices[j] : l.voice));
    return h("div", { className: "line" + (i === selLine ? " sel" : ""), id: "line-" + i, onclick: () => { selLine = i; redraw(); } },
      h("div", { className: "row" },
        h("button", { className: "mini", onclick: (e) => { e.stopPropagation(); selLine = i; playFrom(l.start_s, l.end_s); } }, "Play"),
        h("span", { className: "time" }, C.clock(l.start_s)),
        h("span", { className: "words grow" }, words.map((w, j) => { const v = voices()[wv[j]]; return h("span", { title: "Tap to change who sings this word", style: { borderBottomColor: v ? v.color : "transparent", color: v ? v.color : "" }, onclick: (e) => { e.stopPropagation(); cycleWord(i, j, words.length); } }, w); }))),
      h("div", { className: "row" }, vs.map((v, k) => h("button", { className: "mini who" + (l.voice === v.id ? "" : " off"), style: { background: v.color }, onclick: (e) => { e.stopPropagation(); selLine = i; tag(i, v.id); if (selLine < P.lines.length - 1 && !P.lines[selLine + 1].voice) selLine += 1; redraw(); } }, (k + 1) + " " + v.label))));
  };
  const count = h("p", {});
  const redraw = () => {
    list.replaceChildren(...P.lines.map((_, i) => drawLine(i)));
    const empty = P.lines.filter((l) => !voices()[l.voice] && !(l.word_voices || []).some((w) => voices()[w])).length;
    count.textContent = empty ? empty + " line(s) still need a singer." : "Every line has a singer.";
    count.className = empty ? "warn" : "ok";
    renderNav();
  };
  redraw();
  return h("div", {},
    h("div", { className: "bar" },
      playBar(),
      h("div", { className: "row" }, h("span", {}, "Singing now:"), vs.map((v, k) => h("button", { className: "big who", style: { background: v.color }, onclick: () => { const i = !audio.paused ? lineAt(audio.currentTime) : selLine; if (i >= 0) { selLine = i; tag(i, v.id); if (audio.paused && i < P.lines.length - 1) selLine = i + 1; redraw(); } } }, (k + 1) + " " + v.label))),
      h("p", { className: "hint" }, "Play the song and tap who is singing, or press the number keys. When it is stopped, a tap names the line with the blue box.")),
    h("div", { className: "card" },
      h("h2", {}, "4. Who sings each line"),
      count,
      h("div", { className: "row" }, h("span", { className: "hint" }, "Give every empty line to:"), vs.map((v) => h("button", { className: "mini who", style: { background: v.color }, onclick: () => { P.lines.forEach((l) => { if (!voices()[l.voice]) l.voice = v.id; }); save(); render(); } }, v.label))),
      h("p", { className: "hint" }, "Someone else sings one word? Tap that word to change it."),
      list));
}
function cycleWord(i, j, n) {
  const l = P.lines[i];
  const ids = ["", ...Object.keys(voices())];
  const wv = l.word_voices && l.word_voices.length === n ? l.word_voices.slice() : Array(n).fill(l.voice);
  wv[j] = ids[(ids.indexOf(wv[j] || "") + 1) % ids.length];
  l.word_voices = wv.every((x) => x === l.voice) ? undefined : wv;
  save(); render();
}

// Step 5: song parts.
function stepParts() {
  P.parts = P.parts || [];
  const sections = C.sectionsOf(P.parts, dur() || 1, P.lines);
  const marks = h("div", {}, P.parts.slice().sort((a, b) => a.start_s - b.start_s).map((m) => h("div", { className: "row line" },
    h("select", { onchange: (e) => { m.kind = e.target.value; save(); render(); } }, C.PART_CHOICES.map((c) => h("option", { value: c.kind, selected: c.kind === m.kind }, c.label))),
    h("span", {}, "starts at"),
    h("input", { type: "number", step: "0.1", min: "0", value: m.start_s, onchange: (e) => { m.start_s = Number(e.target.value) || 0; save(); render(); } }),
    h("span", { className: "hint" }, C.clock(m.start_s)),
    h("button", { className: "mini", onclick: () => playFrom(m.start_s) }, "Play"),
    h("button", { className: "mini", onclick: () => { P.parts.splice(P.parts.indexOf(m), 1); save(); render(); } }, "Remove"))));
  return h("div", {},
    h("div", { className: "bar" }, playBar(),
      h("div", { className: "row" }, C.PART_CHOICES.map((c) => h("button", { onclick: () => { P.parts.push({ kind: c.kind, start_s: Math.round((audio.currentTime || 0) * 10) / 10 }); save(); render(); } }, c.label + " starts now")))),
    h("div", { className: "card" },
      h("h2", {}, "5. Song parts"),
      h("p", {}, "Play the song and tap when each part starts: verse, chorus and so on. You can skip this step. Then you get an intro, one verse and an outro."),
      marks,
      h("p", {}, "Your parts:"),
      h("div", {}, sections.map((s) => h("span", { className: "chip" }, s.id + "  " + C.clock(s.start_s) + " to " + C.clock(s.end_s))))));
}

// Step 6: places.
function stepPlaces() {
  if (!P.places.length) P.places = [{ name: "", light: "day-soft", from: "frame left" }];
  const rows = h("div", {});
  const draw = () => rows.replaceChildren(...P.places.map((p, i) => h("div", { className: "line" },
    h("div", { className: "row" }, h("input", { type: "text", className: "grow", placeholder: "A place, like a rooftop at sunset", value: p.name, oninput: (e) => { p.name = e.target.value; save(); renderNav(); } }),
      h("button", { className: "mini", onclick: () => { P.places.splice(i, 1); save(); draw(); renderNav(); } }, "Remove")),
    h("div", { className: "row" }, h("span", {}, "Light:"), h("select", { onchange: (e) => { p.light = e.target.value; save(); } }, C.LIGHT_CHOICES.map((c) => h("option", { value: c.regime, selected: c.regime === p.light }, c.label))),
      h("span", {}, "coming from"), h("select", { onchange: (e) => { p.from = e.target.value; save(); } }, C.LIGHT_FROM.map((f) => h("option", { value: f, selected: f === p.from }, f)))))));
  draw();
  return h("div", { className: "card" },
    h("h2", {}, "6. Places"),
    h("p", {}, "Type each place the video happens in, and pick its light. Each place becomes one scene."),
    rows,
    h("button", { className: "big", onclick: () => { P.places.push({ name: "", light: "day-soft", from: "frame left" }); save(); draw(); } }, "Add a place"));
}

// Step 7: shots.
function stepShots() {
  const map = mapNow();
  const people = cast();
  const places = placesNow();
  const make = () => {
    if (P.shots.length && !confirm("Make new shots? This replaces the shots you have now.")) return;
    P.shots = C.planShots(map, { places });
    save(); render();
  };
  const head = h("div", { className: "card" },
    h("h2", {}, "7. Shots"),
    h("p", {}, "Press Make my shots. You get one shot for each line, with its singer on screen, and a scenery shot where nobody sings. Then change anything you like."),
    h("p", { className: "hint" }, "What the mouths do is worked out for you: whoever is on screen and owns the voice you hear sings. Everyone else keeps their lips closed."),
    h("div", { className: "row" }, h("button", { className: "big go", onclick: make, disabled: !dur() || !people.length }, P.shots.length ? "Make my shots again" : "Make my shots"), !dur() ? h("span", { className: "err" }, "Step 1 needs the song length first.") : null, !people.length ? h("span", { className: "err" }, "Step 3 needs a singer first.") : null));
  const sorted = P.shots.slice().sort((a, b) => a.in_s - b.in_s);
  P.shots = sorted;
  const cards = sorted.map((s, i) => shotCard(s, i, map, people, places));
  return h("div", {}, h("div", { className: "bar" }, playBar()), head, cards);
}
function shotCard(s, i, map, people, places) {
  const vocal = C.mouthFor(map, { in_s: s.in_s, out_s: s.out_s, on_screen: s.on_screen.filter((id) => people.some((p) => p.id === id)), override: s.mouth });
  const singer = vocal.performer ? people.find((p) => "{{" + p.id + "}}" === vocal.performer) : null;
  const mouthText = vocal.mouth === "sings" ? singer.name + " sings. Make the clip silent, then lip-sync it." : C.MOUTH_WORDS[vocal.mouth] + ". Make the clip silent.";
  const part = C.partAt(map, s.in_s);
  const heard = C.wordsBetween(map, s.in_s, s.out_s);
  const set = (k, v) => { s[k] = v; save(); render(); };
  const setTime = (k, v) => {
    v = Math.max(0, Math.min(dur(), Number(v) || 0));
    const prev = P.shots[i - 1], next = P.shots[i + 1];
    if (k === "out_s" && next && Math.abs(next.in_s - s.out_s) < 0.06) next.in_s = v;
    if (k === "in_s" && prev && Math.abs(prev.out_s - s.in_s) < 0.06) prev.out_s = v;
    s[k] = v; save(); render();
  };
  const sel = (choices, key, value, onPick) => h("select", { onchange: (e) => onPick(e.target.value) }, choices.map((c) => h("option", { value: c[key], selected: c[key] === value }, c.label)));
  return h("div", { className: "shot" },
    h("h3", {}, "Shot " + (i + 1) + "  ", h("span", { className: "hint" }, C.clock(s.in_s) + " to " + C.clock(s.out_s) + " (" + (Math.round((s.out_s - s.in_s) * 10) / 10) + " s)" + (part ? "  " + part.id : ""))),
    heard ? h("p", { className: "hint" }, "You hear: " + heard) : h("p", { className: "hint" }, "No singing here."),
    h("div", { className: "row" }, h("span", {}, "On screen:"), people.map((p) => h("button", { className: "mini who" + (s.on_screen.includes(p.id) ? "" : " off"), style: { background: p.color }, onclick: () => set("on_screen", s.on_screen.includes(p.id) ? s.on_screen.filter((x) => x !== p.id) : [...s.on_screen, p.id]) }, p.name)), s.on_screen.length ? null : h("span", { className: "hint" }, "nobody")),
    h("div", { className: "row" }, h("span", {}, "How close:"), sel(C.SIZE_CHOICES, "size", s.size, (v) => set("size", v)), h("span", {}, "Camera height:"), sel(C.ANGLE_CHOICES, "id", s.angle, (v) => set("angle", v))),
    h("div", { className: "row" }, h("span", {}, "Camera:"), sel(C.MOVE_CHOICES, "move", s.move, (v) => set("move", v)), h("span", {}, "Place:"), places.length ? sel(places.map((p) => ({ id: p.id, label: p.name })), "id", s.place, (v) => set("place", v)) : h("span", { className: "err" }, "Add a place in step 6.")),
    h("div", { className: "row" }, h("span", {}, "What happens:"), h("input", { type: "text", className: "grow", value: s.action, placeholder: C.defaultAction({ on_screen: s.on_screen }, vocal, people, places.find((p) => p.id === s.place)), oninput: (e) => { s.action = e.target.value; save(); } })),
    h("div", { className: "row" }, h("span", { className: "mouth" }, "Mouth: " + mouthText),
      h("select", { onchange: (e) => set("mouth", e.target.value) }, [["auto", "Worked out for me"], ["closed", "Keep lips closed"], ["free", "Mouth moves for the action"]].map(([v, t]) => h("option", { value: v, selected: (s.mouth || "auto") === v }, t)))),
    h("div", { className: "row" },
      h("button", { className: "mini", onclick: () => playFrom(s.in_s, s.out_s) }, "Play"),
      h("span", {}, "Starts"), h("input", { type: "number", step: "0.1", value: s.in_s, onchange: (e) => setTime("in_s", e.target.value) }),
      h("span", {}, "Ends"), h("input", { type: "number", step: "0.1", value: s.out_s, onchange: (e) => setTime("out_s", e.target.value) }),
      h("button", { className: "mini", onclick: () => { const mid = Math.round(((s.in_s + s.out_s) / 2) * 100) / 100; P.shots.splice(i + 1, 0, { ...s, in_s: mid, on_screen: s.on_screen.slice() }); s.out_s = mid; save(); render(); } }, "Split in two"),
      h("button", { className: "mini", disabled: P.shots.length < 2, onclick: () => { const keep = P.shots[i - 1] || P.shots[i + 1]; if (P.shots[i - 1]) keep.out_s = s.out_s; else keep.in_s = s.in_s; P.shots.splice(i, 1); save(); render(); } }, "Remove (the shot next to it fills the time)")));
}

// Step 8: check and save.
function outputs() {
  const map = mapNow();
  const sheet = C.buildShotSheet(P, map);
  const looks = Object.fromEntries(cast().filter((c) => c.looks).map((c) => [c.id, c.looks]));
  return {
    "voice-map.json": JSON.stringify(map, null, 2) + "\n",
    "shot-sheet.json": JSON.stringify(sheet, null, 2) + "\n",
    "shot-list.csv": C.shotListCsv(sheet, map, DATA.fields),
    "prompts.txt": C.promptsText(sheet, map, DATA.guards, { title: P.song.title, looks }),
    "project.json": JSON.stringify(P, null, 2) + "\n",
  };
}
function stepSave() {
  const items = C.whatIsLeft(P);
  const ready = items.every((i) => i.ok);
  const files = ready ? outputs() : null;
  const saveAll = () => { const names = Object.keys(files); names.forEach((n, k) => setTimeout(() => download(n, files[n], n.endsWith(".csv") ? "text/csv" : n.endsWith(".json") ? "application/json" : "text/plain"), k * 400)); };
  return h("div", {},
    h("div", { className: "card" },
      h("h2", {}, "8. Check and save"),
      h("div", {}, items.map((i) => h("p", { className: i.ok ? "ok" : "no" }, (i.ok ? "✓ " : "✗ ") + i.text, i.ok ? null : h("span", { className: "hint" }, "  " + i.fix)))),
      ready ? h("p", { className: "ok" }, "All done. Save your files into one folder for this song.") : h("p", { className: "err" }, "Fix the red lines above, then come back here."),
      h("div", { className: "row" },
        h("button", { className: "big go", disabled: !ready, onclick: saveAll }, "Save all five files"),
        h("button", { className: "big", onclick: () => download("project.json", JSON.stringify(P, null, 2) + "\n", "application/json") }, "Save project only")),
      ready ? h("div", { className: "row" }, Object.keys(files).map((n) => h("button", { className: "mini", onclick: () => download(n, files[n]) }, n))) : null,
      h("p", { className: "hint" }, "Your browser may ask before it saves several files. Say yes."),
      h("details", {}, h("summary", {}, "What are these files?"),
        h("p", {}, "voice-map.json: who you hear on every word. shot-sheet.json: every shot, with what the mouths do. shot-list.csv: the shot list for any spreadsheet. prompts.txt: one prompt per shot, for any picture or video maker. project.json: open it in step 1 to keep working."),
        h("p", {}, "To double-check on a computer with the continuity bible, run:"),
        h("pre", {}, "node scripts/music-video-maker.mjs build project.json"))),
    ready ? h("div", { className: "card" }, h("h2", {}, "Your prompts"), h("pre", {}, files["prompts.txt"])) : null);
}

document.addEventListener("keydown", (e) => {
  if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.key === " " && audio.src) { e.preventDefault(); audio.paused ? audio.play() : audio.pause(); return; }
  if (step === 4 && /^[1-9]$/.test(e.key)) {
    const v = voiceList()[Number(e.key) - 1];
    const i = !audio.paused ? lineAt(audio.currentTime) : selLine;
    if (v && i >= 0) { tag(i, v.id); selLine = audio.paused && i < P.lines.length - 1 ? i + 1 : i; render(); }
  }
});
audio.addEventListener("timeupdate", () => {
  const now = document.getElementById("now");
  if (now) now.textContent = C.clock(audio.currentTime);
  if (step === 4) {
    const i = lineAt(audio.currentTime);
    document.querySelectorAll(".line.now").forEach((el) => el.classList.remove("now"));
    const el = document.getElementById("line-" + i);
    if (el) { el.classList.add("now"); if (!audio.paused && i !== lastLine) el.scrollIntoView({ block: "center", behavior: "smooth" }); }
    lastLine = i;
  }
});
audio.addEventListener("play", () => render());
audio.addEventListener("pause", () => render());

load();
render();
`;

function writeIfChanged(file, text) {
  const same = fs.existsSync(file) && fs.readFileSync(file, "utf8") === text;
  if (!same) fs.writeFileSync(file, text);
  return !same;
}

/** Every check on a folder, then the shot list and prompts rewritten from it. Returns the problems found. */
export function checkFolder(folder, { log = (s) => process.stdout.write(s + "\n") } = {}) {
  const mapFile = path.join(folder, "voice-map.json");
  const sheetFile = path.join(folder, "shot-sheet.json");
  for (const f of [mapFile, sheetFile]) if (!fs.existsSync(f)) return [`${f} is not there. Why: the check reads the voice map and the shot sheet. Fix: save them from the page's step 8 into ${folder}, or run build first.`];
  const map = readJson(mapFile);
  const sheet = readJson(sheetFile);
  const problems = checkVoiceMap(map);
  if (!problems.length) problems.push(...checkVocalShots(map, sheet).problems);
  const list = checkShotList(sheet, { map });
  problems.push(...list.problems);
  if (!problems.length) {
    const profiles = readJson(PROFILES_FILE);
    const profile = resolveProfile(profiles, sheet.profile || "music-video");
    const projectFile = path.join(folder, "project.json");
    const project = fs.existsSync(projectFile) ? readJson(projectFile) : null;
    const looks = project ? Object.fromEntries(core.castOf(project.people).filter((c) => c.looks).map((c) => [c.id, c.looks])) : {};
    const title = project?.song?.title || "";
    writeIfChanged(path.join(folder, "shot-list.csv"), core.shotListCsv(sheet, map, profile));
    writeIfChanged(path.join(folder, "prompts.txt"), core.promptsText(sheet, map, readJson(GUARDS_FILE), { title, looks }));
    const shots = core.shotsInOrder(sheet).length;
    const words = map.lines.reduce((n, l) => n + l.words.length, 0);
    log(`PASS voice map: ${map.lines.length} lines, ${words} words, ${Object.keys(map.voices).length} voices, ${(map.sections || []).length} song parts.`);
    log(`PASS shots: ${shots} shots fill every field of the ${list.profile} profile, and every mouth matches the voice you hear.`);
    log(`WROTE ${path.join(folder, "shot-list.csv")} and ${path.join(folder, "prompts.txt")}.`);
  }
  return problems;
}

/** The project the page saved, turned into the four files, then checked. */
export function buildFolder(projectFile, folder, opts) {
  const project = Object.assign(core.emptyProject(), readJson(projectFile));
  if (project.kind !== "music-video-project") return [`${projectFile} is not a music video project. Fix: give the project.json the page's step 8 saved.`];
  fs.mkdirSync(folder, { recursive: true });
  const map = core.buildVoiceMap(project);
  const sheet = core.buildShotSheet(project, map);
  writeIfChanged(path.join(folder, "voice-map.json"), JSON.stringify(map, null, 2) + "\n");
  writeIfChanged(path.join(folder, "shot-sheet.json"), JSON.stringify(sheet, null, 2) + "\n");
  if (path.resolve(projectFile) !== path.resolve(folder, "project.json")) writeIfChanged(path.join(folder, "project.json"), JSON.stringify(project, null, 2) + "\n");
  return checkFolder(folder, opts);
}

function main(argv) {
  const [cmd, a, b] = argv.filter((x) => !x.startsWith("--"));
  if (!cmd || argv.includes("--help") || argv.includes("-h")) { process.stdout.write(HELP); return cmd ? 0 : 2; }
  if (cmd === "page") {
    const page = buildMakerPage();
    if (argv.includes("--check")) {
      const fresh = fs.existsSync(PAGE_FILE) && fs.readFileSync(PAGE_FILE, "utf8") === page;
      process.stdout.write(fresh ? "music video maker page: current\n" : "");
      if (!fresh) process.stderr.write(`music video maker page: ${path.relative(process.cwd(), PAGE_FILE)} is older than its parts. Fix: node scripts/music-video-maker.mjs page\n`);
      return fresh ? 0 : 1;
    }
    const changed = writeIfChanged(PAGE_FILE, page);
    process.stdout.write(`${changed ? "WROTE" : "SAME"} ${path.relative(process.cwd(), PAGE_FILE)}. Next: open it in a browser.\n`);
    return 0;
  }
  if (cmd === "build" || cmd === "check") {
    if (!a) { process.stderr.write(`music video maker: ${cmd} needs a ${cmd === "build" ? "project.json" : "folder"}. Fix: node scripts/music-video-maker.mjs ${cmd === "build" ? "build <project.json> [folder]" : "check <folder>"}\n`); return 2; }
    if (!fs.existsSync(a)) { process.stderr.write(`music video maker: ${a} is not there. Fix: check the path.\n`); return 2; }
    const folder = cmd === "build" ? (b || path.dirname(a)) : a;
    const problems = cmd === "build" ? buildFolder(a, folder) : checkFolder(folder);
    for (const p of problems) process.stdout.write(`FAIL ${p}\n`);
    process.stdout.write(problems.length ? `NEXT fix the ${problems.length} problem(s) above in the page, save again, and run this again.\n` : `NEXT give prompts.txt to any picture or video maker, one block per shot.\n`);
    return problems.length ? 1 : 0;
  }
  process.stderr.write(`music video maker: unknown command "${cmd}". Fix: use page, build or check. Run with --help.\n`);
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));

#!/usr/bin/env node
/**
 * What this is: the read-only folio. One plain page that browses a story's scenes and shots from checked spine records,
 *   and shows canon, what is derived, what is only proposed, and the evidence, each with a receipt.
 * Why it exists: a person needs one page to see what the story holds and where each part came from. It runs no script,
 *   writes nothing back, and refuses to build while any record it reads has a problem, so a calm page never hides a break.
 * How to use it: node scripts/folio.mjs [--root .] [--story examples/story] [--out <page file>]
 * Next step: open the page it writes, or run node scripts/folio-server.mjs. Deleting the folio changes no gate verdict.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { open, problems, RECORD_PATHS } from "../core/spine.mjs";
import { composeAll } from "../core/compose.mjs";
import { history, LOG_REL } from "../core/journal.mjs";
import { loadRegistry, surfacesOf, validate, withoutNotes, SHOT_SHEET_SCHEMA_PATH } from "../core/registry.mjs";
import { loadStory } from "./story.mjs";
import { entryFor, checkReceipt } from "./folio-entry.mjs";

const FOLIO = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "folio.config.json"), "utf8"));
const DEFAULT_OUT = path.join("folio", "index.html");
const DEFAULT_STORY = path.join("examples", "story");

/** The four states. Every block on the page carries exactly one. */
export const STATES = { canon: "CANON", derived: "DERIVED — NOT CANON", proposed: "PROPOSED — NOT CANON", evidence: "EVIDENCE" };

/** The page palette. No other colour appears in the style sheet. */
export const PALETTE = FOLIO.palette;

/** The two columns of the browser, as exact shares of the frame. */
export const SPLIT = ["52.917%", "47.083%"];

function parseArgs(argv) {
  const out = { root: process.cwd(), out: null, story: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") out.root = path.resolve(argv[++i] || ".");
    else if (argv[i] === "--out") out.out = path.resolve(argv[++i] || "");
    else if (argv[i] === "--story") out.story = argv[++i] || "";
    else throw new Error(`unknown argument ${argv[i]}. Fix: use --root <dir>, --story <folder> or --out <file>.`);
  }
  return out;
}

const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const posix = (value) => value.split(path.sep).join("/");
const refuse = (message) => Object.assign(new Error(`folio refused: ${message}`), { exitCode: 1 });

/** Width and height read from a PNG or JPEG header, so the page keeps each picture's own shape. */
export function imageSize(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.length >= FOLIO.png_header_bytes && bytes.readUInt32BE(0) === 0x89504e47 && bytes.toString("ascii", 12, 16) === "IHDR") {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) break;
      const marker = bytes[at + 1];
      const size = bytes.readUInt16BE(at + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
      at += 2 + size;
    }
  }
  throw refuse(`${file} is not a PNG or JPEG whose size can be read. Fix: save the picture as PNG or JPEG.`);
}

/**
 * One receipt panel. It shows the receipt's three fields as dotted rows and says, in words, whether it still holds.
 * A malformed, incomplete or altered receipt is shown as not holding, with the reason. The panel runs no script.
 */
export function receiptPanel(root, receipt) {
  const check = checkReceipt(root, receipt);
  const field = (key) => (receipt && typeof receipt === "object" && typeof receipt[key] === "string" && receipt[key] ? receipt[key] : "not given");
  return `<aside class="receipt ${check.ok ? "holds" : "broken"}" data-receipt="${check.kind}" aria-label="receipt">
  <p class="verdict">${check.ok ? "Receipt holds" : "Receipt does not hold"}: ${escape(check.reason)}.</p>
  <dl class="leaders">
    <div><dt>source</dt><dd><code>${escape(field("sourcePath"))}</code></dd></div>
    <div><dt>sha256</dt><dd><code>${escape(field("sha256").replace(/^sha256:/, "").slice(0, 16))}</code></dd></div>
    <div><dt>generated</dt><dd><code>${escape(field("generatedAt"))}</code></dd></div>
  </dl>
</aside>`;
}

const receiptFor = (root, rel) => receiptPanel(root, entryFor(root, rel));

function block({ state, title, body, receipts, id }) {
  return `<section class="block" id="${escape(id)}" aria-labelledby="${escape(id)}-title">
  <p class="state" data-state="${escape(state)}">${escape(state)}</p>
  <h2 id="${escape(id)}-title">${escape(title)}</h2>
  ${body}
  ${receipts.join("\n  ")}
</section>`;
}

/** The checked shot sheet for a story, from the registry's own shot-sheet surface. Refuses a sheet its schema rejects. */
function shotSheet(root, storyId, registryFile) {
  const registry = loadRegistry(registryFile);
  const surface = surfacesOf(registry).find((s) => !s.error && s.type === "shot-sheet" && s.story === storyId);
  if (!surface) return null;
  const rel = posix(path.relative(root, path.resolve(registry._root, surface.file)));
  const sheet = JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
  const schema = JSON.parse(fs.readFileSync(SHOT_SHEET_SCHEMA_PATH, "utf8"));
  // Keys that start with _ are notes; the registry drops them before it checks a sheet, and so does the folio.
  const errors = validate(schema, withoutNotes(sheet));
  if (errors.length) throw refuse(`${rel} fails its schema: ${errors.slice(0, 3).join("; ")}. Fix the sheet, then run again.`);
  return { rel, sheet, characters: registry.characters || {} };
}

const named = (characters) => (text) => String(text ?? "").replace(/\{\{([a-z0-9-]+)\}\}/g, (all, id) => characters[id]?.name || id);

/** Read every input, refuse on any problem, and return the page as one HTML string. */
export function render(root, { story: storyDir = null, out = null } = {}) {
  const spine = open(root);
  const list = problems(spine);
  if (list.length) throw refuse(`the spine has ${list.length} problem(s): ${list.slice(0, 3).join("; ")}. Fix them, then run again.`);
  const storyAbs = path.resolve(root, storyDir || DEFAULT_STORY);
  let story;
  try {
    story = loadStory(storyAbs, { registry: path.join(root, "character-registry.json") });
  } catch (error) {
    throw refuse(`the story at ${posix(path.relative(root, storyAbs))} has problems: ${error.message}`);
  }
  const outDir = path.dirname(out || path.join(root, DEFAULT_OUT));
  const storyRel = posix(path.relative(root, story.file));
  const sheet = shotSheet(root, story.story, path.join(root, "character-registry.json"));
  const name = named(sheet?.characters || story.registry?.characters || {});
  const shotsBySlug = new Map();
  for (const [key, scene] of Object.entries(sheet?.sheet.scenes || {})) shotsBySlug.set(key.replace(/^\d+-/, ""), { key, scene });

  const slugs = Object.keys(story.scenes).filter((slug) => !slug.startsWith("new-"));
  const nav = slugs.map((slug) => {
    const scene = story.resolved[slug];
    const shots = shotsBySlug.get(slug)?.scene.shots || [];
    const shotLinks = shots.length ? `<ol class="shots">${shots.map((shot) => `<li><a href="#shot-${escape(shot.id)}">Shot ${escape(shot.id)}</a></li>`).join("")}</ol>` : "";
    return `<li><dl class="leaders"><div><dt><a href="#scene-${escape(slug)}">${escape(scene.title || slug)}</a></dt><dd>${escape(scene.time || scene.part || "")}</dd></div></dl>${shotLinks}</li>`;
  }).join("\n");

  const scenes = slugs.map((slug) => {
    const scene = story.resolved[slug];
    const art = (story.scenes[slug].art || []).map((file) => {
      const abs = path.join(story.artFolder, file);
      if (!fs.existsSync(abs)) throw refuse(`${storyRel}: ${slug} names art ${file}, which is not in ${posix(path.relative(root, story.artFolder))}. Fix: add the picture or drop the name.`);
      const { width, height } = imageSize(abs);
      const rel = posix(path.relative(root, abs));
      return `<figure class="picture"><p class="state" data-state="${STATES.evidence}">${STATES.evidence}</p>
      <img src="${escape(posix(path.relative(outDir, abs)))}" width="${width}" height="${height}" alt="${escape(scene.picture || scene.title || slug)}" loading="lazy" decoding="async">
      ${receiptFor(root, rel)}</figure>`;
    }).join("\n");
    const dialogue = (scene.dialogue || []).map((line) => `<li><b>${escape(line.speaker)}</b> ${escape(line.text)}</li>`).join("");
    const entry = shotsBySlug.get(slug);
    const shots = entry ? `<section class="shot-list" aria-label="shots for ${escape(scene.title || slug)}">
      <p class="state" data-state="${STATES.derived}">${STATES.derived}</p>
      ${(entry.scene.shots || []).map((shot) => `<article class="shot" id="shot-${escape(shot.id)}" tabindex="-1">
        <h4>Shot ${escape(shot.id)}</h4>
        <dl class="leaders"><div><dt>size</dt><dd>${escape(shot.size || "not given")}</dd></div><div><dt>place</dt><dd>${escape(entry.scene.location || "not given")}</dd></div><div><dt>time of day</dt><dd>${escape(entry.scene.time_of_day || "not given")}</dd></div></dl>
        <ul class="rows">${(shot.characters || []).map((c) => `<li><b>${escape(name(c.who))}</b> ${escape(name(c.action || ""))}</li>`).join("")}</ul>
      </article>`).join("\n")}
      ${receiptFor(root, sheet.rel)}
    </section>` : "";
    return `<article class="scene" id="scene-${escape(slug)}" tabindex="-1" aria-labelledby="scene-${escape(slug)}-title">
    <p class="state" data-state="${STATES.canon}">${STATES.canon}</p>
    <h3 id="scene-${escape(slug)}-title">${escape(scene.title || slug)}</h3>
    <dl class="leaders"><div><dt>part</dt><dd>${escape(scene.part || "not given")}</dd></div><div><dt>time</dt><dd>${escape(scene.time || "not given")}</dd></div><div><dt>narrator</dt><dd>${escape(scene.narrator || "not given")}</dd></div></dl>
    ${(scene.paragraphs || []).map((p) => `<p>${escape(p)}</p>`).join("")}
    ${dialogue ? `<ul class="rows">${dialogue}</ul>` : ""}
    ${art}
    ${shots}
  </article>`;
  }).join("\n");

  const bundles = composeAll({ spine });
  const counts = spine.index.counts;
  const canonBody = `<ol class="rows">${spine.canon.entries.map((entry) => `<li><b>${escape(entry.id)}</b> ${escape(name(entry.statement))}</li>`).join("")}</ol>`;
  const derivedBody = `<dl class="leaders">${[["characters", counts.characters], ["people", counts.persons], ["props", counts.props], ["plates", counts.plates], ["bundles", bundles.length], ["index hash", spine.index.inputHash.replace(/^sha256:/, "").slice(0, 16)]].map(([k, v]) => `<div><dt>${escape(k)}</dt><dd>${escape(v)}</dd></div>`).join("")}</dl>`;
  const recordFiles = Object.values(RECORD_PATHS).map(posix).filter((rel) => fs.existsSync(path.join(root, rel)) && fs.statSync(path.join(root, rel)).isFile());
  const proposalFiles = fs.existsSync(path.join(root, "proposals"))
    ? fs.readdirSync(path.join(root, "proposals"), { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".json")).map((e) => `proposals/${e.name}`).sort()
    : [];
  const proposalBody = proposalFiles.length
    ? `<ul class="rows">${proposalFiles.map((rel) => `<li><code>${escape(rel)}</code> ${escape(JSON.parse(fs.readFileSync(path.join(root, rel), "utf8")).status || "status not given")}</li>`).join("")}</ul>`
    : "<p>No proposal is waiting. A change to canon lands as a proposal first.</p>";
  const events = history(root).slice(-8).reverse();
  const evidenceBody = events.length
    ? `<ul class="rows">${events.map((row) => `<li><code>${escape(row.op || "-")}</code> ${escape(row.at || "")}</li>`).join("")}</ul>`
    : "<p>The history log has no entries yet.</p>";
  const logRel = posix(LOG_REL);

  const sections = [
    block({ id: "canon", state: STATES.canon, title: "Canon", body: canonBody, receipts: [receiptFor(root, "canon/CANON.md")] }),
    block({ id: "derived", state: STATES.derived, title: "Derived index and bundles", body: derivedBody, receipts: recordFiles.map((rel) => receiptFor(root, rel)) }),
    block({ id: "proposed", state: STATES.proposed, title: "Proposals", body: proposalBody, receipts: proposalFiles.map((rel) => receiptFor(root, rel)) }),
    block({ id: "evidence", state: STATES.evidence, title: "Latest history", body: evidenceBody, receipts: fs.existsSync(path.join(root, logRel)) ? [receiptFor(root, logRel)] : [] }),
  ].join("\n");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(story.title || "Continuity folio")}: folio</title>
<style>
${styleSheet()}
</style></head>
<body>
<a class="skip" href="#scenes">Skip to the scenes</a>
<div class="frame">
<header class="mast">
  <h1>${escape(story.title || "Continuity folio")}</h1>
  <p class="lead">A read-only view of one story state, built from checked records at spine hash <code>${escape(spine.index.inputHash.replace(/^sha256:/, "").slice(0, 16))}</code>. It writes nothing back.</p>
  <ul class="legend" aria-label="what each label means">
    <li><span class="state" data-state="${STATES.canon}">${STATES.canon}</span> the story's settled record</li>
    <li><span class="state" data-state="${STATES.derived}">${STATES.derived}</span> computed from canon, never edited by hand</li>
    <li><span class="state" data-state="${STATES.proposed}">${STATES.proposed}</span> awaiting a decision</li>
    <li><span class="state" data-state="${STATES.evidence}">${STATES.evidence}</span> a file that backs a claim</li>
  </ul>
</header>
<div class="split">
  <nav class="index" aria-label="scenes and shots">
    <h2>Scenes</h2>
    <ol class="scene-list">
${nav}
    </ol>
  </nav>
  <main class="leaf" id="scenes" tabindex="-1">
${scenes}
    <aside class="story-receipt">${receiptFor(root, storyRel)}</aside>
  </main>
</div>
<div class="spine">
${sections}
</div>
</div>
</body></html>
`;
}

/** The style sheet. Every rule that sets a text colour also sets its background, so contrast can be computed. */
export function styleSheet() {
  const p = PALETTE;
  return `  :root { color-scheme: light; --paper: ${p.paper}; --leaf: ${p.leaf}; --ink: ${p.ink}; --muted: ${p.muted}; --canon: ${p.canon}; --rule: ${p.rule}; }
  html { background: var(--paper); }
  body { margin: 0; color: var(--ink); background: var(--paper); font: 17px/1.6 "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif; }
  .skip { position: absolute; left: -999rem; top: 0; padding: .5rem .8rem; color: var(--ink); background: var(--paper); }
  .skip:focus { left: 1rem; top: 1rem; }
  .frame { max-width: 72rem; margin: 1.5rem auto; padding: 1.5rem; border: 4px double var(--muted); outline: 1px solid var(--rule); outline-offset: 5px; }
  .mast h1 { font-size: 1.7rem; margin: 0 0 .25rem; letter-spacing: .01em; }
  .lead { color: var(--muted); background: var(--paper); margin-top: 0; }
  .legend { list-style: none; padding: 0; margin: .5rem 0 1.25rem; display: flex; flex-wrap: wrap; gap: .4rem 1.25rem; }
  .legend li { color: var(--muted); background: var(--paper); font-size: .85rem; }
  .split { display: grid; grid-template-columns: ${SPLIT[0]} ${SPLIT[1]}; gap: 0; border-top: 1px solid var(--rule); border-bottom: 1px solid var(--rule); }
  .index { padding: 1rem 1.5rem 1rem 0; border-right: 1px solid var(--rule); }
  .leaf { padding: 1rem 0 1rem 1.5rem; color: var(--ink); background: var(--leaf); }
  .scene-list { margin: 0; padding-left: 1.25rem; }
  .scene-list li { margin: .35rem 0; }
  .shots { list-style: none; margin: .1rem 0 .4rem; padding-left: .9rem; font-size: .9rem; }
  a { color: var(--canon); background: var(--paper); text-underline-offset: .15em; }
  .index a { color: var(--canon); background: var(--paper); }
  .leaf a { color: var(--canon); background: var(--leaf); }
  a:focus-visible, [tabindex]:focus-visible { outline: 3px solid var(--canon); outline-offset: 2px; }
  .scene { padding: .5rem 1rem 1rem 0; border-bottom: 1px solid var(--rule); }
  .scene h3 { margin: .2rem 0 .4rem; font-size: 1.25rem; }
  .state { margin: 0; font: 600 .7rem/1.2 ui-sans-serif, system-ui, sans-serif; letter-spacing: .08em; text-transform: uppercase; }
  .state[data-state="CANON"] { color: var(--canon); background: var(--leaf); }
  .state[data-state="DERIVED — NOT CANON"], .state[data-state="PROPOSED — NOT CANON"] { color: var(--muted); background: var(--leaf); }
  .state[data-state="EVIDENCE"] { color: var(--ink); background: var(--leaf); }
  .legend .state { padding: 0 .3rem; }
  .leaders { margin: .4rem 0; padding: 0; }
  .leaders div { display: flex; align-items: baseline; gap: .5rem; }
  .leaders dt { flex: 1; display: flex; align-items: baseline; margin: 0; }
  .leaders dt::after { content: ""; flex: 1; margin: 0 .4rem; border-bottom: 1px dotted var(--muted); transform: translateY(-.25em); }
  .leaders dd { margin: 0; text-align: right; }
  .rows { margin: .3rem 0; padding-left: 1.2rem; }
  .rows li { margin: .3rem 0; }
  .picture { margin: .8rem 0; }
  .picture img { display: block; max-width: 100%; height: auto; border: 1px solid var(--rule); }
  .shot-list { margin-top: .8rem; padding-top: .4rem; border-top: 1px dashed var(--rule); }
  .shot h4 { margin: .5rem 0 .2rem; font-size: 1rem; }
  .spine { margin-top: 1.25rem; }
  .block { margin: 1rem 0; padding: 1rem 1.25rem; color: var(--ink); background: var(--leaf); border: 1px solid var(--rule); }
  .block h2 { font-size: 1.1rem; margin: .2rem 0 .5rem; }
  .receipt { margin: .8rem 0 0; padding: .5rem .75rem; color: var(--ink); background: var(--paper); border: 1px solid var(--rule); font-size: .82rem; }
  .receipt .verdict { margin: 0 0 .2rem; color: var(--ink); background: var(--paper); }
  .receipt.broken { border: 3px double var(--ink); }
  .receipt dd code, .receipt dt { color: var(--muted); background: var(--paper); }
  code { font: .86em ui-monospace, "SF Mono", Menlo, Consolas, monospace; overflow-wrap: anywhere; }
  @media (max-width: 48rem) {
    .split { grid-template-columns: 1fr; }
    .index { border-right: 0; padding-right: 0; }
    .leaf { padding-left: .75rem; }
  }
  @media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } }
  @media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } *, *::before, *::after { animation: none; transition: none; } }`;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const out = options.out || path.join(options.root, DEFAULT_OUT);
  const html = render(options.root, { story: options.story, out });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  console.log(`folio: wrote ${posix(path.relative(options.root, out))} (${Buffer.byteLength(html)} bytes, no script)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`folio: ${error.message}`);
    process.exit(error.exitCode || 1);
  }
}

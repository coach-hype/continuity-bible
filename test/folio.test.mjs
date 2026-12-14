// What this is: the folio test. It proves the page browses scenes and shots from checked records, labels every block
//   with one of four states, keeps the look the spec names, shows receipts that fail closed, and changes no verdict.
// Why it exists: a calm page over silence is worse than no page. The page must refuse on a broken record, must never
//   show an old hash as current, and must be removable without moving any gate.
// How to use it: node --test test/folio.test.mjs (also part of npm run verify).
// Next step: when a folio state, colour or source folder is added, add the case that breaks it here first.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { runGates } from "../scripts/verify-continuity.mjs";
import { render, receiptPanel, imageSize, styleSheet, PALETTE, SPLIT, STATES } from "../scripts/folio.mjs";
import { entryFor, checkReceipt, EntryError } from "../scripts/folio-entry.mjs";
import { start } from "../scripts/folio-server.mjs";

const TMP = fs.realpathSync(os.tmpdir());
const ROOT = process.cwd();
const SCRIPT = path.resolve("scripts/folio.mjs");
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });

/** A full copy of the repo in a temp folder that shares the real git history, so the inventory gate still reads it. */
function repoCopy(prefix) {
  const copy = fs.realpathSync(fs.mkdtempSync(path.join(TMP, prefix)));
  fs.cpSync(ROOT, copy, { recursive: true, filter: (src) => !/[/\\](\.git|node_modules|\.worktrees|folio)$/.test(src) });
  fs.writeFileSync(path.join(copy, ".git"), `gitdir: ${path.resolve(ROOT, git("rev-parse", "--git-dir").trim())}\n`);
  return copy;
}

const page = () => render(ROOT, { out: path.join(TMP, "folio-test", "index.html") });

// WCAG 2.x relative luminance and contrast ratio, computed from the hex values.
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const VARS = { "--paper": PALETTE.paper, "--leaf": PALETTE.leaf, "--ink": PALETTE.ink, "--muted": PALETTE.muted, "--canon": PALETTE.canon, "--rule": PALETTE.rule };
const colourOf = (value) => {
  const v = value.match(/var\((--[a-z]+)\)/);
  if (v) return VARS[v[1]];
  const h = value.match(/#[0-9a-f]{6}/i);
  return h ? h[0].toUpperCase() : null;
};
/** Every CSS rule as { selector, decls }, including rules inside @media blocks. */
function rules(css) {
  const out = [];
  const flat = css.replace(/@media[^{]*\{([\s\S]*?\})\s*\}/g, "$1");
  for (const match of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls = {};
    for (const part of match[2].split(";")) {
      const at = part.indexOf(":");
      if (at > 0) decls[part.slice(0, at).trim()] = part.slice(at + 1).trim();
    }
    out.push({ selector: match[1].trim(), decls });
  }
  return out;
}

test("F1: the page carries all four states, and every block, scene, shot list and picture names one", () => {
  const html = page();
  for (const state of Object.values(STATES)) assert.ok(html.includes(`data-state="${state}"`), `missing state ${state}`);
  assert.deepEqual(Object.values(STATES), ["CANON", "DERIVED — NOT CANON", "PROPOSED — NOT CANON", "EVIDENCE"]);
  for (const id of ["canon", "derived", "proposed", "evidence"]) assert.match(html, new RegExp(`<section class="block" id="${id}"[\\s\\S]*?<p class="state" data-state="`), `block ${id} has no state`);
  const scenes = html.match(/<article class="scene"[\s\S]*?<p class="state" data-state="CANON">/g) || [];
  assert.equal(scenes.length, (html.match(/<article class="scene"/g) || []).length, "every scene is labelled CANON");
  assert.equal((html.match(/<figure class="picture"><p class="state" data-state="EVIDENCE">/g) || []).length, (html.match(/<figure class="picture">/g) || []).length, "every picture is labelled EVIDENCE");
  assert.equal((html.match(/<script/gi) || []).length, 0, "the folio runs no script");
  assert.doesNotMatch(html, /\son[a-z]+=/i, "no inline event handler");
});

test("F2: every scene and every shot of the checked records has its own anchor, a link in the index, and keyboard focus", () => {
  const html = page();
  const story = JSON.parse(fs.readFileSync("examples/story/scenes.json", "utf8"));
  const slugs = Object.keys(story.scenes).filter((slug) => !slug.startsWith("new-"));
  for (const slug of slugs) {
    assert.ok(html.includes(`id="scene-${slug}" tabindex="-1"`), `scene ${slug} has no focusable anchor`);
    assert.ok(html.includes(`href="#scene-${slug}"`), `scene ${slug} has no index link`);
  }
  const sheet = JSON.parse(fs.readFileSync("examples/continuity/shot-sheet.json", "utf8"));
  let shown = 0;
  for (const [key, scene] of Object.entries(sheet.scenes)) {
    if (!slugs.includes(key.replace(/^\d+-/, ""))) continue;
    for (const shot of scene.shots || []) {
      shown += 1;
      assert.ok(html.includes(`id="shot-${shot.id}" tabindex="-1"`), `shot ${shot.id} has no focusable anchor`);
      assert.ok(html.includes(`href="#shot-${shot.id}"`), `shot ${shot.id} has no index link`);
    }
  }
  assert.ok(shown > 0, "the example story has shots to browse");
  for (const href of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`id="${href[1]}"`), `link #${href[1]} points at nothing`);
  assert.ok(html.indexOf('class="skip" href="#scenes"') < html.indexOf("<nav"), "a skip link comes before the index");
  assert.doesNotMatch(html, /tabindex="[1-9]/, "no positive tabindex reorders the keyboard path");
});

test("F2: the folio refuses a story with a broken record and a shot sheet its schema rejects, and writes no page", () => {
  const copy = repoCopy("folio-refuse-");
  try {
    const out = path.join(copy, "folio", "index.html");
    const run = () => spawnSync(process.execPath, [path.join(copy, "scripts", "folio.mjs"), "--root", copy, "--out", out], { encoding: "utf8", cwd: copy });
    assert.equal(run().status, 0, "the copy builds before it is broken");
    fs.rmSync(out);
    const sheetFile = path.join(copy, "examples", "continuity", "shot-sheet.json");
    const sheet = JSON.parse(fs.readFileSync(sheetFile, "utf8"));
    sheet.scenes[Object.keys(sheet.scenes)[0]].shots[0].made_up_field = 1;
    fs.writeFileSync(sheetFile, JSON.stringify(sheet));
    const bad = run();
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /folio refused: .*shot-sheet\.json fails its schema/);
    assert.equal(fs.existsSync(out), false, "a refused build writes no page");
    fs.copyFileSync(path.join(ROOT, "examples", "continuity", "shot-sheet.json"), sheetFile);
    const scenesFile = path.join(copy, "examples", "story", "scenes.json");
    fs.writeFileSync(scenesFile, "{ not json");
    const broken = run();
    assert.notEqual(broken.status, 0);
    assert.match(broken.stderr, /folio refused: the story at examples\/story has problems/);
    assert.equal(fs.existsSync(out), false);
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
});

test("F2: the folio refuses to build while the spine has a problem", () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(TMP, "folio-bad-")));
  try {
    for (const rel of ["canon", "registry", "core", "scripts", "schemas", "examples"]) fs.cpSync(path.resolve(rel), path.join(dir, rel), { recursive: true });
    fs.cpSync(path.resolve("character-registry.json"), path.join(dir, "character-registry.json"));
    fs.writeFileSync(path.join(dir, "registry", "props.json"), JSON.stringify({ schema: "continuity/props@1", schemaVersion: 1, props: [] }));
    fs.rmSync(path.join(dir, "registry", "timeline.json"));
    const result = spawnSync(process.execPath, [SCRIPT, "--root", dir, "--out", path.join(dir, "index.html")], { encoding: "utf8" });
    assert.notEqual(result.status, 0, "the command exits non-zero when the spine is broken");
    assert.match(result.stderr, /folio refused/);
    assert.equal(fs.existsSync(path.join(dir, "index.html")), false, "a refused build writes no page");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("F3: the palette is exactly the six colours, the split is 52.917/47.083, the frame is double, rows have leader dots", () => {
  const css = styleSheet();
  assert.deepEqual(Object.values(PALETTE), ["#F6F2EA", "#EFE9DC", "#1E1B18", "#6A6358", "#4A6B53", "#D5CBB8"]);
  const used = new Set((css.match(/#[0-9a-f]{3,8}\b/gi) || []).map((hex) => hex.toUpperCase()));
  assert.deepEqual([...used].sort(), Object.values(PALETTE).sort(), "the style sheet uses the six colours and no other");
  assert.doesNotMatch(css, /\brgba?\(|\bhsla?\(|\b(white|black|gray|grey)\b/i, "no colour outside the palette by name or function");
  assert.deepEqual(SPLIT, ["52.917%", "47.083%"]);
  assert.match(css, /\.split \{[^}]*grid-template-columns: 52\.917% 47\.083%; gap: 0;/);
  assert.match(css, /\.frame \{[^}]*border: 4px double var\(--muted\);[^}]*outline: 1px solid var\(--rule\);/, "two lines around the page: a double border and an outline");
  assert.match(css, /\.leaders dt::after \{[^}]*content: "";[^}]*flex: 1;[^}]*border-bottom: 1px dotted/);
  assert.ok((page().match(/<dl class="leaders">/g) || []).length >= 10, "facts are set as leader-dot rows");
});

test("F3: each picture keeps its own proportions: the page gives the file's own width and height and never crops", () => {
  const html = page();
  const pictures = [...html.matchAll(/<img src="([^"]+)" width="(\d+)" height="(\d+)"/g)];
  assert.ok(pictures.length > 0);
  for (const [, src, width, height] of pictures) {
    const file = path.resolve(TMP, "folio-test", src);
    assert.deepEqual(imageSize(file), { width: Number(width), height: Number(height) }, `${src} is shown at its file's own size`);
  }
  const css = styleSheet();
  assert.match(css, /\.picture img \{[^}]*max-width: 100%; height: auto;/);
  assert.doesNotMatch(css, /object-fit|aspect-ratio/, "nothing forces a shape on a picture");
  const png = path.join(TMP, `folio-size-${process.pid}.png`);
  const bytes = Buffer.alloc(33);
  bytes.writeUInt32BE(0x89504e47, 0);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(1200, 16);
  bytes.writeUInt32BE(450, 20);
  fs.writeFileSync(png, bytes);
  assert.deepEqual(imageSize(png), { width: 1200, height: 450 });
  fs.writeFileSync(png, "not a picture");
  assert.throws(() => imageSize(png), /folio refused: .* is not a PNG or JPEG/);
  fs.rmSync(png);
});

test("F4: no network font, no 16:9 cover crop, no 1.35s pop animation", () => {
  const html = page();
  const css = styleSheet();
  assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic|@import|@font-face|<link[^>]+stylesheet/i, "fonts come from the reader's own machine");
  assert.doesNotMatch(css, /url\(/, "the style sheet loads nothing");
  assert.doesNotMatch(css, /16\s*\/\s*9|16:9|object-fit:\s*cover/i);
  assert.doesNotMatch(css, /1\.35s|@keyframes|animation:(?!\s*none)/i, "no animation is declared");
  assert.doesNotMatch(css, /transition:(?!\s*none)/i, "no transition is declared");
});

test("F4: every text colour meets WCAG AA against the background its own rule sets, computed from the hex values", () => {
  const checked = [];
  for (const { selector, decls } of rules(styleSheet())) {
    if (!decls.color) continue;
    const bg = decls.background || decls["background-color"];
    assert.ok(bg, `${selector} sets a text colour but no background, so its contrast cannot be computed`);
    const fg = colourOf(decls.color);
    const back = colourOf(bg);
    assert.ok(fg && back, `${selector}: ${decls.color} on ${bg} must resolve to palette colours`);
    const ratio = contrast(fg, back);
    assert.ok(ratio >= 4.5, `${selector}: ${fg} on ${back} is ${ratio.toFixed(2)}:1, under 4.5:1`);
    checked.push(selector);
  }
  assert.ok(checked.length >= 10, "the page's text rules were found and checked");
  assert.ok(contrast(PALETTE.ink, PALETTE.paper) >= 4.5, "body text on the page");
  // The focus ring is a non-text part: WCAG asks for 3:1 against both backgrounds it can sit on.
  for (const back of [PALETTE.paper, PALETTE.leaf]) assert.ok(contrast(PALETTE.canon, back) >= 3, "the focus ring is visible");
  assert.doesNotMatch(styleSheet(), /outline:\s*(none|0)\b/, "no rule hides the focus ring");
  assert.ok(contrast("#999999", PALETTE.paper) < 4.5, "the ratio check can fail (control)");
});

test("F4: reduced motion is respected, and smooth scrolling only runs for a reader who has not asked for less motion", () => {
  const css = styleSheet();
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^]*scroll-behavior: auto;[^]*animation: none; transition: none;/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{ html \{ scroll-behavior: smooth; \} \}/);
  const outside = css.replace(/@media[^{]*\{[\s\S]*?\}\s*\}/g, "");
  assert.doesNotMatch(outside, /scroll-behavior:\s*smooth/, "smooth scrolling is never set outside the no-preference query");
  assert.match(css, /a:focus-visible, \[tabindex\]:focus-visible \{ outline: 3px solid var\(--canon\)/, "keyboard focus is drawn");
});

test("F5: /api/entry answers {sourcePath, sha256, generatedAt} read fresh, and fails closed on every bad request", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(TMP, "folio-api-")));
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(TMP, "folio-outside-")));
  fs.mkdirSync(path.join(root, "registry"));
  fs.writeFileSync(path.join(root, "registry", "facts.json"), '{"facts":[]}\n');
  fs.writeFileSync(path.join(outside, "secret.txt"), "not yours\n");
  fs.symlinkSync(path.join(outside, "secret.txt"), path.join(root, "registry", "escape.json"));
  const server = await start({ root, port: 0 });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (query) => {
    const res = await fetch(`${base}/api/entry?${query}`);
    return { status: res.status, body: await res.json(), cache: res.headers.get("cache-control") };
  };
  try {
    const ok = await get("path=registry/facts.json");
    assert.equal(ok.status, 200);
    assert.deepEqual(Object.keys(ok.body).sort(), ["generatedAt", "sha256", "sourcePath"]);
    assert.equal(ok.body.sourcePath, "registry/facts.json");
    assert.equal(ok.body.sha256, entryFor(root, "registry/facts.json").sha256);
    assert.match(ok.body.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(ok.cache, "no-store", "no answer may be cached");

    const cases = [
      ["path=registry/none.json", 404, "missing-source"],
      ["", 400, "invalid-path"],
      [`path=${encodeURIComponent("/etc/passwd")}`, 400, "invalid-path"],
      [`path=${encodeURIComponent("registry\\facts.json")}`, 400, "invalid-path"],
      [`path=${encodeURIComponent("registry/%2e%2e/x")}`, 400, "invalid-path"],
      ["path=package.json", 400, "invalid-path"],
      [`path=${encodeURIComponent("registry/./facts.json")}`, 400, "invalid-path"],
      [`path=${encodeURIComponent("registry/../../etc/passwd")}`, 400, "traversal"],
      [`path=${encodeURIComponent("registry/../registry/facts.json")}`, 400, "traversal"],
      ["path=registry/escape.json", 403, "symlink-escape"],
      [`path=registry/facts.json&expect=sha256:${"0".repeat(64)}`, 409, "digest-mismatch"],
    ];
    for (const [query, status, code] of cases) {
      const res = await get(query);
      assert.equal(res.status, status, `${query}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body.error, code, query);
      assert.equal(res.body.sha256, undefined, `${query}: a refusal carries no hash`);
    }

    // No stale answer: once the file changes, the old digest is refused and the new one is served.
    fs.writeFileSync(path.join(root, "registry", "facts.json"), '{"facts":[{"id":"f1"}]}\n');
    const old = await get(`path=registry/facts.json&expect=${ok.body.sha256}`);
    assert.equal(old.status, 409);
    assert.equal(old.body.error, "digest-mismatch");
    const fresh = await get("path=registry/facts.json");
    assert.notEqual(fresh.body.sha256, ok.body.sha256, "the server reads the file again; it never serves the old hash");

    // A file that changes while it is read is refused, not answered with either version.
    assert.throws(() => entryFor(root, "registry/facts.json", { afterRead: (file) => fs.appendFileSync(file, " ") }), (error) => error instanceof EntryError && error.code === "changed-source" && error.status === 409);

    // A missing file stays refused even after it was once served.
    fs.rmSync(path.join(root, "registry", "facts.json"));
    assert.equal((await get("path=registry/facts.json")).status, 404, "no fallback to the last good answer");
    const res = await fetch(`${base}/api/entry?path=registry/facts.json`, { method: "POST" });
    assert.equal(res.status, 405);
  } finally {
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("F5: the server is Node-native: it imports only node: modules and the folio's own files", () => {
  for (const rel of ["scripts/folio-server.mjs", "scripts/folio-entry.mjs"]) {
    const text = fs.readFileSync(rel, "utf8");
    const specs = [...text.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((m) => m[1]);
    for (const spec of specs) assert.ok(spec.startsWith("node:") || spec.startsWith("./"), `${rel} imports ${spec}`);
  }
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  assert.equal(Object.keys(pkg.dependencies || {}).length + Object.keys(pkg.devDependencies || {}).length, 0, "no npm dependency");
});

test("F6: the receipt panel runs no script and says plainly whether a receipt holds: valid, malformed, incomplete, altered", () => {
  const good = entryFor(ROOT, "canon/CANON.md");
  const cases = [
    [good, "valid", /Receipt holds/],
    ["sha256:abc", "malformed", /Receipt does not hold: the receipt is not an object/],
    [[good], "malformed", /Receipt does not hold/],
    [{ ...good, sha256: "md5:abc" }, "malformed", /is not sha256: and 64 hex digits/],
    [{ ...good, generatedAt: "yesterday" }, "malformed", /is not a UTC ISO time/],
    [{ ...good, sha256: 42 }, "malformed", /a receipt field is not text/],
    [{ sourcePath: good.sourcePath, sha256: good.sha256 }, "incomplete", /the receipt has no generatedAt/],
    [{ generatedAt: good.generatedAt }, "incomplete", /the receipt has no sourcePath, sha256/],
    [{ ...good, sha256: `sha256:${"f".repeat(64)}` }, "altered", /hashes to sha256:[0-9a-f]{64}, not the/],
    [{ ...good, sourcePath: "canon/../package.json" }, "refused", /climbs out/],
    [{ ...good, sourcePath: "canon/NOT-HERE.md" }, "refused", /is not in the repo/],
  ];
  for (const [receipt, kind, text] of cases) {
    const html = receiptPanel(ROOT, receipt);
    assert.match(html, new RegExp(`data-receipt="${kind}"`), JSON.stringify(receipt));
    assert.match(html, text, JSON.stringify(receipt));
    assert.equal((html.match(/<script/gi) || []).length, 0);
    assert.doesNotMatch(html, /\son[a-z]+=|javascript:/i);
    assert.equal(checkReceipt(ROOT, receipt).ok, kind === "valid");
  }
  // A receipt that held is refused once its source file changes underneath it.
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(TMP, "folio-receipt-")));
  try {
    fs.mkdirSync(path.join(dir, "canon"));
    fs.writeFileSync(path.join(dir, "canon", "CANON.md"), "one\n");
    const then = entryFor(dir, "canon/CANON.md");
    assert.equal(checkReceipt(dir, then).kind, "valid");
    fs.writeFileSync(path.join(dir, "canon", "CANON.md"), "two\n");
    assert.equal(checkReceipt(dir, then).kind, "altered");
    assert.match(receiptPanel(dir, then), /class="receipt broken"/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.ok(!page().includes("Receipt does not hold"), "every receipt on the real page holds");
});

test("F7: the folio reads only spine output, and no gate, hook, CI step or check reads the folio", () => {
  const allowed = new Set(["../core/spine.mjs", "../core/compose.mjs", "../core/journal.mjs", "../core/registry.mjs", "./story.mjs", "./folio-entry.mjs", "./folio.mjs"]);
  for (const rel of ["scripts/folio.mjs", "scripts/folio-server.mjs"]) {
    for (const m of fs.readFileSync(rel, "utf8").matchAll(/\bfrom\s+["']([^"']+)["']/g)) {
      assert.ok(m[1].startsWith("node:") || allowed.has(m[1]), `${rel} imports ${m[1]}, which is not spine output`);
    }
  }
  const readers = [];
  const scan = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) scan(full);
      else if (/\.(mjs|js|json|sh|ya?ml)$/.test(entry.name) || !entry.name.includes(".")) {
        const rel = path.relative(ROOT, full).split(path.sep).join("/");
        if (/^scripts\/folio/.test(rel)) continue;
        if (/folio/.test(fs.readFileSync(full, "utf8"))) readers.push(rel);
      }
    }
  };
  for (const dir of ["core", "gates", "scripts", ".github", ".githooks"]) if (fs.existsSync(dir)) scan(dir);
  assert.deepEqual(readers, [], "nothing that decides a verdict may read the folio");
  const verify = JSON.parse(fs.readFileSync("package.json", "utf8")).scripts.verify;
  assert.doesNotMatch(verify, /folio/, "verify does not run the folio");
});

test("F7: removing the folio from a copy of the repo changes no gate verdict", async () => {
  const copy = repoCopy("folio-remove-");
  try {
    execFileSync(process.execPath, [path.join(copy, "scripts", "folio.mjs"), "--root", copy], { cwd: copy, encoding: "utf8" });
    assert.ok(fs.existsSync(path.join(copy, "folio", "index.html")), "the copy has a built folio before removal");
    const opts = { config: path.join(copy, "gates", "continuity.gates.json"), root: copy, ledger: "", only: "", failOn: "", json: true };
    const verdicts = (run) => run.results.map((row) => [row.id, row.status]);
    const before = verdicts(await runGates(opts));
    // The page, its server and its provenance reader all go. Nothing that judges the story may notice.
    fs.rmSync(path.join(copy, "folio"), { recursive: true, force: true });
    for (const rel of ["scripts/folio-server.mjs", "scripts/folio-entry.mjs"]) fs.rmSync(path.join(copy, rel));
    const after = verdicts(await runGates(opts));
    assert.deepEqual(after, before);
    assert.ok(before.length >= 35, "every gate ran");
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
});

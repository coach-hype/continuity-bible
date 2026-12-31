/**
 * What this is: everything the viewer app window draws, from the one story object the main process sends.
 * Why it exists: a person must see each frame, each character and each problem without opening a file.
 * How to use it: it runs in the window. Story text always goes in as text, never as HTML.
 * Next step: to show a new fact, add it in lib/load-story.mjs first, then draw it here.
 */
const $ = (id) => document.getElementById(id);
const ui = { view: null, slug: null, take: 0, who: null, look: 0, angle: 0, thing: null, said: "", fresh: new Set(), judged: null, report: null, at: 0, busy: false };
let S = null, V = null, problem = null;

/** Make an element. Strings become text nodes, so story words can never run as code. */
function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split("."), el = document.createElement(name || "div");
  if (cls.length) el.className = cls.join(" ");
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v); else if (k === "class") el.className += ` ${v}`; else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false && x !== ""));
  return el;
}
const src = (p) => `${V.product.asset_scheme}://story/${p.file.split("/").map(encodeURIComponent).join("/")}?${(p.hash || "").slice(0, 12)}`;
const img = (p, alt) => (p?.there ? h("img", { src: src(p), alt, draggable: "false" }) : h("div.missing", {}, p ? "File missing" : "No picture yet"));
function mark(status, fresh) {
  const { mark: shape, tone } = V.statuses[status] || {};
  if (!shape) return null;
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), use = document.createElementNS(NS, "use");
  svg.setAttribute("class", `mark ${tone}${fresh ? " fresh" : ""}`); svg.setAttribute("viewBox", "0 0 100 100"); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", `#${shape}`); svg.append(use);
  return svg;
}
const statusText = (status) => V.statuses[status]?.label;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const scene = () => S.scenes.find((s) => s.slug === ui.slug) || S.scenes[0];
const shown = (s) => s.pictures[Math.min(ui.take, s.pictures.length - 1)];
const cover = (s) => s.pictures.find((p) => p.current && !V.statuses[p.status].skip_as_cover) || s.pictures[0];

function go(to) { Object.assign(ui, to, { said: "" }); if ("slug" in to) ui.fresh.delete(to.slug); draw(); }
const goScene = (slug) => go({ view: V.views.viewStory, slug, take: 0 });
const goCast = (who) => go({ view: V.views.viewCast, who, look: 0, angle: 0 });
const goTo = (g) => (g.view === V.views.viewStory ? goScene(g.id) : g.view === V.views.viewCast ? (S.cast.some((c) => c.id === g.id) ? goCast(g.id) : go({ view: V.views.viewWorld, thing: g.id })) : go({ view: g.view }));

function strip(lit) {
  return h("div.film", { role: "group", "aria-label": "Frames in reading order" }, S.scenes.map((s) => {
    const p = cover(s), here = ui.view === V.views.viewStory && s.slug === scene().slug, on = lit ? lit.includes(s.slug) : true;
    return h("button", { "aria-current": here ? "true" : null, class: lit ? (on ? "lit" : "dim") : "", onclick: () => goScene(s.slug), "aria-label": `Frame ${s.n}, ${s.title}. ${statusText(p?.status) || "No picture yet"}` },
      h("span.n", {}, `${s.n}`, ui.fresh.has(s.slug) && h("span.new", {}, "changed")), img(p, ""), h("span.t", {}, s.title), p && mark(p.status));
  }));
}

function storyView() {
  const s = scene(), p = shown(s);
  if (!s) return h("div.empty-state", {}, h("h1", {}, "No scenes yet"), h("p", {}, "The first scene your AI model adds shows up here."));
  const fact = (name, value, missing) => [h("dt", {}, name), h("dd", {}, value || h("span.gap", {}, missing))];
  const judge = async (verdict) => {
    if (ui.busy) return;
    const note = $("note")?.value || ""; ui.busy = true; ui.said = "Saving your mark…"; draw();
    const out = await window.bibler.judge(p.file, verdict, note).catch((e) => ({ ok: false, text: e.message }));
    ui.busy = false; ui.judged = out.ok ? p.file : null; ui.fresh.delete(s.slug); ui.said = out.ok ? `${statusText(verdict)}. Your mark is saved in the story.` : `Not saved. ${out.text.split("\n").pop()}`; draw(); ui.judged = null;
  };
  return h("div.story", {},
    h("div.desk", {},
      h("div.print", {},
        s.pictures.length > 1 && h("div.takes", { role: "group", "aria-label": "Pictures of this scene" }, s.pictures.map((x, i) => h("button", { "aria-pressed": String(x === p), onclick: () => go({ take: i }), title: statusText(x.status) }, img(x, `Picture ${i + 1}`), mark(x.status), !x.current && "Other take"))),
        h("figure", {}, img(p, s.about || s.title), p && mark(p.status, ui.judged === p.file))),
      h("div.facts", {},
        h("div", {}, h("p.soft", {}, s.part), h("h1", {}, s.title)),
        h("dl", {},
          fact("When", s.dayLabel && [s.dayLabel, s.time && `, ${s.time}`], "Not in the story files yet"),
          fact("Where", s.placeName, "Not in the story files yet"),
          fact(V.tabs.find((tab) => tab.role === "viewCast").label, s.people.length && h("ul", {}, s.people.map((c) => h("li", {}, c.known ? h("button.link", { onclick: () => goCast(c.id) }, c.name) : h("span.gap", {}, `${c.name} is not in the registry`), c.wears ? `: ${c.wears}` : c.known && h("span.gap", {}, " has no clothes set for this day")))), "Nobody named"),
          s.props.length ? fact("Props", s.props.map((x, i) => [i ? ", " : "", h("button.link", { onclick: () => go({ view: V.views.viewWorld, thing: x.id }) }, x.name)])) : []),
        p && h("div.verdict", {},
          h("strong", {}, statusText(p.status)), p.verdict && h("span.soft", {}, `by ${p.verdict.by.replace(/^[a-z]+:/, "")} on ${p.verdict.date}`),
          S.canJudge && p.recorded && p.there && p.status !== V.changed_status && [h("input", { id: "note", placeholder: "Why? (optional)", "aria-label": "Why, optional", maxlength: V.note_max }),
            Object.entries(V.verdicts).map(([verdict, v]) => h(`button.btn.${v.tone}`, { onclick: () => judge(verdict), disabled: ui.busy }, v.button))],
          h("span.said", { role: "status" }, ui.said)),
        h("div.prose", {}, s.paragraphs.map((t) => h("p", {}, t)), s.dialogue.map((d) => h("p", {}, h("i", {}, `${d.who}: `), d.text)), s.note && h("p.soft", {}, s.note)))),
    strip());
}

function castView() {
  const c = S.cast.find((x) => x.id === ui.who) || S.cast[0];
  if (!c) return h("div.empty-state", {}, h("h1", {}, "No characters yet"), h("p", {}, "People in the story's registry show up here."));
  const t = c.turns[Math.min(ui.look, c.turns.length - 1)], a = t?.angles[ui.angle], label = (x) => x.replaceAll("_", " ");
  const spin = turnBy;
  let from = null;
  const stage = t && h("div.stage", { onpointerdown: (e) => { from = e.clientX; }, onpointermove: (e) => { if (from !== null && Math.abs(e.clientX - from) > V.drag_px) { const by = e.clientX < from ? 1 : -1; from = null; spin(by); dragFrom = e.clientX; } } }, a.empty ? h("div.missing", {}, `No ${label(a.angle)} view yet`) : img(a, `${c.name}, ${label(a.angle)}`));
  return h("div.split", {},
    h("div.list", {}, S.cast.map((x) => h("button", { "aria-current": x === c ? "true" : null, onclick: () => goCast(x.id) }, x.name, h("small", {}, x.scenes.length ? plural(x.scenes.length, "scene") : "In no scene")))),
    h("div.sheet", {}, h("div.turn", {},
      h("div", {}, t ? [
        h("div.looks", {}, c.turns.map((x, i) => h("button.chip", { "aria-pressed": String(x === t), onclick: () => go({ look: i }) }, x.look[0].toUpperCase() + x.look.slice(1)))), stage,
        h("div.dial", { role: "group", "aria-label": "Turn the character" }, t.angles.map((x, i) => h("button", { class: x.empty ? "empty" : "", "aria-current": i === ui.angle ? "true" : null, onclick: () => go({ angle: i }), "aria-label": `${label(x.angle)}${x.empty ? ", empty" : ""}`, title: label(x.angle) }, V.dial[x.angle]))),
        h("p.soft", {}, a.empty ? `${label(a.angle)}: empty` : `${label(a.angle)}: ${(statusText(a.status) || a.status).toLowerCase()}. Drag to turn.`)] : h("div.stage", {}, h("div.missing", {}, `No turnaround for ${c.name} yet`))),
      h("div.stack", {},
        h("section", {}, h("h1", {}, c.name), c.role && h("p", {}, c.role)),
        c.look.length > 0 && h("section", {}, h("h2", {}, "Always looks like"), h("ul", {}, c.look.slice(0, V.looks_shown).map((x) => h("li", {}, x)))),
        c.never.length > 0 && h("section", {}, h("h2", {}, "Never"), h("p", {}, [c.never].flat().join(", "))),
        c.days.length > 0 && h("section", {}, h("h2", {}, "Clothes by story day"), h("ul.rows", {}, c.days.map((d) => h("li", {}, h("strong", {}, d.wears), h("br"), h("span.soft", {}, d.day))))),
        c.outfits.length > 0 && h("section", {}, h("h2", {}, "Outfits"), h("ul.rows", {}, c.outfits.map((o) => h("li", {}, h("strong", {}, o.name), " ", o.colours.map((x) => h("span.sw", { style: `background:${x}`, title: x })), h("br"), h("span.soft", {}, o.layers.join(", "))))))
      )),
      (c.faces.length > 0 || c.hands) && h("div.faces", {}, [...c.faces, c.hands].filter(Boolean).map((f) => h("figure", {}, img(f, `${c.name}, ${f.label}`), h("figcaption", {}, f.label)))),
      c.scenes.length > 0 && h("p", { style: "margin-top:22px" }, h("button.link", { onclick: () => goScene(c.scenes[0]) }, `See ${c.name} in the story`))));
}

function worldView() {
  const all = [...S.things, ...S.places], pick = all.find((x) => x.id === ui.thing);
  const item = (x, extra) => h("button.item", { "aria-pressed": String(x === pick), onclick: () => go({ thing: x === pick ? null : x.id }) }, h("strong", {}, x.name), h("div.soft", {}, [x.look].flat().join(", ") || "No look written yet"), extra, x.never?.length > 0 && h("div.soft", {}, `Never: ${x.never.join(", ")}`), h("div", { class: x.scenes.length ? "" : "gap" }, x.scenes.length ? `In ${plural(x.scenes.length, "scene")}` : "No scene names it yet"));
  return h("div.world", {}, h("div.cols", {},
    h("section", {}, h("h2", {}, "Props and companions"), S.things.length ? S.things.map((x) => item(x, x.meaning && h("div", {}, x.meaning))) : h("p.gap", {}, "None in the story files yet")),
    h("section", {}, h("h2", {}, "Places"), S.places.length ? S.places.map((x) => item(x, Object.entries(x.views || {}).map(([k, v]) => h("div.soft", {}, `Looking ${k}: ${v}`)))) : h("p.gap", {}, "None in the story files yet")),
    h("section", {}, h("h2", {}, "Time period"), S.setting ? h("div.item", {}, h("strong", {}, S.setting.period.label), h("div", {}, `${S.setting.period.from} to ${S.setting.period.to}`), h("div.soft", {}, `Never: ${S.setting.never.join(", ")}`)) : h("p.gap", { style: "margin-top:8px" }, "Not set. Nothing stops a picture from showing the wrong decade."))),
  strip(pick ? pick.scenes : null));
}

function copyFix(list, button) {
  window.bibler.copy(["Fix these in my story files, then run the check again. If a fact is not written anywhere, ask me. Never guess it.", ...list.map((c) => `- ${c.where}: ${c.fix}`)].join("\n"));
  const old = button.textContent; button.textContent = "Copied. Paste it to your model"; setTimeout(() => { button.textContent = old; }, V.copied_ms);
}
/** Problems of these kinds share one heading, and each row says who it is about. */
const GROUPED = { clothes: "Clothes not set for a day", turnaround: "Turnarounds not finished" };
function checksView() {
  const groups = new Map();
  for (const c of S.checks) { const k = `${c.level}:${GROUPED[c.kind] || c.title}`; groups.set(k, [...(groups.get(k) || []), c]); }
  const breaks = S.checks.filter((c) => c.level === "break").length, gaps = S.checks.length - breaks;
  return h("div.checks", {}, h("div", {},
    h("h1", {}, breaks ? `${breaks} ${breaks === 1 ? "thing is" : "things are"} broken` : "Nothing is broken"),
    h("p.soft", {}, gaps ? `${gaps} facts are missing. They do not stop you, but they cannot be checked until they are written down.` : "No facts are missing."),
    h("p", { style: "margin-top:14px" }, h("button.btn", { disabled: ui.busy, onclick: async () => { ui.busy = true; draw(); ui.report = await window.bibler.check(); ui.busy = false; draw(); } }, ui.busy ? "Checking…" : "Run the full story check")),
    ui.report && h("pre", { role: "status" }, ui.report.text || (ui.report.ok ? "Passed" : "Failed")),
    [...groups].map(([k, list]) => h(`section.group${list[0].level === "break" ? ".break" : ""}`, {},
      h("header", {}, h("h2", {}, `${k.slice(k.indexOf(":") + 1)}${list.length > 1 ? ` (${list.length})` : ""}`), h("button.link", { onclick: (e) => copyFix(list, e.currentTarget) }, "Copy the fix")),
      h("p.soft", {}, GROUPED[list[0].kind] ? "" : list[0].why),
      list.length > 1 && !GROUPED[list[0].kind]
        ? h("div.chips", {}, list.map((c) => h("button.chip", { onclick: () => goTo(c.go) }, c.where)))
        : h("ul", {}, list.map((c) => h("li", {}, h("span", {}, c.where, GROUPED[c.kind] && h("span.soft", {}, `: ${c.why}`)), h("button.link", { onclick: () => goTo(c.go) }, "Show me"))))))));
}

let dragFrom = null;
function draw() {
  const film = document.querySelector(".film")?.scrollLeft, note = $("note")?.value, sheet = document.querySelector(".sheet, .cols, .checks")?.scrollTop, was = draw.key, focus = document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent;
  $("tabs").replaceChildren(...V.tabs.map(({ id, label: name }, i) => h("button", { "aria-current": ui.view === id ? "page" : null, title: `Press ${i + 1}`, onclick: () => go({ view: id }) }, name, id === V.views.viewChecks && S?.checks.length > 0 && h("b", {}, S.checks.length))));
  $("folder").textContent = S ? S.title : "Open a story";
  $("folder").onclick = () => window.bibler.open();
  $("banner").hidden = !problem;
  if (problem) $("banner").replaceChildren(h("strong", {}, `${problem.file}: ${problem.why}. `), problem.fix, S && " You are looking at the last good version.");
  $("credit").hidden = !S?.credit;
  if (S?.credit) { $("credit").textContent = S.credit.line; $("credit").onclick = () => window.bibler.credit(); }
  const views = { [V.views.viewStory]: storyView, [V.views.viewCast]: castView, [V.views.viewWorld]: worldView, [V.views.viewChecks]: checksView };
  const view = S ? views[ui.view]() : h("div.empty-state", {}, h("h1", {}, "Open a story to see it"), h("p", {}, `Pick the folder that holds ${V.product.layout_file}. The viewer reads your files where they are and does not move them.`), h("button.btn", { onclick: () => window.bibler.open() }, "Open a story folder"));
  $("view").replaceChildren(view);
  draw.key = `${ui.view}:${ui.slug}:${ui.who}`;
  const strip = document.querySelector(".film");
  if (strip) { strip.style.scrollBehavior = "auto"; strip.scrollLeft = film || 0; strip.style.scrollBehavior = ""; const cur = strip.querySelector("[aria-current], .lit"); if (cur && (cur.offsetLeft < strip.scrollLeft || cur.offsetLeft + cur.offsetWidth > strip.scrollLeft + strip.clientWidth)) strip.scrollLeft = cur.offsetLeft - strip.clientWidth / 2; }
  if (was === draw.key) { if (note && $("note")) $("note").value = note; const el = document.querySelector(".sheet, .cols, .checks"); if (el && sheet) el.scrollTop = sheet; }
  if (focus) [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") || b.textContent) === focus)?.focus({ preventScroll: true });
  tick();
}
function tick() {
  const s = Math.round((Date.now() - ui.at) / 1000);
  $("live").className = problem ? "stale" : "";
  $("live").textContent = !S ? "" : problem ? "Paused on the last good version" : `Live. Updated ${s < V.just_now_s ? "just now" : s < 60 ? `${s} seconds ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : "over an hour ago"}`;
}
/** Turn the character by one view, round and round. */
function turnBy(by) { const n = V.angles.length; go({ angle: (ui.angle + by + n) % n }); }
addEventListener("pointerup", () => { dragFrom = null; });
addEventListener("pointermove", (e) => { if (dragFrom !== null && ui.view === V.views.viewCast && Math.abs(e.clientX - dragFrom) > V.drag_px) { const by = e.clientX < dragFrom ? 1 : -1; dragFrom = e.clientX; turnBy(by); } });
addEventListener("keydown", (e) => {
  if (!S || e.metaKey || e.ctrlKey || e.altKey || e.target.tagName === "INPUT") return;
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (step) { e.preventDefault(); if (ui.view === V.views.viewCast) turnBy(step); else if (ui.view === V.views.viewStory) { const i = S.scenes.indexOf(scene()) + step; if (S.scenes[i]) goScene(S.scenes[i].slug); } }
  else if (V.tabs[e.key - 1]) go({ view: V.tabs[e.key - 1].id });
  else if (e.key === " " && ui.view === V.views.viewStory && e.target.tagName !== "BUTTON") { e.preventDefault(); const n = scene().pictures.length; if (n > 1) go({ take: (ui.take + 1) % n }); }
});
function take(s) {
  const same = S && s.story && S.folder === s.story.folder;
  if (!same) Object.assign(ui, { slug: null, who: null, thing: null, take: 0, report: null, fresh: new Set() });
  V = s.vocab; document.title = V.product.name; if (!ui.view) ui.view = V.views.viewStory; S = s.story; problem = s.problem; ui.at = s.at; for (const x of s.changed) ui.fresh.add(x);
  if (S && !ui.slug) ui.slug = S.scenes[0]?.slug;
  draw();
}
window.bibler.onState(take);
take(await window.bibler.state());
setInterval(tick, V.clock_ms);

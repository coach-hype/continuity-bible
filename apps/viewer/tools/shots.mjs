/**
 * What this is: opens the real app on a story, uses it like a person, and saves shots of each view.
 * Why it exists: a passing test does not show how a window looks.
 * How to use it: npx electron tools/shots.mjs <story folder> <output folder>. Use a copy of a story, because it saves a verdict.
 * Next step: open the pictures and look at them.
 */
import { app, BrowserWindow } from "electron";
import fs from "node:fs";
import path from "node:path";
import { VOCAB } from "../lib/vocabulary.mjs";
const T = VOCAB.shots, [yes] = Object.values(VOCAB.verdicts);
const [story, out] = process.argv.slice(2).filter((a) => !a.endsWith("shots.mjs") && !a.startsWith("-")).slice(-2).map((p) => path.resolve(p));
process.argv = [process.argv[0], "main.mjs", story];
process.env[VOCAB.env.data] = path.join(out, "data"); process.env[VOCAB.env.hidden] = "";
fs.mkdirSync(out, { recursive: true });
// Electron is not ready until this file has loaded, so nothing here may wait at the top level.
import("../main.mjs").then(() => app.whenReady()).then(run).catch((e) => { console.error(e); app.exit(1); });
async function run() {
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(T.start_ms);
const w = BrowserWindow.getAllWindows()[0], errors = [];
w.webContents.on("console-message", (e) => { if (e.level === "error" || e.level === "warning") errors.push(e.message); });
const js = (code) => w.webContents.executeJavaScript(code, true);
const shot = async (name) => { await wait(T.settle_ms); fs.writeFileSync(path.join(out, `${name}.png`), (await w.webContents.capturePage()).toPNG()); };
const key = (keyCode) => { w.webContents.sendInputEvent({ type: "keyDown", keyCode }); w.webContents.sendInputEvent({ type: "keyUp", keyCode }); };
const click = (text) => js(`(() => { const b = [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith(${JSON.stringify(text)})); if (!b) return false; b.click(); return true; })()`);
await shot("1-story");
for (let i = 0; i < 9; i++) key("Right"); await shot("2-frame-10");
const at = () => js(`document.querySelector(".facts h1")?.textContent`), before = await at(), found = await click(yes.button);
for (let i = 0; i < T.polls && !(await js(`/saved/i.test(document.querySelector(".said")?.textContent)`)); i++) await wait(T.poll_ms);
const said = await js(`document.querySelector(".said")?.textContent`); await shot("3-approved");
key("2"); await shot("4-cast"); key("Right"); await shot("5-cast-empty-angle");
key("3"); await wait(T.settle_ms); await js(`document.querySelector(".item")?.click()`); await shot("6-world");
key("4"); await shot("7-checks");
const layoutPath = path.join(story, VOCAB.product.layout_file);
const layout = JSON.parse(fs.readFileSync(layoutPath, "utf8"));
const scenesRel = layout?.scenes?.file || "story/scenes.json";
const scenes = path.join(story, scenesRel);
const good = fs.readFileSync(scenes, "utf8");
fs.writeFileSync(scenes, good.replace(before, "A Live Edit")); await wait(T.settle_ms); key("1"); await shot("8-live-edit");
fs.writeFileSync(scenes, good.slice(0, good.length >> 1)); await wait(T.settle_ms); await shot("9-broken-file");
fs.writeFileSync(scenes, good); w.setSize(T.small.width, T.small.height); await wait(T.settle_ms); await shot("10-small");
console.log(JSON.stringify({ errors, before, found, said, title: await js("document.title"), node: await js("typeof require + typeof process") }));
app.exit(0);
}

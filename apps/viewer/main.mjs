/**
 * What this is: the Story Bibler viewer's main process. It opens the window, reads the story and watches its files.
 * Why it exists: pictures and problems must show up by themselves while an AI model works on the story.
 * How to use it: npm start, or npm start -- <story folder>. It writes one thing, a person's verdict, through the checked writer.
 * Next step: what the window draws is in ui/app.js; what it is given is in lib/load-story.mjs.
 */
import { app, BrowserWindow, clipboard, dialog, ipcMain, net, powerMonitor, protocol, session, shell } from "electron";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LAYOUT_NAME, loadStory } from "./lib/load-story.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = app.isPackaged ? path.join(process.resourcesPath, "engine") : path.resolve(HERE, "../..");
app.setName("Story Bibler");
if (process.env.STORY_BIBLER_DATA) app.setPath("userData", process.env.STORY_BIBLER_DATA);
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
const settings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), "utf8")); } catch { return {}; } };

protocol.registerSchemesAsPrivileged([{ scheme: "story-asset", privileges: { standard: true, secure: true } }]);

let win, folder, story = null, problem = null, watcher, timer, before = new Map();
const mark = (s) => JSON.stringify([s.pictures.map((p) => [p.hash, p.status, p.verdict]), s.title, s.paragraphs, s.people, s.props, s.place, s.day]);
const state = (changed = []) => ({ story, problem, changed, at: Date.now() });

/** Read the files again. A broken file keeps the last good story and says what is wrong. */
function reload() {
  if (!folder) return;
  let changed = [];
  try {
    const next = loadStory(folder), after = new Map(next.scenes.map((s) => [s.slug, mark(s)]));
    if (story?.folder === next.folder) changed = next.scenes.filter((s) => before.get(s.slug) !== after.get(s.slug)).map((s) => s.slug);
    before = after; story = next; problem = null;
  } catch (e) { problem = { file: e.file || LAYOUT_NAME, why: e.why || e.message, fix: e.fix || "Fix the file. The view updates by itself." }; }
  win?.webContents.send("state", state(changed));
}
/** Wait until files have been still for 200 ms, so a half-written file is not read. */
const soon = () => { clearTimeout(timer); timer = setTimeout(reload, 200); };

function open(dir) {
  watcher?.close(); folder = dir; story = null; problem = null;
  reload();
  try { watcher = fs.watch(story?.root || dir, { recursive: true }, (_, name) => { if (!/(^|\/)(\.git|node_modules)(\/|$)/.test(String(name))) soon(); }); } catch { /* the window's focus check still reloads */ }
  if (story) { fs.mkdirSync(app.getPath("userData"), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify({ ...settings(), folder: dir })); }
}

/** Run one of the engine's own scripts in the story folder and hand back what it printed. */
const engine = (script, args) => new Promise((done) => {
  const run = spawn(process.execPath, [path.join(ENGINE, "scripts", script), ...args], { cwd: story.folder, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
  let text = "";
  run.stdout.on("data", (d) => { text += d; }); run.stderr.on("data", (d) => { text += d; });
  run.on("error", (e) => done({ ok: false, text: e.message }));
  run.on("close", (code) => done({ ok: code === 0, text: text.trim() }));
});

ipcMain.handle("state", () => state());
ipcMain.handle("open", async () => {
  const pick = await dialog.showOpenDialog(win, { title: "Open a story folder", message: `Pick the folder that holds ${LAYOUT_NAME}`, properties: ["openDirectory"] });
  if (!pick.canceled) open(pick.filePaths[0]);
});
ipcMain.handle("judge", async (_, { file, verdict, note }) => {
  const known = story?.scenes.flatMap((s) => s.pictures).find((p) => p.file === file);
  if (!known || !["approved", "rejected"].includes(verdict)) return { ok: false, text: "That picture is not in this story." };
  const out = await engine("mutate.mjs", ["judge-picture", "--layout", LAYOUT_NAME, "--file", file, "--verdict", verdict, "--author", `human:${os.userInfo().username}`, "--reason", String(note || "").trim().slice(0, 500) || `Marked ${verdict} in the viewer`]);
  reload();
  // Say "saved" only when the story, read again from disk, holds the mark.
  const now = story?.scenes.flatMap((s) => s.pictures).find((p) => p.file === file);
  return out.ok && now?.status !== verdict ? { ok: false, text: "The story does not show the mark. Try again." } : out;
});
ipcMain.handle("check", () => (story ? engine("mutate.mjs", ["verify", "--layout", LAYOUT_NAME]) : { ok: false, text: "Open a story first." }));
ipcMain.handle("copy", (_, text) => clipboard.writeText(String(text)));
ipcMain.handle("credit", () => { if (story?.credit) shell.openExternal(story.credit.url); });

app.whenReady().then(() => {
  // Only pictures the story names can be loaded, and never one that a link leads out of the folder.
  protocol.handle("story-asset", (request) => {
    const rel = decodeURIComponent(new URL(request.url).pathname.slice(1));
    if (!story?.files.includes(rel)) return new Response("not in this story", { status: 404 });
    const file = fs.realpathSync(path.join(story.root, rel));
    if (path.relative(story.root, file).startsWith("..")) return new Response("outside the story", { status: 403 });
    return net.fetch(pathToFileURL(file).href);
  });
  session.defaultSession.setPermissionRequestHandler((_, __, answer) => answer(false));
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 760, minHeight: 560, show: !process.env.STORY_BIBLER_HIDDEN, backgroundColor: "#dfe5e3", titleBarStyle: "hiddenInset", trafficLightPosition: { x: 18, y: 20 },
    webPreferences: { preload: path.join(HERE, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.on("focus", soon);
  powerMonitor.on("resume", soon);
  const asked = process.argv.slice(app.isPackaged ? 1 : 2).find((a) => !a.startsWith("-"));
  const samples = path.join(app.getPath("appData"), "Story Bibler", "samples");
  const sample = fs.existsSync(samples) ? fs.readdirSync(samples).map((n) => path.join(samples, n)).find((d) => fs.existsSync(path.join(d, LAYOUT_NAME))) : null;
  const start = [asked && path.resolve(asked), settings().folder, sample].find((d) => d && fs.existsSync(path.join(d, LAYOUT_NAME)));
  if (start) open(start);
  win.loadFile(path.join(HERE, "ui/index.html"));
});
app.on("window-all-closed", () => app.quit());

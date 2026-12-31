/**
 * What this is: builds Story Bibler.app for this Mac from the Electron copy npm installed.
 * Why it exists: a person opens the viewer by its icon, not from a terminal. It uses no packaging tool, so there is less to trust.
 * How to use it: npm run app -- <output folder>. The app holds its own copy of the engine, so it works without this repo.
 * Next step: open the app. To give it to other people it must first be signed with an Apple developer account.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, "../..");
const out = path.resolve(process.argv[2] || path.join(here, "dist")), target = path.join(out, "Story Bibler.app"), res = path.join(target, "Contents/Resources");
const { version } = JSON.parse(fs.readFileSync(path.join(here, "package.json"), "utf8"));
const plist = (key, value) => execFileSync("plutil", ["-replace", key, "-string", value, path.join(target, "Contents/Info.plist")]);
const copy = (from, to) => fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });

if (fs.existsSync(target)) {
  const id = execFileSync("plutil", ["-extract", "CFBundleIdentifier", "raw", path.join(target, "Contents/Info.plist")], { encoding: "utf8" }).trim();
  if (id !== "app.storybibler.viewer") { console.error(`${target} is another app, so it stays. Fix: give a different output folder.`); process.exit(1); }
  fs.rmSync(target, { recursive: true });
}
fs.mkdirSync(out, { recursive: true });
copy(path.join(here, "node_modules/electron/dist/Electron.app"), target);
fs.renameSync(path.join(target, "Contents/MacOS/Electron"), path.join(target, "Contents/MacOS/Story Bibler"));
for (const [k, v] of Object.entries({ CFBundleExecutable: "Story Bibler", CFBundleName: "Story Bibler", CFBundleDisplayName: "Story Bibler", CFBundleIdentifier: "app.storybibler.viewer", CFBundleIconFile: "icon.icns", CFBundleShortVersionString: version, CFBundleVersion: version })) plist(k, v);
fs.rmSync(path.join(res, "default_app.asar"), { force: true });
fs.copyFileSync(path.join(here, "icon.icns"), path.join(res, "icon.icns"));
for (const name of ["main.mjs", "preload.cjs", "package.json", "lib", "ui"]) copy(path.join(here, name), path.join(res, "app", name));
for (const name of ["scripts", "core", "schemas", "package.json"]) copy(path.join(repo, name), path.join(res, "engine", name));
execFileSync("codesign", ["--force", "--deep", "--sign", "-", target], { stdio: "ignore" });
console.log(target);

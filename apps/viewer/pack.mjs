/**
 * What this is: the viewer's pack script. It makes a Mac app from the Electron copy npm installed.
 * Why it exists: a person opens the viewer by its icon, not from a terminal. It uses no pack tool, so there is less to trust.
 * How to use it: npm run app -- <output folder>. The app holds its own copy of the engine, so it works without this repo.
 * Next step: open the app. To give it to other people it must first be signed with an Apple developer account.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ENGINE, VOCAB } from "./lib/vocabulary.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), repo = ENGINE, { product } = VOCAB;
const out = path.resolve(process.argv[2] || path.join(here, "dist")), target = path.join(out, `${product.name}.app`), info = path.join(target, "Contents/Info.plist"), res = path.join(target, "Contents/Resources");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const { version, main } = readJson(path.join(here, "package.json")), inRepo = path.relative(repo, here);
const plist = (key, value) => execFileSync("plutil", ["-replace", key, "-string", value, info]);
const copy = (from, to) => fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });

if (fs.existsSync(target)) {
  const id = execFileSync("plutil", ["-extract", "CFBundleIdentifier", "raw", info], { encoding: "utf8" }).trim();
  if (id !== product.app_id) { console.error(`${target} was not replaced. Why: it is another app (${id}). Fix: give a different output folder.`); process.exit(1); }
  fs.rmSync(target, { recursive: true });
}
fs.mkdirSync(out, { recursive: true });
copy(path.join(here, "node_modules/electron/dist/Electron.app"), target);
fs.renameSync(path.join(target, "Contents/MacOS/Electron"), path.join(target, "Contents/MacOS", product.name));
const icon = "icon.icns";
for (const [k, v] of Object.entries({ CFBundleExecutable: product.name, CFBundleName: product.name, CFBundleDisplayName: product.name, CFBundleIdentifier: product.app_id, CFBundleIconFile: icon, CFBundleShortVersionString: version, CFBundleVersion: version })) plist(k, v);
fs.rmSync(path.join(res, "default_app.asar"), { force: true });
fs.copyFileSync(path.join(here, icon), path.join(res, icon));
// The app keeps the repo's own folders, so every path in the code is the same in both.
for (const name of product.engine_files) copy(path.join(repo, name), path.join(res, "app", name));
for (const name of VOCAB.app_files) copy(path.join(here, name), path.join(res, "app", inRepo, name));
fs.writeFileSync(path.join(res, "app/package.json"), JSON.stringify({ ...readJson(path.join(repo, "package.json")), main: path.join(inRepo, main) }, null, 2));
execFileSync("codesign", ["--force", "--deep", "--sign", "-", target], { stdio: "ignore" });
console.log(target);

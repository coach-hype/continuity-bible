#!/usr/bin/env node
// WHAT IS THIS: the Continuity Bible recorder. A local web page for voicing any story world,
//   section by section, with background audio cleanup and transcripts.
// PURPOSE: one recorder for every project. Each project points it at its own content with a
//   recorder.json (see SPEC.md and recorder.schema.json); nothing here names a project.
// NEXT STEP: node recorder/serve.mjs --project ~/path/to/recorder.json   (add --phone for Tailscale)

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const values = (n) => argv.flatMap((a, i) => (a === n ? [argv[i + 1]] : [])).filter(Boolean);
const one = (n) => values(n)[0];
const home = (p) => (p && p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);

if (flag('--help') || flag('-h')) {
  console.log(`NAME
  continuity-recorder: voice any story world section by section, cleaned and transcribed

PURPOSE
  Reads each project's recorder.json, lists its sections with their details and voice slots,
  and records or takes uploads per slot. Each take is saved raw, then in the background:
    1. clean audio: ElevenLabs voice isolation (key from ELEVENLABS_API_KEY or the env file, read at use time),
       else DeepFilterNet (deepFilter), else ffmpeg noise reduction; then ffmpeg loudness -16 LUFS
    2. transcribe: the command in recorder.json "transcribe.command" (default: whisper CLI)
    3. clean transcript: "transcript_clean.command" if set, else built-in rules
       (fillers and "let's try that again" asides removed, repeated lines keep the last take)

USAGE
  node recorder/serve.mjs --project FILE [--project FILE ...] [--port 4747] [--out DIR] [--phone] [--no-open]
  Projects can also come from RECORDER_PROJECTS (colon-separated) or recorder/projects.local.json
  (a JSON list of paths; git-ignored, machine-specific).
  --phone   shares the page on your tailnet only, with: tailscale serve --bg <port>
  --phone-off  stops that sharing and exits.

  Output: --out, else RECORDINGS_DIR, else "out" in projects.local.json, else Documents/recordings in your home folder.
  projects.local.json may also be an object: {"projects": [...], "out": "...", "env_file": "..."}.
  The env file (RECORDER_ENV_FILE or "env_file") is where the ElevenLabs key is looked up.

RECOMMENDED NEXT STEP
  Start it with your projects, open a section, press Record on a slot.`);
  process.exit(0);
}

const PORT = Number(one('--port') || process.env.PORT || 4747);
if (flag('--phone-off')) { const r = spawnSync('tailscale', ['serve', '--https=443', 'off'], { stdio: 'inherit' }); process.exit(r.status ?? 1); }

// Machine-specific settings live in recorder/projects.local.json (git-ignored): a list of
// recorder.json paths, or { "projects": [...], "out": "...", "env_file": "..." }.
const LOCAL_FILE = path.join(HERE, 'projects.local.json');
const LOCAL = (() => { if (!fs.existsSync(LOCAL_FILE)) return {}; const j = JSON.parse(fs.readFileSync(LOCAL_FILE, 'utf8')); return Array.isArray(j) ? { projects: j } : j; })();
const OUT = path.resolve(home(one('--out') || process.env.RECORDINGS_DIR || LOCAL.out || path.join(os.homedir(), 'Documents', 'recordings')));
const ENV_FILE = home(process.env.RECORDER_ENV_FILE || LOCAL.env_file || '');
const has = (cmd, a = ['-version']) => spawnSync(cmd, a, { stdio: 'ignore' }).status === 0;
const HAS_FFMPEG = has('ffmpeg');
const HAS_DEEPFILTER = has('deepFilter', ['--help']);

// ---------- projects ----------
function projectPaths() {
  let list = values('--project');
  if (!list.length && process.env.RECORDER_PROJECTS) list = process.env.RECORDER_PROJECTS.split(':');
  if (!list.length && Array.isArray(LOCAL.projects)) list = LOCAL.projects;
  return list.map((p) => path.resolve(home(p)));
}
function loadProjects() {
  const out = [];
  for (const file of projectPaths()) {
    const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!cfg.world || !/^[\w.\-]+$/.test(cfg.world)) throw new Error(`${file}: "world" must be a simple id`);
    out.push({ ...cfg, file, root: path.dirname(file) });
  }
  if (!out.length) throw new Error('No projects. Pass --project path/to/recorder.json (see --help).');
  return out;
}
let PROJECTS = [];
const project = (world) => PROJECTS.find((p) => p.world === world);

// ---------- section sources ----------
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'slot';
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const get = (obj, keyPath) => String(keyPath || '').split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

function globToRegex(glob) {
  return new RegExp('^' + glob.split('/').map((part) => esc(part).replace(/\\\*\\\*/g, '.*').replace(/\\\*/g, '[^/]*')).join('/') + '$');
}
async function walk(dir, base = dir) {
  const out = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p, base))); else out.push(path.relative(base, p));
  }
  return out;
}

function slotsFor(p, text) {
  const s = p.slots || {};
  const slots = (s.always || [{ id: 'full-narration', label: 'Full narration' }]).map((x) => ({ key: slug(x.id), label: x.label || x.id }));
  if (s.marked && text) {
    // "marked" is a pattern like "[SPEAKER: ...]": the "..." becomes the slot label
    const [pre, post] = s.marked.split('...');
    const re = new RegExp(esc(pre) + '\\s*([^\\n]+?)\\s*' + esc(post || ''), 'g');
    const seen = new Map();
    for (const m of text.matchAll(re)) {
      const label = m[1].replace(/\.$/, '');
      let key = slug(label);
      const n = (seen.get(key) || 0) + 1; seen.set(key, n); if (n > 1) key = `${key}-${n}`;
      slots.push({ key, label });
    }
  }
  return slots;
}

async function listSections(p) {
  const src = p.sections || {};
  if (src.from === 'files') {
    const re = globToRegex(src.glob || '**/*.md');
    const files = (await walk(p.root)).filter((f) => re.test(f.split(path.sep).join('/'))).sort();
    const out = [];
    for (const f of files) {
      const text = await fsp.readFile(path.join(p.root, f), 'utf8');
      const name = path.basename(f).replace(/\.[^.]+$/, '');
      const id = (src.id_pattern ? (name.match(new RegExp(src.id_pattern)) || [name])[0] : name);
      const title = (text.match(/^#\s+(.+)$/m) || [, name.replace(/[_-]/g, ' ')])[1].trim();
      out.push({ id: slug(id).toUpperCase(), title, details: text, detailsFormat: 'markdown', file: f, slots: slotsFor(p, text) });
    }
    return out;
  }
  if (src.from === 'json-list') {
    const data = JSON.parse(await fsp.readFile(path.join(p.root, src.file), 'utf8'));
    const items = src.list ? get(data, src.list) : data;
    if (!Array.isArray(items)) throw new Error(`${p.file}: sections.list does not point to a list`);
    return items.map((it, i) => {
      const id = String(get(it, src.id || 'id') ?? i + 1);
      const details = (src.details || []).map((k) => [k, get(it, k)]).filter(([, v]) => v != null && v !== '')
        .map(([k, v]) => `**${k}:** ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n\n');
      const image = src.image ? get(it, src.image) : null;
      return { id: slug(id).toUpperCase(), title: String(get(it, src.title || 'title') ?? id), details, detailsFormat: 'markdown',
               image: image ? String(image) : null, slots: slotsFor(p, details) };
    });
  }
  throw new Error(`${p.file}: sections.from must be "files" or "json-list"`);
}

async function promptsFor(p, sectionId) {
  if (!p.prompts) return [];
  const re = globToRegex(p.prompts);
  const n = Number((sectionId.match(/\d+/) || [NaN])[0]);
  const out = [];
  for (const f of (await walk(p.root)).filter((x) => re.test(x.split(path.sep).join('/')))) {
    for (const line of (await fsp.readFile(path.join(p.root, f), 'utf8')).split('\n')) {
      const m = line.match(/^\s*[-*]\s*\**\s*([A-Za-z]*)(\d+)(?:\s*(?:-|to|–)\s*[A-Za-z]*(\d+))?([^:]*):\**\s*(.+)$/);
      if (!m) continue;
      const a = Number(m[2]), b = m[3] ? Number(m[3]) : a;
      if (n >= a && n <= b) out.push(m[5].trim());
    }
  }
  return out;
}

// ---------- takes (one folder per take; the folder tree is the index) ----------
const takeDir = (t) => path.join(OUT, t.world, t.section, t.slot, t.id);
async function writeTake(t) {
  await fsp.mkdir(takeDir(t), { recursive: true });
  const f = path.join(takeDir(t), 'take.json');
  await fsp.writeFile(f + '.tmp', JSON.stringify(t, null, 2)); await fsp.rename(f + '.tmp', f);
  broadcast({ type: 'take', take: t });
  return t;
}
async function listTakes(world, section) {
  const dir = path.join(OUT, world, section);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const slotName of await fsp.readdir(dir)) {
    const sd = path.join(dir, slotName);
    if (!(await fsp.stat(sd)).isDirectory()) continue;
    for (const id of await fsp.readdir(sd)) {
      const f = path.join(sd, id, 'take.json');
      if (fs.existsSync(f)) out.push(JSON.parse(await fsp.readFile(f, 'utf8')));
    }
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

// ---------- stages ----------
function elevenKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY;
  if (!ENV_FILE) return null;
  try {
    const env = fs.readFileSync(ENV_FILE, 'utf8');
    for (const name of ['ELEVENLABS_API_KEY', 'ELEVEN_LABS_API_KEY', 'ELEVEN_API_KEY', 'XI_API_KEY']) {
      const m = env.match(new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*["']?([^"'\\n#]+)`, 'm'));
      if (m) return m[1].trim();
    }
  } catch {}
  return null;
}
function run(cmd, args, opts = {}) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('error', rej);
    p.on('close', (c) => (c === 0 ? res(out) : rej(new Error(`${cmd} failed: ${err.trim().split('\n').slice(-3).join(' ')}`))));
  });
}
const fill = (tpl, vars) => tpl.map((a) => a.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? ''));

async function cleanAudio(t, dir) {
  const raw = path.join(dir, t.raw);
  const work = path.join(dir, 'work.wav');
  const notes = [];
  let src = raw;
  if (HAS_FFMPEG) { await run('ffmpeg', ['-y', '-i', raw, '-ac', '1', '-ar', '48000', work]); src = work; }
  let denoised = false;
  const key = elevenKey();
  if (key) {
    try {
      const form = new FormData();
      form.append('audio', new Blob([await fsp.readFile(src)]), path.basename(src));
      const r = await fetch('https://api.elevenlabs.io/v1/audio-isolation', { method: 'POST', headers: { 'xi-api-key': key }, body: form });
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 160)}`);
      const iso = path.join(dir, 'isolated.mp3'); await fsp.writeFile(iso, Buffer.from(await r.arrayBuffer()));
      src = iso; denoised = true; notes.push('ElevenLabs voice isolation');
    } catch (e) { notes.push(`ElevenLabs skipped (${e.message})`); }
  } else notes.push('ElevenLabs skipped (no key)');
  if (!denoised && HAS_DEEPFILTER && src === work) {
    try { await run('deepFilter', [work, '-o', dir]); const df = fs.readdirSync(dir).find((f) => /work.*DeepFilter/i.test(f));
      if (df) { src = path.join(dir, df); denoised = true; notes.push('DeepFilterNet'); } } catch (e) { notes.push(`DeepFilterNet skipped (${e.message})`); }
  }
  if (!HAS_FFMPEG) { notes.push('ffmpeg missing: audio left as captured'); return { clean: null, notes }; }
  const filters = (denoised ? [] : ['highpass=f=80', 'afftdn=nf=-25']).concat('loudnorm=I=-16:TP=-1.5:LRA=11');
  if (!denoised) notes.push('ffmpeg noise reduction');
  await run('ffmpeg', ['-y', '-i', src, '-af', filters.join(','), '-ac', '1', '-ar', '48000', path.join(dir, 'clean.wav')]);
  notes.push('ffmpeg loudness -16 LUFS');
  for (const f of fs.readdirSync(dir)) if (/^(work|isolated)/.test(f)) await fsp.rm(path.join(dir, f), { force: true });
  return { clean: 'clean.wav', notes };
}

async function transcribe(p, dir, audioFile) {
  const tpl = (p.transcribe && p.transcribe.command) || ['whisper', '{input}', '--model', 'small', '--output_format', 'json', '--output_dir', '{dir}'];
  const tmp = path.join(dir, 'stt'); await fsp.mkdir(tmp, { recursive: true });
  const [cmd, ...args] = fill(tpl, { input: path.join(dir, audioFile), dir: tmp });
  try { await run(cmd, args); }
  catch (e) { throw new Error(e.code === 'ENOENT' ? `${cmd} is not installed. Install Whisper (pipx install openai-whisper) or set transcribe.command in recorder.json.` : e.message); }
  const json = fs.readdirSync(tmp).find((f) => f.endsWith('.json'));
  if (!json) throw new Error('transcriber wrote no .json file');
  await fsp.rename(path.join(tmp, json), path.join(dir, 'transcript.raw.json'));
  await fsp.rm(tmp, { recursive: true, force: true });
  return `${cmd}`;
}

const FILLERS = /\b(um+|uh+|erm|you know)\b[,.]?\s*/gi;
const ASIDES = /\b(let'?s try that again|let me try that again|sorry|start (that )?again|one more time)\b[.!,]?/i;
function cleanTranscriptText(rawJson) {
  const segs = (rawJson.segments || []).map((s) => s.text.trim()).filter(Boolean);
  const lines = segs.length ? segs : String(rawJson.text || '').split(/(?<=[.!?])\s+/);
  const kept = [];
  for (let l of lines) {
    if (ASIDES.test(l) && l.split(/\s+/).length <= 8) continue;
    l = l.replace(FILLERS, '').replace(/\b(\w+)( \1\b)+/gi, '$1').replace(/\s{2,}/g, ' ').replace(/^[\s,.;:-]+/, '').trim();
    l = l.charAt(0).toUpperCase() + l.slice(1);
    if (!l) continue;
    const norm = l.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
    const prev = kept.findIndex((k) => k.norm === norm || (norm.length > 20 && k.norm.startsWith(norm.slice(0, 20))));
    if (prev >= 0) kept.splice(prev, 1); // a repeated line keeps its last take
    kept.push({ text: l, norm });
  }
  return kept.map((k) => k.text).join('\n\n') + '\n';
}
async function cleanTranscript(p, dir) {
  const tc = p.transcript_clean && p.transcript_clean.command;
  if (tc) {
    const [cmd, ...args] = fill(tc, { input: path.join(dir, 'transcript.raw.json'), output: path.join(dir, 'transcript.clean.md') });
    await run(cmd, args); return cmd;
  }
  const raw = JSON.parse(await fsp.readFile(path.join(dir, 'transcript.raw.json'), 'utf8'));
  await fsp.writeFile(path.join(dir, 'transcript.clean.md'), cleanTranscriptText(raw));
  return 'built-in rules';
}

const queue = []; let busy = false;
function enqueue(t) { queue.push(t); pump(); }
async function pump() {
  if (busy || !queue.length) return;
  busy = true; const t = queue.shift(); const p = project(t.world); const dir = takeDir(t);
  try {
    t.stages.audio = 'running'; await writeTake(t);
    const a = await cleanAudio(t, dir); t.clean = a.clean; t.stages.audio = 'done'; t.notes.push(...a.notes); await writeTake(t);
    try { t.stages.transcript = 'running'; await writeTake(t);
      const who = await transcribe(p, dir, t.clean || t.raw); t.transcriptRaw = 'transcript.raw.json'; t.stages.transcript = 'done'; t.notes.push(`transcribed with ${who}`);
      t.stages.tidy = 'running'; await writeTake(t);
      const how = await cleanTranscript(p, dir); t.transcriptClean = 'transcript.clean.md'; t.stages.tidy = 'done'; t.notes.push(`transcript tidied with ${how}`);
    } catch (e) { for (const k of ['transcript', 'tidy']) if (t.stages[k] !== 'done') t.stages[k] = 'failed'; t.error = e.message; }
    t.status = t.error ? 'needs attention' : 'done';
  } catch (e) { t.stages.audio = 'failed'; t.status = 'failed'; t.error = e.message; }
  await writeTake(t);
  if (t.status === 'done') await fsp.appendFile(path.join(OUT, t.world, 'takes.jsonl'), JSON.stringify({ id: t.id, section: t.section, slot: t.slot, at: t.updatedAt }) + '\n');
  busy = false; pump();
}

// ---------- events and http ----------
const clients = new Set();
function broadcast(o) { const s = `data: ${JSON.stringify(o)}\n\n`; for (const c of clients) c.write(s); }
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
const ok = (s) => (/^[\w.\-]+$/.test(s || '') ? s : null);
const MIME = { '.webm': 'audio/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.json': 'application/json', '.md': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  try {
    if (u.pathname === '/') return send(res, 200, await fsp.readFile(path.join(HERE, 'index.html')), 'text/html; charset=utf-8');
    if (u.pathname === '/api/status') return send(res, 200, { out: OUT, ffmpeg: HAS_FFMPEG, deepfilter: HAS_DEEPFILTER, elevenlabs: !!elevenKey() });
    if (u.pathname === '/api/worlds') {
      PROJECTS = loadProjects();
      const worlds = [];
      for (const p of PROJECTS) worlds.push({ world: p.world, title: p.title || p.world, sections: (await listSections(p)).map(({ id, title, slots }) => ({ id, title, slots: slots.length })) });
      return send(res, 200, worlds);
    }
    if (u.pathname === '/api/section') {
      const p = project(ok(u.searchParams.get('world'))); const id = ok(u.searchParams.get('id'));
      if (!p || !id) return send(res, 400, { error: 'world and id are required' });
      const s = (await listSections(p)).find((x) => x.id === id);
      if (!s) return send(res, 404, { error: 'section not found' });
      return send(res, 200, { ...s, prompts: await promptsFor(p, id), takes: await listTakes(p.world, id) });
    }
    if (u.pathname === '/api/events') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(': ok\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return; }
    if (u.pathname === '/file') {
      const abs = path.resolve(OUT, u.searchParams.get('path') || '');
      if (!abs.startsWith(OUT + path.sep) || !fs.existsSync(abs)) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': MIME[path.extname(abs)] || 'application/octet-stream' }); return fs.createReadStream(abs).pipe(res);
    }
    if (u.pathname === '/image') {
      const p = project(ok(u.searchParams.get('world')));
      const abs = p && path.resolve(p.root, u.searchParams.get('path') || '');
      if (!abs || !abs.startsWith(p.root + path.sep) || !fs.existsSync(abs) || !/^image\//.test(MIME[path.extname(abs).toLowerCase()] || '')) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': MIME[path.extname(abs).toLowerCase()] }); return fs.createReadStream(abs).pipe(res);
    }
    if (req.method === 'POST' && u.pathname === '/api/take') {
      const world = ok(u.searchParams.get('world')), section = ok(u.searchParams.get('section')), slot = ok(u.searchParams.get('slot'));
      const ext = (u.searchParams.get('ext') || 'webm').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'webm';
      if (!project(world) || !section || !slot) return send(res, 400, { error: 'world, section and slot are required' });
      const id = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const t = { id, world, section, slot, raw: `raw.${ext}`, status: 'cleaning', stages: { audio: 'queued', transcript: 'queued', tidy: 'queued' }, notes: [], createdAt: new Date().toISOString() };
      await fsp.mkdir(takeDir(t), { recursive: true });
      const rawAbs = path.join(takeDir(t), t.raw);
      await new Promise((r, j) => { const w = fs.createWriteStream(rawAbs); req.pipe(w); w.on('finish', r); w.on('error', j); });
      if ((await fsp.stat(rawAbs)).size < 1000) { await fsp.rm(takeDir(t), { recursive: true }); return send(res, 400, { error: 'The audio was empty. Record again.' }); }
      t.updatedAt = t.createdAt; await writeTake(t); enqueue(t);
      return send(res, 200, t);
    }
    send(res, 404, { error: 'not found' });
  } catch (e) { send(res, 500, { error: String(e.message || e) }); }
});

PROJECTS = loadProjects();
server.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Recorder running at ${url}\n  Projects: ${PROJECTS.map((p) => p.world).join(', ')}\n  Recordings to: ${OUT}\n  Audio cleanup: ${elevenKey() ? 'ElevenLabs' : 'no ElevenLabs key'}, ${HAS_DEEPFILTER ? 'DeepFilterNet' : 'no DeepFilterNet'}, ${HAS_FFMPEG ? 'ffmpeg' : 'no ffmpeg (brew install ffmpeg)'}\n  Stop with Ctrl+C.`);
  if (flag('--phone')) {
    const r = spawnSync('tailscale', ['serve', '--bg', String(PORT)], { encoding: 'utf8' });
    console.log(r.status === 0 ? `Phone: ${(r.stdout || '').trim() || 'shared on your tailnet; run "tailscale serve status" for the address'}` : `Phone sharing failed: ${(r.stderr || r.error || '').toString().trim()}. Check that Tailscale is running and signed in.`);
  }
  if (!flag('--no-open') && process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
});
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Open http://localhost:${PORT} or use --port 4748.` : e.message); process.exit(1); });

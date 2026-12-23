# Recorder

WHAT IS THIS: the Continuity Bible's recorder: a local page for voicing any story world section by section.
PURPOSE: one recorder for every project (story panels, course lessons, any later world). Each take keeps raw and clean audio and a raw and clean transcript. The shape is in SPEC.md; a project's settings follow recorder.schema.json.
NEXT STEP: add a recorder.json next to your project's content, then run the command below.

## Run it

```bash
node recorder/serve.mjs --project ~/path/to/story/recorder.json --project ~/path/to/course/recorder.json --phone
```

`--phone` shares the page on your tailnet only (`tailscale serve --bg 4747`); `node recorder/serve.mjs --phone-off` stops it. To skip typing the projects, put them in `recorder/projects.local.json` (git-ignored): a list of paths, or `{"projects": [...], "out": "<recordings folder>", "env_file": "<env file with the ElevenLabs key>"}`.

## What happens to a take

1. Saved raw in `<recordings>/<world>/<section>/<slot>/<take>/`. The recordings folder is `--out`, else `RECORDINGS_DIR`, else `out` in `projects.local.json`, else `Documents/recordings` in your home folder.
2. Clean audio: ElevenLabs voice isolation (key from `ELEVENLABS_API_KEY`, or the env file named by `RECORDER_ENV_FILE` or `env_file`), else DeepFilterNet, else ffmpeg noise reduction; then ffmpeg loudness to -16 LUFS.
3. Transcript: Whisper by default, or the project's `transcribe.command`.
4. Tidy transcript: the project's `transcript_clean.command` (any model), else built-in rules: fillers and asides out, a repeated line keeps its last take.

Each step is recorded in the take's `take.json`; finished takes are listed in `<world>/takes.jsonl`.

## Tools it relies on

ffmpeg, Whisper (openai-whisper CLI), DeepFilterNet (optional), Tailscale (optional), Node 18 or later. No npm packages.

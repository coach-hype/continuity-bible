# Recorder structure for the Continuity Bible (spec, 2026-12-23)

WHAT IS THIS: the shape the Continuity Bible defines for recording the voice part of any story world, section by section.
PURPOSE: one recorder for every world. A story repo fills it with story panels; a course fills it with lessons. Nothing in the recorder names either one.
NEXT STEP: a project adds its own recorder.json (shape: recorder.schema.json) and starts `node recorder/serve.mjs`.

Decision record: `docs/4-explanation/decisions/ADR-031-one-recorder-for-every-world.md`.

## 1. The parts

| Part | What it is | Who fills it |
|---|---|---|
| World | One story world in the Bible | Each project |
| Section | One unit to voice: a story panel, a scene, a lesson | The world's section source |
| Details | What the speaker reads before recording: script, panel art, notes, prompt questions | The world's section source |
| Voice slot | One thing to record inside a section: the full narration, or a marked spot like a personal moment | The world's section source |
| Take | One recording of one slot, with its files | The recorder |

## 2. Where each part lives (follows ADR-030)

ADR-030 says the Bible owns methods, record shapes and checks, each story repo owns its story facts, and a story repo pulls one pinned Bible version. So:

| Part | Lives in |
|---|---|
| Recorder method, record shapes (this spec), the recorder page and server | this repo, `recorder/` |
| A project's recorder.json and its sections | that project's own repo, next to its content |
| Which Bible version a project uses | that project's pin |
| The machine's settings (project list, recordings folder, env file) | `recorder/projects.local.json`, git-ignored |

## 3. How a project declares its sections (no hard-coding)

Each project adds one file, recorder.json, next to its content. Two section sources exist:

- `"from": "files"`: one section per file matching `glob`; the id comes from `id_pattern` on the file name, the title from the first `#` heading, the details are the whole file.
- `"from": "json-list"`: one section per item of a list inside a JSON file; `id`, `title`, `details` and `image` are dot paths into each item.

```json
{
  "world": "example-course",
  "sections": { "from": "files", "glob": "lessons/*.md", "id_pattern": "^[A-Za-z]*\\d+" },
  "slots": { "always": [{ "id": "full-narration", "label": "Full narration" }], "marked": "[SPEAKER: ...]" },
  "prompts": "buildout/inputs/*prompts*.md"
}
```

A new world only needs its own recorder.json. `examples-course-recorder.json` is a full example.

## 4. A take's files

Stored in the recordings folder, never in a repo:

```
<recordings>/<world>/<section>/<slot>/<take-id>/
  raw.<webm|m4a|wav>      what the microphone captured
  clean.wav               voice isolated, loudness evened out
  transcript.raw.json     speech-to-text output with timestamps
  transcript.clean.md     the same words, tidied for reading
  take.json               stage status, tools used, times
```

Plus one list per world, `<recordings>/<world>/takes.jsonl`, so any tool can see what is recorded and what is missing.

## 5. The stages each take goes through

Each stage runs in the background and records its result in take.json.

1. Capture: record in the page, or upload a file.
2. Clean audio: ElevenLabs voice isolation, then ffmpeg loudness to -16 LUFS. Without ElevenLabs, DeepFilterNet; without that, ffmpeg noise reduction. The key is read at use time, never stored.
3. Transcribe: Whisper by default, or the project's `transcribe.command`. It must write one .json file.
4. Clean transcript: any model, through `transcript_clean.command`, so no single AI is required. Without one, built-in rules: fillers and asides like "let's try that again" are cut, and a line said more than once keeps its last take. Rule for any cleaner: remove filler words and false starts, keep the speaker's words and meaning, never rewrite.

## 6. Phone use

The recorder listens on 127.0.0.1 only. `--phone` runs `tailscale serve --bg <port>`, which gives a private address that only the owner's own devices can reach, so a phone's microphone works and nothing is public. Audio stays on the computer.

*Also called:* voiceover booth, narration recorder, take log.

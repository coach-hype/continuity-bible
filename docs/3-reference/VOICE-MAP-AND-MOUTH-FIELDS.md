---
title: Voice map and mouth fields for music videos
doc_id: ref-voice-map-and-mouth-fields
triadic_leg: diataxis
diataxis_mode: lookup
canonical_path: docs/3-reference/VOICE-MAP-AND-MOUTH-FIELDS.md
status: active
last_reviewed: 2026-11-29
canonical: true
---

# Voice map and mouth fields

What this is: the field list for `voice-map.json` and for the `vocal` block of a shot, the names of the lip-sync failures the check catches, and the sources behind the guard lines.
Why it exists: a music video has three facts that are easy to mix up. Who sings a word. Who is on screen. Whose mouth moves. Each has one field, so nothing has to guess.
How to use it: look up a field while you fill the files. The method is in [How to map who sings](../2-how-to/HOW-TO-MAP-WHO-SINGS-IN-A-MUSIC-VIDEO.md). The schemas are `schemas/voice-map.v1.schema.json` and `schemas/shot-sheet.v2.schema.json`.
Next step: run `node scripts/check-vocal.mjs <folder>`.

## The voice map (`voice-map.json`)

| Field | What it holds |
|---|---|
| `schema` | Always `voice-map.v1`. |
| `song.duration_s` | The song's length in seconds. The check warns when the last line ends past it. |
| `song.audio_ref` | The sound file's name. It is a name, not a path the check opens. |
| `voices.<id>.label` | The name a person reads, such as Lead or Crowd. |
| `voices.<id>.kind` | `solo`, `group` or `spoken`. |
| `voices.<id>.performers` | Cast tokens that may mouth this voice. Empty means heard, never mouthed. |
| `voices.<id>.color` | A `#rrggbb` color for the tagging page. |
| `lines[].start_s`, `end_s` | Where the line sits on the song. |
| `lines[].words` | The words, in order. |
| `lines[].word_voices` | One voice id per word. `""` means not tagged yet. |
| `lines[].heard_by_ear` | `true` once someone tagged the whole line by listening. |

## The `vocal` block of a shot

| Field | What it holds |
|---|---|
| `song_in_s`, `song_out_s` | Where the shot sits on the song. |
| `mouth` | `sings`, `closed`, `free` or `unseen`. |
| `performer` | For `sings`: the one face that lip-syncs. It must be in the shot's `characters`. |
| `voice` | For `sings`: the voice id it mouths. |
| `generator_audio` | What sound the video maker gets: `none`, `guide` or `full`. |
| `sync_pass` | How the mouth is matched: `none`, `after` (a lip-sync tool on a silent clip) or `native` (the maker hears the voice). |
| `why` | A short reason, for a choice the next person might undo. |

## The failures, by name

- **Phantom lip motion, or silent talking:** a face moves its lips while nobody on screen should be singing. The check calls it out when a `sings` shot names a voice not heard in that shot. A benchmark for generated talking video names it with "silent talking" and "phantom speech", and scores lip sync as timing "without silent talking, speaking without mouth movement, or mismatched lip-voice timing" (source `mtavg-bench-lip-sync`).
- **Wrong-speaker error:** the line is mouthed by a face that does not sing it. The same benchmark scores it as "wrong speaker assignment".
- **Speaking without mouth movement:** a voice is meant to come from a face on screen and the lips stay still. A `sings` shot with `sync_pass: none` is refused for this.

## Why the guard lines read as they do

These are practice reports from tool makers and creators. They are not controlled tests. UNVERIFIED for any one model until you try it.

- Say what the mouth does. A line like "no talking" can call up talking, because the maker may skip the word no. Write "lips stay closed" instead (source `apipass-veo3-unwanted-dialogue`).
- Give the maker no sound for a shot that is not `sings`. A maker that hears a voice tends to move a mouth to it. Lay the song under the shot in the edit (same source).
- Pick reference pictures with the mouth closed, and give the shot enough action to fill its length (same source).
- Make the story and b-roll shots first. Run lip sync last, only on the performance shots, against the locked vocal (source `invideo-broll-before-lip-sync`).
- A music video mixes performance, story and atmosphere shots. Lip sync belongs only where the face and the delivery matter (source `atlabs-performance-vs-story`).

## Sources

The keys above are for `research/SOURCES.json`. Only `scripts/research/verify.mjs` writes that file, and it could not reach these sites from the machine that wrote this page. So they are not recorded yet. Record each one from a machine that can reach it:

```
node scripts/research/verify.mjs --key mtavg-bench-lip-sync --arxiv 2602.00607
node scripts/research/verify.mjs --key apipass-veo3-unwanted-dialogue --url https://apipass.dev/blogs/how-to-solve-veo-3-keep-generating-unwanted-dialogue
node scripts/research/verify.mjs --key invideo-broll-before-lip-sync --url https://invideo.io/faq/should-you-generate-b-roll-clips-before-or-after-lip/
node scripts/research/verify.mjs --key atlabs-performance-vs-story --url https://jackrighteous.com/es-gb/blogs/ai-art-visuals-creatives/atlabs-performance-vs-story-scenes-ai-music-video
```

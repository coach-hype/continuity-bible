---
title: ADR-032 A music video keeps who sings in a voice map and what each mouth does on the shot
doc_id: adr-031-music-video-voice-map-and-mouth-field
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/decisions/ADR-032-music-video-voice-map-and-mouth-field.md
status: active
last_reviewed: 2026-11-29
canonical: true
what: The decision to keep who sings each word in one voice map beside the shot sheet, and what the mouths do on each shot, with a check that ties the two together.
why: In a music video the singer is often off screen, and video makers tend to make any face on screen sing the song they hear.
how: Read Decision for the two files and the check. Read Consequences for what a story repo has to add.
next: Follow docs/2-how-to/HOW-TO-MAP-WHO-SINGS-IN-A-MUSIC-VIDEO.md.
---

# ADR-032: a voice map and a mouth field for music videos

**Status:** accepted, 2026-11-29.

## Context

The shot sheet knew who was in a shot. It did not know who was singing, or whether a face in the shot should sing at all. In a music video those are three different facts. A driver can be on screen while the lead sings off screen. A crowd can be heard while one face mouths the hook.

Video makers that are given the song tend to move every mouth they draw in time with it. Benchmarks for generated talking video name this failure. They call it silent talking or phantom speech, and they score the wrong face mouthing a line as a wrong-speaker error. Creators report that negative words in a prompt can make it worse.

## Decision

1. Who sings each word lives in `voice-map.json` beside the shot sheet. It follows `schemas/voice-map.v1.schema.json`. One voice id per word. A voice lists the cast tokens that may mouth it.
2. What the mouths do lives on each shot, in an optional `vocal` block: `mouth` (`sings`, `closed`, `free`, `unseen`), the `performer` and `voice` for a singing shot, the sound the maker gets and how the lips are matched.
3. `scripts/check-vocal.mjs` reads both. It refuses phantom lip motion, a wrong speaker, a closed mouth that was handed the song, a sung line with no shot and a singing shot with no way to match the lips.
4. The prompt words for each mouth choice live in `scripts/vocal-guards.v1.json`, worded as what the mouth does.
5. `scripts/voice-map-page.mjs` builds an offline page to tag the words by ear. It writes back into the same voice map.
6. Amended 2026-11-29: the fields every shot list row must fill live in `scripts/shot-list-profiles.v1.json`, as profiles. `film` holds the columns every shot list has (size, angle, lens, movement, description, location, lighting). `music-video` adds purpose, song times, mouth and subject. A sheet names its profile, and `scripts/check-shot-list.mjs` fails any row that leaves a field empty. The voice map gains the song's `sections` and its tempo, and every section needs a shot. `scripts/compile-shot.mjs` prints MOUTH and SOUND lines for a shot with a `vocal` block. The sources are in [the shot list and storyboard page](../../3-reference/MUSIC-VIDEO-SHOT-LIST-AND-STORYBOARD.md).

The `vocal` block sits outside the film glossary's coverage. It holds song times and mouth choices, not camera or edit terms.

## Consequences

- A story repo that makes a music video adds a `voice-map.json` and `vocal` blocks. A film with no songs adds nothing.
- The voice map holds no story details of its own. The cast stays in the registry, as tokens.
- The guard lines are practice reports, not tested rules. They can change in one file as makers change.
- A sheet with no `profile` is not checked for fields. Setting one is how a story repo opts in, and an old sheet keeps working.

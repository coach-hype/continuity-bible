---
title: Music video shot list, storyboard and prompt parts
doc_id: ref-music-video-shot-list-and-storyboard
triadic_leg: diataxis
diataxis_mode: lookup
canonical_path: docs/3-reference/MUSIC-VIDEO-SHOT-LIST-AND-STORYBOARD.md
status: active
last_reviewed: 2026-11-29
canonical: true
---

# Music video shot list, storyboard and prompt parts

What this is: the fields every shot list row must fill, the words a music video storyboard uses, and the parts every picture or video prompt is built from. Each one says where it comes from.
Why it exists: a shot list that leaves fields to taste is a pile of notes. When every row answers the same questions, the prompt for each shot can be built from the row, with nothing left to guess.
How to use it: set `"profile": "music-video"` in your shot sheet, then run `node scripts/check-shot-list.mjs <folder>`. The field lists live in `scripts/shot-list-profiles.v1.json`. Look up a word here when a row asks for it.
Next step: fill the gaps the check names, then print the prompts with `node scripts/compile-shot.mjs <scene>`.

## Fields every shot fills

Shot list makers name their columns a little differently, but they all hold roughly the same facts. The `film` profile keeps the ones that change what the camera does.

| Column | Field | What it holds | Source |
|---|---|---|---|
| Shot size | `size` | How much of the subject the frame holds: wide, medium, close-up, insert. | StudioBinder, MasterClass |
| Angle | `camera.elevation_deg` | How high the camera looks from. Shot lists call it the shot type or camera angle. | StudioBinder, MasterClass |
| Lens | `camera.lens_equiv_mm` | The lens, as a full-frame focal length. A new lens is a new setup. | StudioBinder, MasterClass |
| Movement | `camera.camera_move` | How the camera moves, or `static`. | StudioBinder, MasterClass |
| Description | `action` | What happens in the shot, in one line. | StudioBinder, MasterClass |
| Location | scene `location` | Where it is set. Shoots are planned by location, not by song order. | StudioBinder, Orphiq |
| Lighting | scene `lighting` | The light of the scene, so its shots match. | StudioBinder |

The `music-video` profile adds these to every shot.

| Column | Field | What it holds | Source |
|---|---|---|---|
| Purpose | `purpose` | `performance`, `narrative`, `mood` or `coverage`. See the words below. | StudioBinder, Orphiq |
| Song in, Song out | `vocal.song_in_s`, `vocal.song_out_s` | Where the shot sits on the song, in seconds. The song is the timeline. | StudioBinder, Boords |
| Mouth | `vocal.mouth` | `sings`, `closed`, `free` or `unseen`. See the [voice map and mouth fields](VOICE-MAP-AND-MOUTH-FIELDS.md). | ADR-032 |
| Subject | `characters` | Who is in frame. A `mood` or `coverage` shot may have nobody. | StudioBinder, MasterClass |

The song itself gets `sections` in the voice map: each part of the song, with its kind and times. Every section needs at least one shot. The voice map can also hold `song.bpm`, `song.beats_per_bar` and `song.first_downbeat_s`, so a cut can be placed on a bar.

## Music video words

| Word | What it means here |
|---|---|
| Treatment | A short summary of the idea of the video, written before any shot list. |
| Performance shot | The artist sings or plays to the camera. `purpose: performance`. |
| Narrative shot | A shot of the story. The cut goes to it from the performance. Some call it B-roll. `purpose: narrative`. |
| Mood shot | A shot for look and feeling, with no story beat. `purpose: mood`. |
| Coverage | Extra footage that gives the edit choices: hands, details, textures, the place. `purpose: coverage`. |
| Hybrid video | A video that mixes performance and story. Most music videos are one. |
| Song section | A part of the song: intro, verse, pre-chorus, chorus, post-chorus, bridge, breakdown, instrumental or outro. Plan what each does for the feeling first. |
| Storyboard | Drawings of the shots in order, like a comic strip. For a music video, the lyric of each frame sits beside it. Plan about 3 to 6 frames for each section. |
| Animatic | The storyboard frames timed to the song track, so you can see the cut before you shoot or make anything. |
| Playback | The finished song played on set, so the singer mouths in time with it. In a made video, the lip-sync pass does this job. |
| Shot list order | Write the storyboard in song order. Turn it into a shot list in location order for the shoot. |

## Prompt parts

`scripts/compile-shot.mjs` builds each prompt from the row, so every prompt covers the same parts. The parts follow a published video prompt formula: cinematography, subject, action, context, style and ambiance. The printed order puts the characters first, which is what the carded research recommends for a picture.

| Part | Printed lines | Built from |
|---|---|---|
| Cinematography | `SHOT`, `CAMERA`, `TIMING` | `size`, `camera`, `timing` |
| Subject | `CHARACTER n` | `characters` and their cards |
| Action | `STAGING`, `ACTION` | `action` |
| Context | `SETTING`, `TIME`, `WEATHER` | the scene |
| Style and ambiance | `LIGHT`, `KEEP` | scene `lighting`, `grade`, the render surface |
| Mouth | `MOUTH` | the `vocal` block and `scripts/vocal-guards.v1.json` |
| Sound | `SOUND` | the `vocal` block |
| Leave out | `AVOID` | props, outfits, the render surface |

Say what you want, not what you do not want. The same guide that gives the formula says to describe what to leave out as a scene without it, such as a landscape with no buildings. Reference pictures of a character, an object or a style keep a look the same from shot to shot.

## Sources

| Key | Page | Date | Used for |
|---|---|---|---|
| `studiobinder-shot-list` | https://www.studiobinder.com/blog/shot-list-template/ | 2026-11-07 | Shot list columns, camera moves, a new lens is a new setup. |
| `masterclass-shot-list` | https://www.masterclass.com/articles/film-101-what-is-a-shot-list-how-to-format-and-create-a-shot-list | read 2026-11-29 | The 12 elements every shot list has. |
| `studiobinder-mv-storyboard` | https://www.studiobinder.com/blog/how-to-make-a-music-video-storyboard | 2026-01-02 | A music video storyboard puts the lyric beside each frame. |
| `studiobinder-mv-film-edit` | https://www.studiobinder.com/blog/how-to-film-and-edit-a-music-video/ | 2025-05-28 | Performance and story shots, coverage, treatment, playback, cutting to the track. |
| `boords-mv-storyboard` | https://boords.com/how-to-storyboard/music-video | 2025-12-19 | Storyboard as comic strip, the animatic timed to the track. |
| `orphiq-mv-storyboard` | https://orphiq.com/resources/music-video-storyboard-guide | 2026-04-09 | Song sections, concept kinds, 3 to 6 frames a section, location order. |
| `google-veo-31-prompting` | https://cloud.google.com/blog/products/ai-machine-learning/ultimate-prompting-guide-for-veo-3-1 | 2025-10-16 | The prompt formula, what to leave out, reference pictures. |
| `deepmind-veo-prompt-guide` | https://deepmind.google/models/veo/prompt-guide/ | read 2026-11-29 | Prompt sections: framing and motion, style, light, characters, place, action. |

No source found names cutting on the beat as a defined term. The `bpm` fields are there so you can, but no check needs them.

The keys above are for `research/SOURCES.json`. Only `scripts/research/verify.mjs` writes that file, and it could not reach these sites from the machine that wrote this page. So they are not recorded yet. Record each one from a machine that can reach it:

```
node scripts/research/verify.mjs --key studiobinder-shot-list --url https://www.studiobinder.com/blog/shot-list-template/
node scripts/research/verify.mjs --key masterclass-shot-list --url https://www.masterclass.com/articles/film-101-what-is-a-shot-list-how-to-format-and-create-a-shot-list
node scripts/research/verify.mjs --key studiobinder-mv-storyboard --url https://www.studiobinder.com/blog/how-to-make-a-music-video-storyboard
node scripts/research/verify.mjs --key studiobinder-mv-film-edit --url https://www.studiobinder.com/blog/how-to-film-and-edit-a-music-video/
node scripts/research/verify.mjs --key boords-mv-storyboard --url https://boords.com/how-to-storyboard/music-video
node scripts/research/verify.mjs --key orphiq-mv-storyboard --url https://orphiq.com/resources/music-video-storyboard-guide
node scripts/research/verify.mjs --key google-veo-31-prompting --url https://cloud.google.com/blog/products/ai-machine-learning/ultimate-prompting-guide-for-veo-3-1
node scripts/research/verify.mjs --key deepmind-veo-prompt-guide --url https://deepmind.google/models/veo/prompt-guide/
```

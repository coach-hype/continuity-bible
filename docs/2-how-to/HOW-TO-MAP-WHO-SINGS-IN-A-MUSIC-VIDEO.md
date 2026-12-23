---
title: How to map who sings, who is on screen and whose mouth moves in a music video
doc_id: how-to-map-who-sings-in-a-music-video
triadic_leg: diataxis
diataxis_mode: solve
canonical_path: docs/2-how-to/HOW-TO-MAP-WHO-SINGS-IN-A-MUSIC-VIDEO.md
status: active
last_reviewed: 2026-11-29
canonical: true
---

# How to map who sings, who is on screen and whose mouth moves

Outcome: a music video where each face moves its lips only when it should. One voice map says who sings each word. Each shot says what the mouths on screen do. One check refuses a face that sings a voice nobody sings there, a face that sings the wrong voice, and a closed mouth that was handed the song.

What this is: the method for any music video, with any cast and any video maker. It adds two parts to the [shot sheet](../3-reference/CONTINUITY-CARD-AND-SHOT-SHEET-FIELDS.md): a `voice-map.json` beside the sheet, and a `vocal` block on each shot. The worked example is `examples/music-video/`. The fields are listed in the [voice map and mouth fields](../3-reference/VOICE-MAP-AND-MOUTH-FIELDS.md) page.
Why it exists: the singer is not always on screen, and a face on screen is not always singing. A video maker that hears a song tends to make every face sing it. A driver who should sit with lips closed ends up mouthing the words. The voice map is the [one home for each fact](../4-explanation/concepts/ONE-HOME-FOR-EACH-FACT.md) about who sings, so the shot list, the prompts and the edit all read the same answer.
How to use it: follow the six steps in order. Every command runs from the repository root.
Next step: copy `examples/music-video/` to your own folder and replace its song and cast.

## 1. Name the voices

Open `voice-map.json`. Under `voices`, give each voice you hear an id, a label and a kind. A kind is `solo` (one singer), `group` (a crowd or a chorus) or `spoken` (a line that is talked, not sung). List the cast tokens that may mouth that voice in `performers`, such as `{{jordan-lee}}`. A voice with no performers is heard but never mouthed, like a narrator or a backing choir.

## 2. Write the lines and tag each word

Under `lines`, give each lyric line its start and end time in seconds and its words. `word_voices` holds one voice id per word. Leave a word as `""` while you are not sure.

Tagging by ear is fastest. Build the tagging page:

```
node scripts/voice-map-page.mjs examples/music-video
```

Open `voice-map.html` in a browser. Its top box says what the page is, why it exists, how to use it and the next step, so it explains itself to anyone who opens it. Load the song. The line you hear lights up. Pick a voice from the strip at the top and tap the words you hear in it, or drag across them with a mouse. A number key tags the whole line you hear, U marks it not sure, and 0 clears it. Each line also has a whole-line menu and a note box. Tags save in the browser as you go. Press **Save voice map** and put the file it gives you back in the folder. Words you marked not sure come back untagged, with a note that names them. The page loads nothing from the web.

If your sound file has an intro the map does not count, type how many seconds in the map starts into **File starts at**. Add `"title"` to the map's `song` to show the song's name at the top of the page.

## 3. Say what the mouths do in each shot

Give each shot a `vocal` block. `song_in_s` and `song_out_s` place the shot on the song. `mouth` is one of four choices:

- **sings:** one face lip-syncs one voice. Name the `performer` and the `voice`.
- **closed:** faces are seen, lips stay shut, the song plays under it. Use it for a driver, a crowd that listens, a face lost in thought.
- **free:** mouths move for the action (talking at a table, laughing), not in time with the song.
- **unseen:** no mouth is in frame (hands, a wide shot from behind, a road).

Set `generator_audio` to `none` for every shot that is not `sings`. Lay the song under it in the edit instead. For a `sings` shot, set `sync_pass` to `after` (make a silent clip, then run a lip-sync tool on that one face) or `native` (the maker hears the voice and moves the lips itself).

## 4. Run the check

```
node scripts/check-vocal.mjs examples/music-video
```

It refuses these, each with a fix:

- **Phantom lip motion:** a face set to `sings` for a voice nobody sings inside that shot.
- **Wrong speaker:** a face that sings a voice it is not a performer of.
- **A closed mouth that was handed the song:** a `closed`, `free` or `unseen` shot with `generator_audio` other than `none` while a voice is heard.
- **A gap:** a sung line that falls in no shot with a `vocal` block.
- **No way to match the mouth:** a `sings` shot with `sync_pass: none`.

## 5. Paste the guard lines into each prompt

```
node scripts/check-vocal.mjs examples/music-video --prompts
```

It prints, for each shot, the prompt lines and the sound advice for its mouth choice. The lines live in `scripts/vocal-guards.v1.json`, so you edit the wording there, never in a script. They say what the mouth does, not what it must not do. For any shot that is not `sings`, pick reference pictures with the mouth closed.

Make the shots that are not `sings` first. Make the `sings` shots last, against the locked vocal.

## 6. Check every row of the shot list

List the parts of the song under `sections` in the voice map: intro, verse, chorus, bridge, outro. Then set `"profile": "music-video"` at the top of the shot sheet, and give every shot a `purpose` (`performance`, `narrative`, `mood` or `coverage`).

```
node scripts/check-shot-list.mjs examples/music-video
```

It fails any shot that leaves a required field empty, such as the lens, the camera move or the mouth, and any part of the song that has no shot. The fields and their sources are on the [shot list and storyboard page](../3-reference/MUSIC-VIDEO-SHOT-LIST-AND-STORYBOARD.md). Once the check passes, `node scripts/compile-shot.mjs <scene>` prints a prompt for each shot, MOUTH and SOUND lines included.

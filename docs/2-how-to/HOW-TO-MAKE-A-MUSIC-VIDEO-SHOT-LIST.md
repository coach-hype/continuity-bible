---
title: How to make a music video shot list with the music video maker
doc_id: how-to-make-a-music-video-shot-list
triadic_leg: diataxis
diataxis_mode: solve
canonical_path: docs/2-how-to/HOW-TO-MAKE-A-MUSIC-VIDEO-SHOT-LIST.md
status: active
last_reviewed: 2026-12-12
canonical: true
---

# How to make a music video shot list with the music video maker

Outcome: for any song, cast and story, you get four files. They are a voice map that says who sings each word, a shot sheet, a shot list for any spreadsheet, and one prompt per shot for any picture or video maker. Every mouth on screen matches the voice you hear.
What this is: the step by step for `examples/music-video/music-video-maker.html`, one page that works offline, and `scripts/music-video-maker.mjs`, one command that checks the result.
Why it exists: you will make many music videos. The page does every step by tapping, so nobody has to remember the steps, and no AI has to redo them.
How to use it: open the page, do the eight steps in order, then save the files into one folder for the song.
Next step: open the page and do step 1.

## What you need first

1. **The song:** one sound file, such as an mp3 or wav.
2. **The lyrics:** the words of the song.
3. **A time for each line:** when each lyric line starts. An LRC file, subtitles (.srt or .vtt), a CSV, or lines like `0:12 First line` all work.

That is all. You do not need an AI, an account or the internet.

## The eight steps

Open `examples/music-video/music-video-maker.html` in any browser. Double-click it. The steps are along the top. A tick shows a step is done. Your work saves itself on this computer as you go.

1. **Song.** Pick your sound file. The song's length fills in by itself. Type a name for the song.
2. **Words.** Paste your timed lyrics, or open the file. Press **Read my words**. The page lists each line with its time. Lines it could not read are shown in a list, so you can fix them.
3. **Singers.** Type the name of each person who sings or is on screen. You can add what they look like, such as "tall, red jacket". With two or more people you also get **Everyone**.
4. **Who sings.** Press **Play**. When someone sings, tap their name, or press their number key. The line playing gets their color. To give one word to someone else, tap the word. **Give every empty line to** fills the rest at once.
5. **Song parts.** Play the song and tap **Chorus starts now** and so on. You can skip this step. Then the song gets an intro, one verse and an outro.
6. **Places.** Type each place, such as "a rooftop at sunset". Pick its light and where the light comes from. Each place becomes one scene.
7. **Shots.** Press **Make my shots**. You get one shot for each sung line, with its singer on screen. Where nobody sings, you get a scenery shot. No shot is longer than 8 seconds, because most video makers make short clips. Then change anything: who is on screen, how close, camera height, camera move, place, and what happens. **Split in two** and **Remove** keep every moment of the song covered.
8. **Check and save.** Every line must be green. Press **Save all five files** and put them in one folder for this song.

## What the mouths do

You never set this by hand. The page works it out for every shot:

- If someone on screen owns a voice you hear in that shot, they sing it. Make the clip with no sound, then run a lip-sync tool on it.
- Everyone else on screen keeps their lips closed.
- With nobody on screen, no face is in the picture.

The words each prompt uses for this come from `scripts/vocal-guards.v1.json`. To keep a singer's lips closed anyway, such as for a voice-over, pick **Keep lips closed** on that shot.

## The five files

| File | What it is |
| --- | --- |
| `voice-map.json` | Who you hear on every word, and the song's parts. |
| `shot-sheet.json` | Every shot, with its camera, place, light and what the mouths do. |
| `shot-list.csv` | The shot list. Open it in any spreadsheet. The columns come from `scripts/shot-list-profiles.v1.json`. |
| `prompts.txt` | One prompt per shot, in song order. Paste each block into any picture or video maker. |
| `project.json` | Your work. Open it in step 1 to keep going or to change something. |

## Check it on a computer

The page checks itself. To run the full checks too, run this in the continuity bible folder:

```
node scripts/music-video-maker.mjs build <folder>/project.json
```

It writes the four files from your project into the same folder. It runs the voice map check, the mouth check and the shot list check. It prints PASS, or FAIL with what to fix. It is safe to run again.

To check a folder you made another way, run `node scripts/music-video-maker.mjs check <folder>`. It also rewrites `shot-list.csv` and `prompts.txt` from that folder's voice map and shot sheet.

## Try it with the sample

Open the page, go to step 1, and open `examples/music-video/sample-project.json` under **Already started**. Every step is filled in. The words are placeholders.

## Draw the storyboard with an image AI

Once the shot list check passes, one command writes the prompt that draws the whole storyboard:

```
node scripts/storyboard-prompt.mjs <folder>
```

It writes `storyboard-prompt.md` beside the shot sheet. The file starts with what it is, why, how to use it and the next step. Attach one reference picture of each character it names, paste the part under **Paste this** into Gemini or another picture maker, and say NEXT after each round. It asks for three rounds: a reference sheet for each character, then a blank set and an outfit for each character in each scene, then one frame per shot in song order, four at a time. When the voice map has `bpm`, `beats_per_bar` and `first_downbeat_s`, each shot also says its bar and beat.

The picture rules come from a style in `scripts/storyboard-styles.v1.json`. The default style, `doll-diorama`, keeps every character a 1:6 scale doll with ball joints, doll hair and doll clothes, on a handmade set. Pick another with `--style <id>`. Change the plan in `shot-sheet.json`, never in the prompt, then run the command again.

## Related

- [Map who sings in a music video](HOW-TO-MAP-WHO-SINGS-IN-A-MUSIC-VIDEO.md): the method behind the page, by hand.
- [Voice map and mouth fields](../3-reference/VOICE-MAP-AND-MOUTH-FIELDS.md): every field in the voice map and the mouth block.
- [Music video shot list, storyboard and prompt parts](../3-reference/MUSIC-VIDEO-SHOT-LIST-AND-STORYBOARD.md): every shot list field and where it comes from.

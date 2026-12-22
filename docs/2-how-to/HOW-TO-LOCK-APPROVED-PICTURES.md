---
title: How to lock approved pictures and keep the story roster
doc_id: how-to-lock-approved-pictures
triadic_leg: diataxis
diataxis_mode: solve
canonical_path: docs/2-how-to/HOW-TO-LOCK-APPROVED-PICTURES.md
status: active
last_reviewed: 2026-12-21
canonical: true
what: How to lock an approved picture with its exact recipe, and keep every scene and beat on the story roster.
why: A picture or a scene can vanish when nothing records that it must stay. Locks and a roster stop that loss.
how: Write a small config, lock each approved picture with the owner's dated words, then run the check in CI.
next: Copy examples/approved-locks/ and point its paths at your story files.
---

# How to lock approved pictures and keep the story roster

**What this is:** a locked looks file, a story roster, one tool to write a lock, and one check to guard them.
**Why it exists:** an approved picture and its exact prompt must not change by accident. A whole scene must not go missing.
**How to use it:** write the config, lock each approved picture, list every scene, and run the check.
**Next step:** copy the small example in `examples/approved-locks/` and change its paths to your files.

*Also called:* approved picture lock, locked recipe, story roster.

*Terms:* [one home for each fact](../4-explanation/concepts/ONE-HOME-FOR-EACH-FACT.md) · [gate](../4-explanation/concepts/GATE.md). All terms: [concept index](../3-reference/CONCEPT-INDEX.md).

## What the files are

| File | What it holds |
| :--- | :--- |
| `schemas/locked-looks.v1.schema.json` | The shape of the locked looks file. |
| `schemas/story-roster.v1.schema.json` | The shape of the story roster file. |
| `scripts/lock-look.mjs` | The tool that writes a lock and its hash on the scene. |
| `scripts/check-approved-locks.mjs` | The check that fails when a lock, a scene or a beat is lost. |
| `test/approved-locks.test.mjs` | A test on a small example story. It proves 15 kinds of loss fail. |

The story owns the facts. It holds its own locked looks file, roster, scene registry and config.
The Bible owns the rules. Change a rule here first, then pull the pinned copy into the story. Do not edit a pinned copy by hand.

## Steps

1. **Write the config.** Copy `examples/approved-locks/approved-locks.config.json`. Point each path at your story. Name each reading order. Add the files the site uses if a builder could cut your list.
2. **Lock an approved picture.** Give the tool the scene slug, the date and the owner's own words:
   ```bash
   node scripts/lock-look.mjs --config story/approved-locks.config.json \
     --scene the-first-scene --on 2026-01-02 --words "That is the one."
   ```
   The tool hashes the picture and saves its prompt and references when a job record has them. When no prompt was saved, it writes the reason and locks the file.
3. **List every scene and beat.** Put each scene on the roster. Add a beat when a scene must keep a certain fact. Put the words that prove the beat in `says`. Move a scene to `retired` only with a dated reason. Put an old slug in `merged` and name the scene that now holds it.
4. **Run the check.** From the story root:
   ```bash
   node scripts/check-approved-locks.mjs --config story/approved-locks.config.json
   ```
   Run it in CI and in the commit hook.
5. **Prove the check can fail.** Run `node --test test/approved-locks.test.mjs`. It copies `examples/approved-locks/` to a temp folder and breaks one rule at a time.

## What the check guards

- A locked picture, prompt or reference changed, or is gone.
- A lock changed or was removed without new dated words from the owner.
- An approved look text was reworded, or no scene uses it.
- A scene left the registry, a reading order or the roster.
- A beat on the roster lost its words.
- A builder cut the story list, or a total no longer agrees.
- A second reading order, template or edition name came back.

The check reads only the config and the story files. It needs no network and no model.

## How to change a locked picture

1. Get the owner's new dated words.
2. Run `scripts/lock-look.mjs` again for that scene with the new date and words.
3. Run the check and commit the new row with the new picture.

Never edit a lock row by hand. The scene record carries a hash of the recipe, so a hand edit fails.

## Keep one source of truth

The Bible holds the schemas, the tool, the check and the fixture test. The story repo pins them in its sync manifest. Pull a new version from the Bible. Do not keep a second copy beside it.

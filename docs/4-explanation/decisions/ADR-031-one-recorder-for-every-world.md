---
title: ADR-031 One recorder for every world
doc_id: adr-031-one-recorder
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/decisions/ADR-031-one-recorder-for-every-world.md
last_reviewed: 2026-12-23
canonical: true
status: active
what: This decision puts one voice recorder in the bible and lets each project point it at its own sections.
why: A story and a course each needed a voice recorder, and two copies of one tool drift apart.
how: Add a recorder.json to your project, then run node recorder/serve.mjs --project with its path.
next: Read recorder/SPEC.md.
---

# One recorder for every world

**Status:** accepted, 2026-12-23.

## Context

Two projects needed the same thing: record a voice part section by section, then clean the audio and write a transcript. One had story panels. One had course lessons. The owner said the two recorders "are the same thing" and that this is a structure the bible could share.

## Decision

1. **The bible owns the recorder.** The page, the server, the spec and the settings shape live in `recorder/`. Nothing there names a project.
2. **A project owns its sections.** It adds one `recorder.json` next to its content, in its own repo. The shape is `recorder/recorder.schema.json`.
3. **A machine owns its settings.** The project list, the recordings folder and the env file live in `recorder/projects.local.json`, which git ignores.
4. **Takes stay out of repos.** Audio and transcripts go to the recordings folder, one folder per take, with a `take.json` that names each stage and tool.
5. **Any vendor.** Cleanup, transcription and transcript tidying each run through a command a project can swap. Defaults are named in `recorder/README.md`.

This follows [ADR-030](ADR-030-the-bible-owns-rules-and-a-story-repo-pulls-them.md): the bible owns the method, and a story repo owns the facts.

## Consequences

- A new world needs only its own `recorder.json`.
- The recorder uses Node's own library, so it adds no package.
- The phone route is private: the server listens on 127.0.0.1, and `--phone` shares it only on the owner's own tailnet.

## Alternatives rejected

**One recorder copy inside each project.** Each copy would drift, and a fix would land in one place only.

**Store takes in the repo.** Audio is large and personal. It belongs on the media drive.

## Also called

voiceover booth, narration recorder, take log, [single source of truth](../concepts/ONE-HOME-FOR-EACH-FACT.md).

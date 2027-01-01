---
title: ADR-033 One repo and one name, Story Bibler
doc_id: adr-033-one-repo-one-name-story-bibler
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/decisions/ADR-033-one-repo-one-name-story-bibler.md
status: active
last_reviewed: 2027-01-01
canonical: true
what: The decision to keep the engine, the plugin and the viewer in one repo, and to call all of it Story Bibler.
why: The plugin cannot run without the engine. Two repos and two names would mean two copies that drift apart.
how: Read Decision for what goes where. Read What keeps the old name before you "fix" an old name you find.
next: Read docs/3-reference/NAMING.md for the name checks.
---

# ADR-033: one repo and one name, Story Bibler

**Status:** accepted, 2026-12-31. The owner chose both: "our rules can change", and "rename continuity bible to the new name, across the board".

## Context

The checks and rules lived here, under the name Continuity Bible. The Open Design plugin lived in its own folder, under a second name. It is a set of commands that call this engine. A desktop viewer was next, and it calls the engine too. Most changes would have needed two repos.

## Decision

1. The engine stays where it is: `core/`, `scripts/` and `schemas/`.
2. The Open Design plugin is `plugins/story-bibler/`. The desktop viewer is `apps/viewer/`.
3. The engine still uses no packages. Only a folder in `plugins/` or `apps/` may have them, and the engine may not load code from there. Gate G17 checks both.
4. The product, the command and the package are called Story Bibler.

## What keeps the old name

- **The `scripts/continuity-bible/` folder in a story repo.** Story repos already hold their copy of the engine there. Moving it would break their hooks.
- **Old records.** Decisions, the changelog and dated reports say what was true then.
- **"Continuity bible" in plain prose.** It is the trade's own word for the record a production keeps.

Three old names still work and point to the new one: the `continuity-bible` command, the `continuity-bible` skill and the `CONTINUITY_BIBLE_DIR` setting.

## What was healed (2027-01-01)

- **GitHub public repo:** `coach-hype/story-bibler`. The old `coach-hype/continuity-bible` address redirects.
- **Schema `$id` URLs:** now `https://github.com/coach-hype/story-bibler/...`. Story repos pick up the new ids on the next sync pull.
- **Package links, clone URLs, SEO docs, and the gh-pages site** point at Story Bibler.

## Consequences

- One change can cover the engine, the plugin and the viewer, with one set of checks.
- The plugin finds its engine by itself when it runs from this repo.
- The plugin installs from its own folder, so nobody has to download the viewer to use it.

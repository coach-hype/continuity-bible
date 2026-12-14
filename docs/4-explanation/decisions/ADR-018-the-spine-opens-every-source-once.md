---
title: ADR-018 The spine opens every source once
doc_id: adr-018-the-spine-opens-every-source-once
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/decisions/ADR-018-the-spine-opens-every-source-once.md
status: active
last_reviewed: 2026-12-10
canonical: true
what: One loader, core/spine.mjs, opens canon, the registry and the plates for every reader.
why: Each script read the registry on its own, so two scripts could answer the same name in two ways.
how: Read Decision, then import open from core/spine.mjs in any script that needs records.
next: Run node scripts/spine.mjs status to see what the spine holds.
---

# ADR-018: the spine opens every source once

**Status:** accepted, 2026-12-10.
**Built in:** steps 2 and 5 of the 2026-12-10 build plan. The code is `core/spine.mjs`, `core/canon.mjs`, `core/registry.mjs` and the shim `scripts/lib.mjs`.

## Context

Before this change, a script that wanted a character read `character-registry.json` itself. It parsed the file, filled in its own defaults, and built its own view of aliases and props. The same pattern repeated across the scripts, so each one could drift from the next. A name could resolve in one tool and not in another. A prop could be read as a person in one place and as a prop in another.

Canon, the plates and the registry were also read at different times by different code. Nothing forced them to be read together, from the same files, at the same moment.

## Decision

`core/spine.mjs` exports `open(root, { registryFile, asOf })`. It reads the registry, canon, the plates and the derived index, and returns one object:

- `registry`, `canon`, `plates` — the sources as read.
- `index` — the derived lookups: `byId`, `byAlias`, `platesByToken`, `entriesById`, `entriesByOwner`, `duplicates`, `counts`.
- `staleness` — whether the index on disk matches the sources.
- `asOf` — the story point, when the caller named one.

`problems(spine)` returns one list of what should stop a caller: canon problems, alias duplicates, missing evidence files, and unknown `{{token}}` names. Each line names the file and the fix.

`scripts/lib.mjs` is now a re-export shim over `core/`. The old export names still work, so a script did not have to change to keep running. `scripts/spine.mjs` is the command-line face: `status`, `reindex`, `resolve`, `entry`, `compose` and `verify`.

Every file under `scripts/gates/` that needs the records imports `core/` rather than the registry file. The guard `scripts/guard-registry-readers.mjs` fails a new direct read outside the loader.

## Alternative rejected

**Leave each script reading the file with its own defaults.** This is the state we left. It is the cheapest change, and it is why two tools could disagree. Fixing the disagreement once, in one loader, was worth the move.

**Add a database or a graph store as the one source.** It would answer the same question, and it would add a runtime dependency. INV-017 allows Node built-ins only, so this path is closed.

## Consequences

- One read order for every caller: registry, canon, plates, then the index built from them.
- A change to a record shape is one edit in `core/`, not a sweep of every script.
- A caller that wants the raw registry still goes through `open`. The guard refuses a new direct read.
- `open` reads canon and the plates even when a caller only wants a character. The cost is small, and it removes a way for two readers to see different files.
- The index is rebuilt in memory on every `open`. The hash rule in [ADR-020](ADR-020-the-composer-hash-is-stable.md) keeps that rebuild from changing an answer when nothing changed.

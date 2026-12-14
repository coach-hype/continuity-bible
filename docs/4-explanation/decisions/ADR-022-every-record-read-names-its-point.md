---
title: ADR-022 Every record read names its point
doc_id: adr-022-every-record-read-names-its-point
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/decisions/ADR-022-every-record-read-names-its-point.md
status: active
last_reviewed: 2026-12-10
canonical: true
what: A read of facts, events, props, knowledge or world versions must name a chapter and scene, and it never sees a later fact.
why: A reader at the start of a story could see what a character learns later, so the answer was true for the end and wrong for that point.
how: Pass { asOf: { chapter, scene } } to a read, or open the spine with that point.
next: Run node --test test/spine.test.mjs and read the asOf cases.
---

# ADR-022: every record read names its point

**Status:** accepted, 2026-12-10.
**Built in:** step 7 of the 2026-12-10 build plan. The code is `core/spine.mjs`, with the cases in `test/spine.test.mjs`.

## Context

The five new records carry a place in the story. A fact has `establishedAt`, an event has `at`, a character's knowledge item has `learnedAt`, and a world version may have `fields.effectiveAt`. A read that ignores those fields returns everything, including what happens later.

That answer is wrong for the question a reader actually asks: "what is true at chapter 1, scene 1?". It is also hard to notice, because the record is real and the answer is not empty. A reader could hand a character a fact she learns in chapter 7 and never know the difference.

## Decision

1. **A point is required.** `readFacts`, `readProps`, `readTimeline`, `readKnowledge` and `readWorld` all call `requireAsOf(type, options.asOf)`. A missing point, a non-object, or a chapter or scene that is not an integer throws. The message names the record type and the fix: pass `{ asOf: { chapter, scene } }`.
2. **A later record is filtered out.** `atOrBefore(position, asOf)` returns true when the record's chapter is earlier, or the same chapter and an earlier or equal scene. A record with no position returns true, because it is not dated.
3. **Each type filters by its own field.** Facts by `establishedAt`, events by `at`, knowledge items by `learnedAt`. A world version filters by `fields.effectiveAt` when it has one.
4. **Props are current state.** A prop has no story position in the frozen record shape, so `readProps` returns the props as they are and still requires the point. Adding a position would change a shape this task froze.
5. **The spine can carry the point.** `open(root, { asOf })` reads the five records at that point and attaches them as `spine.records`. A read through `open` without `asOf` keeps the old behaviour: canon, the registry and the plates only.
6. **The cases are tests.** `test/spine.test.mjs` proves that a read without a point throws and names the type, that a point missing its scene is refused, and that a read at `{ chapter: 1, scene: 1 }` cannot return the fact set at `{ chapter: 7, scene: 2 }`.

## Alternative rejected

**Return everything and let the caller filter.** It is less code in the loader. It also means every caller must remember the rule, and one that forgets gets a later fact with no warning. The loader is the one place that can refuse.

**Default the point to the latest chapter and scene.** The call always succeeds. It also answers the wrong question without saying so, which is the failure this decision exists to stop.

**Make the point optional and warn when it is missing.** A warning in a log is easy to miss, and a read with no point would still return a later fact. A required argument fails at the call.

**Filter by file modification time.** That is when the file changed on disk, not when the story says the fact became true.

## Consequences

- A read must say what it wants. Code that forgets fails at once with the record type in the message.
- `MAX_AS_OF` gives the "as of now" case an honest name, and the command line uses it for status.
- Props answer with current state, and that limit is written down rather than hidden.
- The five record shapes stay frozen. A future position on a prop is a schema change, not a quiet field.
- A read at a point is the same on every machine, because it compares story numbers and not clocks.

---
title: ADR-030 The bible owns rules and a story repo pulls them
doc_id: adr-030-bible-owns-rules
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/decisions/ADR-030-the-bible-owns-rules-and-a-story-repo-pulls-them.md
last_reviewed: 2026-12-19
canonical: true
status: active
what: This decision says who owns a rule, who owns a fact, and how a rule reaches a story.
why: A story moved to a new repo, its sync was left behind, and a coat changed colour with no check to see it.
how: Change a rule here first. Then pull one pinned version into the story repo and let its checks run on each change.
next: Run node --test test/wardrobe-continuity.test.mjs.
---

# The bible owns rules and a story repo pulls them

**Status:** accepted, 2026-12-19.

## Context

A story moved to a new repo. Its copies of the bible's files moved too. The sync tool and most of its lists did not. No hook and no server job ran the checks.

Then one person's coat changed colour between two scenes of the same evening. The story repo did have a clothes check. It looked only at the scene just before. Four scenes about someone else sat between the two coats, so it said nothing. The bible did not have that check at all.

## Decision

1. **The bible owns rules.** Methods, record shapes and checks live here, with no story words.
2. **A story repo owns facts.** Its people, clothes, scenes and pictures live there.
3. **The story repo pulls.** It copies one fixed version and keeps a hash of each file. The bible never pushes into a story. [ADR-025](ADR-025-the-pin-proves-a-copy-did-not-move-not-that-it-is-current.md) says how a pin is proved.
4. **One list.** A story repo keeps one manifest, not many.
5. **Two places run the checks.** The commit hook and the server job run the same command.
6. **Pictures come last.** A picture goes live after the checks pass for its scene.

The clothes check is the first rule moved under this decision. It is `scripts/gates/check-wardrobe-continuity.mjs`.

## What the clothes check does

- It compares a person with the last time a reader saw them that day. Scenes about other people do not hide a change.
- It checks each reading order the story has.
- A change needs a record: who, which layer, from what, to what, and why.
- An old free-text reason counts as weak. A limit holds that count, and it may only go down.

It reads the record. It does not look at pictures. A picture that breaks a correct record needs the picture check.

## Consequences

- A rule fixed once here reaches every story that pulls.
- A story can lag behind until it pulls. In return, a change here cannot break a live site.
- A story that adopts the clothes check starts with its own weak count as the limit.

## Alternatives rejected

**Let the bible push into each story.** A change here could then break a story with no one there to see it.

**Publish a package now.** It would be neat, but it adds a release step. The pin already proves the same thing.

## Also called

[policy as code](../concepts/RULES-THE-COMPUTER-CHECKS.md), vendoring with a lockfile, [single source of truth](../concepts/ONE-HOME-FOR-EACH-FACT.md), pull-based sync.

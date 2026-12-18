---
title: ADR-029 Production state record
doc_id: adr-029-production-state
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/decisions/ADR-029-production-state-record.md
last_reviewed: 2026-12-18
canonical: true
status: active
what: This decision adds one spine record for shot and picture production state.
why: A rejected picture or a hand-typed prompt must not move forward unseen.
how: Read the record with node scripts/production-state.mjs status and check with the G36 gate.
next: Run node --test test/production-state.test.mjs.
---

# Production state record

**Status:** accepted, 2026-12-18.

## Context

The spine opens canon and the story records once. It had no record for the state of a shot.

So a chat could use a rejected picture as a reference. It could type a prompt by hand. It could say yes without a check. It could change the plan and leave the pages stale.

## Decision

Add one record: `registry/production-state.json`. The spine loads it with the other records.

The [production state](../concepts/PRODUCTION-STATE.md) record holds the scene plan hash, authority references, shots, and derived file hashes. Each shot holds its state, attempts, required references, exact current picture, checker receipt, acceptance decision, and append-only history.

The state machine lives in `scripts/production-state.config.json`. The pure rules live in `core/production-state.mjs`. The command is `scripts/production-state.mjs`. Gate G36 checks the record. The store runs G36 when the record changes.

## Why

- One record says what each shot may use now.
- A hash ties a decision to exact bytes.
- A rejected or held picture cannot become an input.
- A prompt compiler reads only approved references.
- A stale derived page fails the gate.
- The maker and checker stay separate.

## Consequences

- A story repo adds one record per scene.
- The spine snapshot includes the production state.
- The reader guard watches the new record too.
- Existing art ledgers stay as attempt history. They are not the approval authority.
- A new picture needs a checker receipt and an exact hash.

## Alternative rejected

**Add the rules to each prompt or chat.** A chat does not keep state. A prompt cannot prove that a file is approved. A machine gate can.

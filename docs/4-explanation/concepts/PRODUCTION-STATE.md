---
title: Production state
doc_id: concept-production-state
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/concepts/PRODUCTION-STATE.md
status: active
last_reviewed: 2026-12-18
canonical: true
---

# Production state

*Also called:* production ledger, asset lifecycle record, shot state, approval state

**What it is:** One record that says what each shot is allowed to use now. It names the exact file, its hash, its references, the checker receipt, and the decision.

**Why it matters:** A chat can forget a rejected file. Then a later shot uses it again. A hand-typed prompt can look like the real one. One record stops that.

**The rule here:** A shot moves only through the states in `scripts/production-state.config.json`. Rejected and held pictures are never inputs. The maker is not the checker. A person accepts one exact file hash.

**How to use it:** Run `node scripts/production-state.mjs status`. Move a shot with `compile`, `record`, `accept`, `hold`, `reject`, or `retire`. Run `check` after each move.

**Next step:** Run `node scripts/production-state.mjs status` and read the state of each shot.

## How it connects

Production state is the record behind the [gate](GATE.md), the [second checker](SECOND-CHECKER.md), and the [made-by record](MADE-BY-RECORD.md). It follows [approval steps](APPROVAL-STEPS.md). It uses [one home for each fact](ONE-HOME-FOR-EACH-FACT.md): the plan holds what to make, the art ledger keeps old tries, and production state holds what may be used now.

The scene bible says what should happen. Production state says what is allowed now. Every prompt compiler reads the allowed references from this record.

**Source:** This page follows the [gate](GATE.md), [second checker](SECOND-CHECKER.md), and [approval steps](APPROVAL-STEPS.md) ideas already in this repo. The record shape mirrors the [made-by record](MADE-BY-RECORD.md).

## Where it lives

The schema is `schemas/continuity/production-state.v1.schema.json`. The rules live in `scripts/production-state.config.json`. The gate is `scripts/gates/g36-production-state.mjs`. The how-to is [record a shot](../../2-how-to/HOW-TO-RECORD-A-SHOT.md).

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "DefinedTerm",
  "name": "Production state",
  "alternateName": [
    "production ledger",
    "asset lifecycle record",
    "shot state",
    "approval state"
  ],
  "description": "One record that says what each shot is allowed to use now: exact file, hash, references, checker receipt and decision.",
  "inDefinedTermSet": {
    "@type": "DefinedTermSet",
    "name": "Continuity bible concepts"
  }
}
</script>

---
title: ADR-028 Correct failed work before acceptance
doc_id: adr-028-correct-failed-work
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/decisions/ADR-028-correct-failed-work-before-acceptance.md
last_reviewed: 2026-12-15
canonical: true
status: active
what: This decision sets the steps for correcting failed work.
why: A failed check must stop acceptance while repair remains possible.
how: The existing maker, checker and record supply the steps.
next: Run node --test test/correction-contract.test.mjs.
---

# Correct failed work before acceptance

Machine-wide authority and cost rules belong to Machine Norms. This record
defines the shared technical steps for work that a project can correct.

1. Name the failed requirement and the evidence.
2. Find the cause and the authority to change the source.
3. Change the source and compile it again.
4. Run the approved maker and check the new file independently.
5. Record the cause, change, file hash and result in the existing history.

A new file passes only when every required check passes. The checker must
name the file hash and the compiled specification hash. A missing check,
a reused file or a checker from the maker's family cannot pass.

A retry count alone does not give the owner a decision. Stop the affected
work for a recorded resource limit, an external blocker or a decision
reserved to the owner. Keep enough state to resume. Continue other work.

The shared runner is in `core/correction-contract.mjs`. It calls the
project's existing production ports. It does not choose a provider or
grant permission to spend money.

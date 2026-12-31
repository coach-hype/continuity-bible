---
title: ADR-028 Correct failed work before acceptance
doc_id: adr-028-correct-failed-work
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/decisions/ADR-028-correct-failed-work-before-acceptance.md
last_reviewed: 2026-12-31
canonical: true
status: active
what: This decision sets the steps for correcting failed work.
why: A failed check must stop acceptance while repair remains possible.
how: The existing maker, checker and record supply the steps.
next: Run node --test test/correction-contract.test.mjs.
---

# Correct failed work before acceptance

Machine Norms own the cost and who may act. This page only names the shared
steps a project uses when a check fails and the work can still be fixed.

1. Name what failed and show the proof.
2. Find the cause. Confirm you may change the source.
3. Change the source. Build it again.
4. Run the approved maker. Have a different tool check the new file.
5. Write the cause, the change, the file hash, and the result in history.

A new file passes only when every required check passes. The checker must
write the file hash and the built-spec hash. A missing check cannot pass. A
reused file cannot pass. A checker from the maker's own family cannot pass.

A retry count alone is not an owner decision. Pause only for a recorded
resource limit, an outside block, or a choice reserved to the owner. Keep
enough state to resume. Keep other work moving.

The shared runner lives in `core/correction-contract.mjs`. It calls the
project's existing production ports. It does not pick a provider. It does
not grant leave to spend money.

---
title: "Block E: how the engine keeps its promises"
doc_id: reference-block-e-architecture
triadic_leg: diataxis
diataxis_mode: lookup
canonical_path: docs/3-reference/BLOCK-E-ARCHITECTURE.md
status: active
last_reviewed: 2026-12-12
canonical: true
what: "The Block E record: each engine promise, the file that keeps it, and the test that goes red when it breaks."
why: "A promise with no check is a hope. This page ties each one to proof you can run."
how: "Find the promise below. Run the test it names. Each test also breaks a temp copy to show it can fail."
next: "If a row says not proven, treat it as open work. Do not count it as done."
---

# Block E: how the engine keeps its promises

Every row names the code that keeps a promise and the test that proves it. "Not proven" means just that.

## E1. The 14 technical principles

Source: the forensic report `2026-12-11_TECHNICAL-TERMS-AND-PRINCIPLES.md`, supplied by the owner on 2026-12-12. Each row says how the engine keeps the principle and the test that goes red when it breaks. No principle is retired. "Partly kept" names the open gap, which is open work, not done.

| # | Principle | Disposition | Kept by | Proof |
|---|---|---|---|---|
| 1 | Event sourcing: state comes from an append-only log | Kept | `core/journal.mjs` and `core/store.mjs` (`applyMutation`) write the change and its log line together. `spine.mjs journal-verify` in verify replays the log and names any hand edit. | `test/store-lifecycle.test.mjs`: "a hand edit is named, not absorbed" and "checkpoint and payload replay reconstruct exact bytes per revision"; gate G29 |
| 2 | Hash-chained receipts, hashes recomputed from bytes | Kept | Each journal entry stores the previous hash (`prev`). `scripts/receipts/chain-lint.mjs` checks receipt chains. G02 rehashes each picture file. | `test/receipts.test.mjs`, `test/continuity-gate.test.mjs`; gates G02, G28 and G29 |
| 3 | Two clocks: story time and when the system learned it | Partly kept | Story time: `requireAsOf` in `core/spine.mjs` refuses a read with no point and hides facts set later. System time: the journal replays any past revision. | `test/store-lifecycle.test.mjs`: "asOf read refuses without a point". Open: no one query asks both clocks at once. |
| 4 | One door for every change, guards run first | Kept | `applyMutation` takes a lock, runs the verify step, and puts the bytes back when it fails. `scripts/mutate.mjs` is the command door. A change that skips the door shows up in `journal-verify`. | `test/store-lifecycle.test.mjs`: "a change that fails verification is put back byte for byte"; `test/mutate.test.mjs` |
| 5 | Continuity checks act like a compiler, with no SKIP | Kept | Every gate fires or is retired with a reason (ADR-024). G35 fails a check that verify never runs. | Verify shows 0 SKIP. The mutation matrix breaks each of the 34 firing gates and sees it fail (`docs/3-reference/MUTATION-MATRIX.md`). |
| 6 | One home for each schema, a note for each move | Kept | G34 fails a stray schema copy. `schema/migrations/` holds one note for each of the 15 moves. | `test/continuity-gate.test.mjs` (G34), `test/preservation.test.mjs` |
| 7 | A derived index is a cache rebuilt from the spine | Partly kept | `core/spine.mjs` checks the index against its inputs (`staleness`). Each generated page has a `--check` mode in verify. | `test/spine.test.mjs`; each `--check` exits 1 when stale. Open: some generated pages, such as the parts map, are committed so readers can browse them. |
| 8 | AI output lands as a proposal; approval is the only way into canon | Kept | `scripts/gates/g25-proposals.mjs` checks proposal records. The store refuses a pending, stale or canon-naming proposal. The folio marks proposals NOT CANON. | `test/store-lifecycle.test.mjs`: "a proposal that names canon is refused"; gate G25; `test/folio.test.mjs` |
| 9 | Runs are transactions: verify, then wire or roll back | Kept for records | The store rolls back a failed change. A plate can only be `verified` or `wired` after a pass by a judge that is not the maker (ADR-026). Picture tools stay outside the engine on purpose, so it works with any of them. | `test/store-lifecycle.test.mjs`, `test/art-ledger-judge.test.mjs`, `test/art-ledger.test.mjs` |
| 10 | Known debt is counted, dated and only shrinks | Kept | The boundary list, the self-explaining list and the art ledger's unjudged list only shrink. `core/gaps.mjs` refuses an undated or expired gap. | `test/gaps.test.mjs`, `test/art-ledger-judge.test.mjs`; gate G33 |
| 11 | Downstream pins upstream by commit and per-file hash | Kept | `scripts/check-pin-closure.mjs` and the sync tool. See E5. | `test/propagation.test.mjs`, `test/sync-continuity-ssot.test.mjs`; gate G31 |
| 12 | The engine holds no story nouns | Kept | `scripts/guard-engine-boundary.mjs` and its [shrink-only list](../4-explanation/concepts/SHRINK-ONLY-LIST.md). See E3. | `test/story-noun-contamination.test.mjs` |
| 13 | One id per run; replaying a step applies it once | Partly kept | `applyMutation` takes an `idempotencyKey` and refuses a second write. Receipts carry a `runId`. | `test/store-lifecycle.test.mjs`: "the same proposal twice applies once". Open: agent relays and picture runs do not yet share one id end to end. |
| 14 | Fail closed: anything missing is a named failure | Kept | A read with no point, a missing judge, a stray schema, a check that never ran, and a bad `/api/entry` path each fail with a reason. | `test/store-lifecycle.test.mjs`, `test/art-ledger-judge.test.mjs`, `test/folio.test.mjs` (F5); gates G34 and G35 |

## E2. The ten downstream mechanisms, P1 to P10

These names come from the COA-1241 comment. The full packets were not supplied, so each row covers the mechanism as named.

| Mechanism | Kept by | Proof |
|---|---|---|
| P1 dated gap | `core/gaps.mjs`: `gapOpen`, `gapExpired`, `gapVerdict`. `check-rules-on.mjs` and `check-pixel-readings.mjs` both call it. | `test/gaps.test.mjs`: one wording for an expired gap, and a scan that finds no date compare outside `core/gaps.mjs` |
| P2 approval pair | `scripts/character-spine.mjs`: an approved slot needs a real maker and a real judge, and they may not be the same | `test/character-spine.test.mjs`: placeholder names and a case or space variant of the maker both fail |
| P3 one meaning of green | `npm run verify` is the pre-push hook and the only CI step | `test/hook-ci-parity.test.mjs` runs the real hooks and reads `.gitlab-ci.yml` |
| P4 art [provenance](../4-explanation/concepts/MADE-BY-RECORD.md) | `check-art-ledger.mjs`, run by verify on `data/art-ledger.json` when it exists | G03 now checks that verify really ran it. A name in the verify text is not enough. `test/continuity-gate.test.mjs` |
| P5 per-slot picture proof | `reference_pack` slots carry a sha256, `made_by` and `checked_by` | `test/character-spine.test.mjs` |
| P6 propagation | `scripts/check-pin-closure.mjs` and the sync tool | see E5 |
| P7 migration notes | `schema/migrations/`: one note for each of the 15 schema moves | `test/preservation.test.mjs` checks each moved schema's meaning |
| P8 generated freshness | `--check` modes for the prop index, showcase, research index, film glossary, [story audit](../4-explanation/concepts/STORY-AUDIT.md) and parts map, all in verify | each check exits 1 when its output is stale |
| P9 receipt chain | `scripts/receipts/chain-lint.mjs`, `scripts/gates/verify-receipt.mjs`, `scripts/gates/g28-receipts.mjs` | G28 and `verify-receipt --all receipts` in verify |
| P10 [two masters](../4-explanation/concepts/TWO-MASTERS.md) | `docs/4-explanation/concepts/TWO-MASTERS.md`, and the engine holds no story nouns | E3 below |

## E3. No story nouns in the engine

- `test/story-noun-contamination.test.mjs` reads real downstream names at test time from `git show bdb76ea:registry/climax-plates.json`. It can also take more names from the `CONTINUITY_DOWNSTREAM_NAMES` setting. No name is committed.
- It scans `core/`, `scripts/`, `schemas/` and `gates/` and finds none.
- Negative control: it puts a name into a temp copy of `core/gaps.mjs` and the scan goes red.
- Rename test: it renames the example cast to the downstream names in a temp copy. The story check, `check.mjs` and the coherence check give the same verdicts. So no check depends on a name.
- Two engine files were cleaned: a schema description and a slot-spec example both named a downstream character. Both now use neutral words.

## E4. One gap engine

All dated-gap logic lives in `core/gaps.mjs`. `check-rules-on.mjs` uses `gapExpired` for its expiry message. `check-pixel-readings.mjs` uses `gapOpen` for its exemption dates. `test/gaps.test.mjs` fails if any other file compares a gap date to today.

## E5. Pin closure

- `node scripts/check-pin-closure.mjs` (in verify) refuses a pin that is missing, pinned twice, or points at a file that is gone.
- It follows every local import: `import from`, `export from`, a bare `import "./x"`, and a literal `import("./x")`.
- New in Block E: it also checks where each import lands after a pull. The template is mixed. Most scripts go flat into `scripts/continuity-bible/`, while `core/` and six gates keep their folders. So an import that works here can point at nothing in a story repo. Three did: `check-pixel-readings.mjs` and `mutate.mjs` reached `../core/`, and `check-scene-context.mjs` reached `../resolve-scene-context.mjs`. Each now carries two literal imports, one per layout, and loads the one that exists.
- Proof: `test/propagation.test.mjs` builds a temp repo with the same mixed layout. A plain `../core` import is refused. The two-import form, or a nested target, clears it.
- Consumer round trip: `test/sync-continuity-ssot.test.mjs` follows the adoption guide in an empty folder. It pulls, checks offline and online, then runs the pulled checks. That test caught the `core/gaps.mjs` break.
- Offline integrity: `sync-continuity-ssot.mjs --check` compares each copy with the sha256 in the pulled manifest, with no network.

## E6. Hooks and CI agree, and nothing waits for a person

`test/hook-ci-parity.test.mjs` runs the real `pre-push` and `pre-commit` hooks in a temp repo with a traced `node`. It checks that:

- CI runs exactly `node --version` and `npm run verify`.
- `pre-push` runs `npm run verify` and stops the push when it fails.
- Every check `pre-commit` starts is also a verify step.
- `pre-commit` blocks an unexplained doc, just as the doc check does.
- No hook, gate or verify script reads `/dev/tty` or a readline prompt.

No check issues its own exception. A gap needs a dated row in `gaps/continuity-gaps.json`, and the gap engine refuses an undated or expired one.

## E7. One hash in every process

`test/propagation.test.mjs` proves the CLI and the module compose the same hash, and two fresh processes compose one hash. G32 checks the same thing in verify.

## Left open

- E1: principles 3, 7 and 13 are partly kept. Each row names its open gap.
- The P1 to P10 packets were not supplied. Each row above matches the mechanism by its name only.
- The facial-DNA cast page still names a downstream cast. It sits on the boundary guard's shrink-only list and belongs in the story repo.
- Some schemas and registry roles carry labels about how people attach to each other. They sit in the boundary guard's baseline and were not changed.

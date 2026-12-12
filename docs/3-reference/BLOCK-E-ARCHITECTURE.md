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

Not proven. The text of the 14 principles was not in the Block E prompt, the repo, COA-1241, COA-1116 or the shared Drive. A disposition matrix needs each principle's own words, so this page does not invent one. The seven rules in `docs/4-explanation/OPERATING-CONSTITUTION.md` are a different list. When the 14 are supplied, add one row each here with: kept by, test, or retired with a reason.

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

- E1 cannot be filled until the 14 principles' text is supplied.
- The P1 to P10 packets were not supplied. Each row above matches the mechanism by its name only.
- Two docs and two tests still name one downstream character in prose. The engine boundary guard does not cover docs or tests. Changing that guard would widen Block E, so it is listed here.
- Some schemas and registry roles carry labels about how people attach to each other. They sit in the boundary guard's baseline and were not changed.

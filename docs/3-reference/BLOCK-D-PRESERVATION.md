---
title: "Block D: what the rebuild kept from the baseline"
doc_id: reference-block-d-preservation
triadic_leg: diataxis
diataxis_mode: lookup
canonical_path: docs/3-reference/BLOCK-D-PRESERVATION.md
status: active
last_reviewed: 2026-12-12
canonical: true
what: "The Block D record: what the rebuild kept from base commit bdb76ea, and the check behind each claim."
why: "Saying we kept everything means nothing unless a check goes red when a thing is lost."
how: "Find the part you care about below. Each row names the file and the command that proves it."
next: "If a check here fails, fix the file it names, or record why the file moved or was retired."
---

# Block D: what the rebuild kept from the baseline

The baseline is commit `bdb76ea1ab63335f3e4adef446464aa7851f6ba9`. Every claim below has a check that runs in `npm run verify` or in `npm test`, and a negative control that breaks a temp copy to show the check can fail.

## D1. The exact baseline file set

- `docs/3-reference/BASELINE-TREE.json` lists all 954 paths git holds at the baseline, with each blob hash and the 45 npm command names.
- `node scripts/check-inventory.mjs` (run by verify) re-reads `git ls-tree -r bdb76ea` when the commit is in the clone and fails if the list differs. A hand edit fails.
- 937 paths are still in place. 17 left their old path, and each has a row: 15 schemas moved to `schemas/`, the gate ledger moved from `proposals/gates-phase-3/` to `gates/` (it grew from 22 to 35 gates), and `registry/climax-plates.json` is retired.
- A moved file must exist at its target. A moved schema must keep the meaning it had at the baseline (see D3), so a move pointed at the wrong file fails.
- A retired file needs a reason, an owner role, a date and a `git:<commit>:<path>` pointer whose blob is the baseline blob. A pointer git cannot find fails.
- The old 202-row `PRE-SPINE-INVENTORY.md` check still runs too. It is a subset; the git list is the proof.
- To update the list after a planned move: add the row, then run `node scripts/check-inventory.mjs --refresh-baseline`.
- Tests: `test/preservation.test.mjs` removes a file, misroutes a move, edits a moved schema, breaks a retirement and hand-edits the list. Each one fails.

## D2. The eight character-spine functions

- `test-support/character-spine-capture.mjs` runs fixed inputs through `garmentTopologyConstraints`, `evaluateAbsencePredicate`, `isDevicePresent`, `filterSpineForContext`, `proportionContract`, `resolvePromptTokens`, `referencePrompt` and `renderSheet`, on both character registries, in a temp folder.
- The output from the baseline files is saved in `test/fixtures/preservation/character-spine.bdb76ea.json` (346 cases). Today's code gives byte-identical output.
- The test also rebuilds the golden file from the baseline blobs in git, so the golden file cannot drift.
- Negative control: a one-word change to `renderSheet` or a stubbed `garmentTopologyConstraints` changes the output and fails.
- The only code change in `character-spine.mjs` since the baseline is the schema path lookup, which now finds the schema in `schemas/`.

## D3. The 15 schema moves

Each schema moved from `scripts/` to `schemas/`. For every move:

- the target exists and there is one copy (no duplicate is left in `scripts/`);
- every code path that reads it finds it, in the repo layout and in a pinned consumer layout (`resolveSchema` looks in `scripts/`, `../schemas` and `../../schemas`);
- its meaning hash matches the baseline. The hash covers every keyword that changes what passes, and ignores `description`, `title`, `$id` and `$comment`. A field named `description` inside `properties` still counts;
- invalid input still fails, as covered by each schema's own tests.

The meaning check found one real defect. An earlier pass had put six text strings inside `properties` maps of `jev-system-one.v1.schema.json`, which made a fake field named `description`. They are removed, and the schema now has the baseline's rules again. Its three `type` fields gained real descriptions.

`signature-lock.v1` had no code reader at the baseline either. It is pinned through `examples/continuity-sync.template.json`.

## D4. Checks that verify did not run at the baseline

At the baseline, 24 check and gate modules were not named in the verify command. Today, verify's execution trace (a run, not a text match) shows where each one stands:

| Module | Today |
|---|---|
| `check-affordance`, `check-panel-contract`, `check-panel-spec`, `check-pixel-readings`, `check-plan`, `check-signature-lock`, `check-story-art`, `check-story-built`, `check-story-coherence`, `check-story-retired` | run as a program during verify |
| `gates/check-character-state`, `gates/check-diegetic-chronology`, `gates/check-portrait-vision`, `gates/check-scene-context`, `gates/check-scene-faces`, `gates/face-scope`, `gates/image-check-contract`, `gates/judge-rubric` | run as a program during verify |
| `gates/face-embed`, `gates/face-locate`, `gates/integrity`, `gates/prepare-image`, `gates/vision-measure` | helper modules, loaded by the checks above during verify |
| `gates/calibrate-thresholds` | retired in `gates/continuity.gates.json` (`retired_checks`), with its reason there |

The handoff prompt counted 15. This list is built from the baseline itself and covers all of them. G03 and G21 also now require a real run: a name kept only in an `echo` or a comment fails (`test/continuity-gate.test.mjs`).

## D5. The four archived climax plates

The plates came from a product repo. Their cast is not in this repo's character registry, and their cutout pictures were never in this repo (there were no files under `products/` at the baseline). They are retired in `BASELINE-TREE.json` with a git pointer to blob `c3cde8e5f74343089c990598979b6621bc5b20ad`. `examples/archive/README.md` used to name a file that was never committed; it now gives the git pointer. The capability stays: `schemas/climax-index.schema.json` with the neutral fixture `test/fixtures/climax-plates/neutral.json`.

## D6. Docs answer the four questions at grade 8

`node scripts/check-self-explaining.mjs` passes on 458 parts. Every markdown doc now answers What, Why, How and Next at grade 8 or below. Seven docs that were exempt now pass (`CLAUDE.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, the start tutorial, two how-to pages and one explanation). 32 parts stay on the exemption list, which can only shrink: code, tests and two schemas. None of them is a doc.

## The 45 npm commands

Each command ran with no arguments in a clean copy of the baseline and of today's tree. Exit codes match for all 43 that ran. `hooks` was skipped because it writes into the shared git hooks folder, and `changelog` was skipped because it needs `git-cliff`, which is not installed. Exit code 2 means the command printed its usage, the same in both trees. Five commands differ only in file counts (`check`, `check:invariants`, `check:self-explaining`, `parts-map`, `private`), and `test` runs 738 tests at the baseline and more today.

| Command | Baseline exit | Today exit |
|---|---|---|
| `anchor` | 0 | 0 |
| `audit:build` | 0 | 0 |
| `audit:check` | 0 | 0 |
| `build` | 0 | 0 |
| `build:derived` | 0 | 0 |
| `changelog` | SKIP |  |
| `check` | 0 | 0 |
| `check:affordance` | 0 | 0 |
| `check:art-ledger` | 0 | 0 |
| `check:boundary` | 0 | 0 |
| `check:film-glossary` | 0 | 0 |
| `check:invariants` | 0 | 0 |
| `check:locks` | 0 | 0 |
| `check:pixels` | 2 | 2 |
| `check:props` | 0 | 0 |
| `check:rules-on` | 0 | 0 |
| `check:self-explaining` | 0 | 0 |
| `check:story` | 0 | 0 |
| `docs:check` | 0 | 0 |
| `film-glossary` | 0 | 0 |
| `hooks` | SKIP |  |
| `migrate` | 0 | 0 |
| `new-character` | 1 | 1 |
| `parts-map` | 0 | 0 |
| `plan-film` | 2 | 2 |
| `private` | 0 | 0 |
| `prop-index` | 0 | 0 |
| `receipts:verify` | 0 | 0 |
| `render` | 2 | 2 |
| `research:ask` | 2 | 2 |
| `research:card` | 2 | 2 |
| `research:extract` | 2 | 2 |
| `research:index` | 0 | 0 |
| `research:overlap` | 2 | 2 |
| `research:pack` | 2 | 2 |
| `research:verify` | 2 | 2 |
| `sheet:character` | 2 | 2 |
| `showcase` | 0 | 0 |
| `story` | 2 | 2 |
| `tag` | 2 | 2 |
| `test` | 0 | 0 |
| `test:showcase` | 0 | 0 |
| `tokenize` | 2 | 2 |
| `variants` | 2 | 2 |
| `verify` | 0 | 0 |

## Base test names that left the suite

| Old name | What happened |
|---|---|
| the whole 22-gate list passes on the clean repo fixture | renamed to "the shipped gate list covers every rule once and names a real check" when the ledger grew to 35 gates |
| the clean fixture passes every gate with a hook's GIT_DIR set | renamed to "the clean fixture passes the data gates with a hook's GIT_DIR set" |
| climax-index schema validates registry/climax-plates.json | renamed to "climax-index schema validates a neutral climax-plates fixture" when the plates were retired |
| a check counts as wired when the caller leaves the .mjs off | removed in Block C: text wiring was replaced by execution evidence |

## Known limits

- The baseline art-ledger fixture `proposals/gates-phase-3/fixtures/clean/data/art-ledger.json` fails `check-art-ledger.mjs` with 6 errors (unknown fields `maker` and `judge`). The schema has no field for them. This is recorded, not hidden.
- No npm dependencies were added.

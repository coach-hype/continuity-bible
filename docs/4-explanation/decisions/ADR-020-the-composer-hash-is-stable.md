---
title: ADR-020 The composer hash is stable
doc_id: adr-020-the-composer-hash-is-stable
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/decisions/ADR-020-the-composer-hash-is-stable.md
status: active
last_reviewed: 2026-12-10
canonical: true
what: One hash rule drops run-only fields, sorts object keys and keeps list order, so the same inputs give the same hash.
why: A hash that changes when nothing changed cannot prove that a bundle, a receipt or an index is the same.
how: Import hashOf or canonicalJson from core/hash.mjs. Never write a second hash rule.
next: Run node scripts/spine.mjs entry INV-010 twice and compare the inputHash lines.
---

# ADR-020: the composer hash is stable

**Status:** accepted, 2026-12-10.
**Built in:** step 4 of the 2026-12-10 build plan, used by step 8. The code is `core/hash.mjs`, `core/compose.mjs` and `core/receipts.mjs`.

## Context

The composer assembles one bundle per canon entry: the statement, the enforcement block, the evidence, the cast, the props, the plates, the matching text rules, the source paths and the canon hash. A receipt records what a run read and wrote. Both need a short value that changes only when the content changes.

The obvious values do not work. A build time changes on every run. A file modification time changes on copy. Key order in a parsed JSON object is not fixed across tools. Any of these in a hash makes two identical bundles hash differently, and a receipt then proves nothing.

## Decision

`core/hash.mjs` holds the only hash rule:

- `canonicalJson(value)` walks the value. It sorts object keys, keeps list order, drops keys that only describe a run, and writes no whitespace.
- The dropped keys are `builtAt`, `mtime`, `generatedAt`, `timestamp`, `checkedAt`, `_file`, `_root` and `inputHash`. They sit in one set, `VOLATILE`.
- `hashOf(value)` hashes that text with SHA-256 and returns it with a `sha256:` prefix.
- `fileHash(file, fs)` hashes the bytes of one file. It is for files, not for records.

`core/compose.mjs` calls `composeEntry({ id, spine })` to build one bundle and returns `{ ...bundle, inputHash: hashOf(bundle) }`. `composeAll({ spine })` maps every canon entry through it. `scripts/spine.mjs entry INV-010` prints the `inputHash`; `compose` writes a receipt whose inputs and output are bound by hash.

No other file re-implements this. The index in [ADR-019](ADR-019-the-index-is-derived-and-proves-itself-stale.md) uses `hashOf`, and so do the receipts.

## Alternative rejected

**Hash the raw file bytes for a record.** It is simpler and needs no walk. It also changes when a formatter reorders keys, adds a trailing newline or reformats indentation, with no change in meaning. Every reformat would look like a content change.

**Hash a JSON string with `JSON.stringify` as written.** Key order then depends on how the object was built. Two runs that produce the same facts in a different order would hash differently.

**Keep the timestamp in the hash and accept some noise.** Then a receipt cannot answer "did this input change since the last run". The whole point of a receipt is that the answer is yes or no.

## Consequences

- The same inputs give the same hash on every run and on every machine.
- List order is part of the content. Reordering a list changes the hash on purpose, because order can carry meaning.
- Adding a field to a bundle changes the hash on purpose. That is a real content change and it should be visible.
- The `VOLATILE` set is the one place to name a new run-only field. A field left out of that set will make every run look different.
- A file's bytes and a record's meaning use two functions, `fileHash` and `hashOf`. A receipt uses both, and each line says which one it used.

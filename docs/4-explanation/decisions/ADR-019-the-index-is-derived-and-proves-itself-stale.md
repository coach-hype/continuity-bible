---
title: ADR-019 The index is derived and proves itself stale
doc_id: adr-019-the-index-is-derived-and-proves-itself-stale
triadic_leg: diataxis
diataxis_mode: understand
canonical_path: docs/4-explanation/decisions/ADR-019-the-index-is-derived-and-proves-itself-stale.md
status: active
last_reviewed: 2026-12-10
canonical: true
what: The index file is a cache built from canon, the registry and the plates, and it can say when it is out of date.
why: A saved index goes wrong in silence when a source changes, and a reader then trusts an old answer.
how: Run node scripts/spine.mjs reindex to write it, then status to prove it is current.
next: Read the status line. If it says stale, run reindex and commit nothing.
---

# ADR-019: the index is derived and proves itself stale

**Status:** accepted, 2026-12-10.
**Built in:** step 3 of the 2026-12-10 build plan, checked by step 11. The code is `core/index.mjs` and `scripts/ci.mjs`.

## Context

The spine builds lookups in memory: id to character, name to id, token to plate, canon id to entry, owner to entries. Building them on every read costs time. Saving them to a file saves that time, and it creates a new risk: the saved file can be older than the sources it came from. A reader would then get a correct-looking answer from an old file.

Two common ways to judge freshness also fail here. A file modification time changes when a file is copied or checked out, so it lies. A build timestamp says when the cache was made, not whether its inputs moved.

## Decision

1. **The index is a cache, never a source.** `core/index.mjs` builds it from `registry`, `canon` and `plates` with `buildIndex`. The output holds the lookups, the counts, `canonHash`, `inputHash` and `builtAt`.
2. **It lives at a known path.** `INDEX_REL` is `registry/.index/records.json`. `writeIndex` writes it and `readIndex` reads it.
3. **Freshness is a content hash.** `inputHash` is `hashOf({ canonHash, registry: registry.characters, invariants, plates })`. `isStale` reads the saved file and compares its `inputHash` with one built now. Equal means current. Different means stale, and the message prints the first 16 characters of both hashes plus the fix: run `reindex`.
4. **A missing index is stale.** No file is not "unknown". It is a cache that was never built, and the message says so.
5. **The folder is never committed.** `registry/.index/` is in `.gitignore`. A derived file in git would leave `git status` dirty after every run and would invite a hand edit.
6. **CI rebuilds and checks.** `scripts/ci.mjs` runs `node scripts/spine.mjs reindex`, then `status --json`, and fails when `stale` is not `false`.

## Alternative rejected

**Commit the index so every clone starts warm.** It is faster on the first read. It also tracks a derived file, and it goes stale the moment someone edits the registry without rebuilding. The rule that no derived file is tracked is older than this decision, and it wins.

**Trust the file modification time.** It is one system call and no hash. It also changes on checkout, on copy and on touch, with no edit to the content. A reader would rebuild for no reason, or trust a file that was replaced. A content hash answers the real question.

**Rebuild on every request and save nothing.** This is correct and slower. The receipt panel and the command line both ask for status often, and the saved file lets `status` prove the saved copy matches the sources.

## Consequences

- A stale index is a named failure, not a silent wrong answer. The line carries both hashes and the one command that fixes it.
- `registry/.index/` stays out of git, so `git status` stays clean after a verify run.
- The input list is the contract. A new source that changes a lookup must join `buildIndex`, or the hash will say "current" while the answer is wrong.
- `builtAt` changes on every build. It is in the `VOLATILE` set in [ADR-020](ADR-020-the-composer-hash-is-stable.md), so it cannot change `inputHash`.
- A reader may use the in-memory index at any time. The saved file exists to answer "is the copy on disk current", not to serve reads.

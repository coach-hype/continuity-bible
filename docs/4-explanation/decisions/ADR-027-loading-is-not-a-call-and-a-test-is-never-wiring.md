# ADR-027: loading is not a call, and a test is never wiring

**What this is:** the decision on how gates G09 and G35 tell a real run from a fake one. It covers two holes that an audit of the Block C fix found.
**Why it exists:** after Block C, G09 and G35 judged what `npm run verify` really ran. Two fakes still passed. A gate helper passed when an unused import loaded it and its own body called one of its functions. And a check passed when only a test ran it, if the test step was spelled `env CI=1 node --test`.
**How to use it:** nothing to do by hand. Run `node scripts/verify-continuity.mjs --root . --only G35-silent-checks`. The probes for both holes live in `scripts/false-wiring-probes.mjs`.
**Next step:** if you find a new way to fake a run, add it to `FALSE_WIRING` or `HELPER_FALSE_WIRING`. The test and the mutation matrix then probe both gates against it.

## Decision

1. **Loading is not a call.** A gate helper counts as called only when, in one process, one of its functions ran more times than loading the helper alone makes it run. The gate learns the load-only counts by importing the helper in a fresh process with V8 coverage on. If the helper cannot load alone, it does not count as called. It must then run as a program, or be retired in writing. This fails closed.
2. **A test is never wiring, however the step is spelled.** The trace probe marks a test process. It reads node's own sign: a `--test` flag. The test runner has `--test`, and node gives each test-file process its `--test-*` options, such as `--test-isolation`. Every process a test starts inherits the mark through its environment. A marked process is never recorded as a run, and its coverage file is dropped.

## The decision matrix

Each option was scored against the brief ("Replace textual presence as acceptance evidence with actual executable reachability and execution evidence", "Do not merely strip comments or add regex exceptions", "Do not add a second registry, parser dependency or parallel verification engine") and against `AGENTS.md`.

### Hole 1: a helper's own body calls its function

| Option | Proof from a run, not text | No new parser or package | No second registry | Fails closed | Keeps real helpers green |
| :--- | :--- | :--- | :--- | :--- | :--- |
| A. Keep "any function ran" | fails: loading buys green | holds | holds | fails | holds |
| B. Count only exported functions, found by reading the source | partly: reads text | fails: a source reader | holds | partly | holds |
| C. Helpers must run as programs only | holds | holds | holds | holds | fails: real helpers that checks call would turn red |
| D. Compare each process with a load-only run of the same helper | holds: both counts come from V8 | holds: node's own coverage | holds | holds: a helper that cannot load alone does not count | holds |

Option D is the only one that keeps every rule.

### Hole 2: a test step that does not look like one

| Option | Proof from a run, not text | No regex exception | Works for any spelling | Fails closed |
| :--- | :--- | :--- | :--- | :--- |
| A. Widen the word match in `isTestStep` | fails: still reads the command text | fails: one more pattern | fails: the next spelling slips by | fails |
| B. Ban test steps with a prefix | fails: reads text | fails | fails | partly |
| C. Mark the test process and let every child inherit the mark | holds: node itself says it is a test | holds | holds | holds: a marked process is never a run |

Option C is the only one that keeps every rule. `isTestStep` stays: it skips a plain test step early, which saves time. It is no longer what keeps a test out of the evidence.

## Consequences

- Both holes have a probe that passes on real wiring, fails on the fake, and passes again when restored. `test/continuity-gate.test.mjs` and `node scripts/mutation-matrix.mjs` run them.
- G35 runs one short extra process for each helper that verify loaded. The replay already takes the longest.
- A helper whose module body needs arguments or files to load does not count as called. It must run as a program or be retired. No such helper exists today: the shipped repo stays green.

## Also called

execution evidence, coverage baseline, [separation of duties](../concepts/SECOND-CHECKER.md), fail closed.

## Added 2026-12-12: the test mark must hold on Node 22

The server check runs Node 22. There the "env CI=1 node --test" probe got through. Two fixes: a test step stays a test step with an environment in front of it, and the probe marks any process inside the replay that carries `NODE_TEST_CONTEXT`.

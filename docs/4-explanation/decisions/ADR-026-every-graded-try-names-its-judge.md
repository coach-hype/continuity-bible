# ADR-026: every graded try names its judge

**What this is:** the decision that each picture try graded pass or fail records the tool that judged it, and that the judge is never the maker.
**Why it exists:** the ledger schema refused the `maker` and `judge` fields, while gate G04 failed any graded try without them. No real ledger could pass both checks.
**How to use it:** put `judge` (and `maker` when it differs from the row `model`) on each graded try, then run `node scripts/check-art-ledger.mjs <ledger>`.
**Next step:** if an old ledger fails with "names no judge", list those tries on `art-ledger.unjudged.json`. Never guess an old judge.

## Decision

1. A try gets two optional fields: `maker` and `judge`. Each holds an adapter id, such as `picture-judge`. The field name is the role.
2. A try graded `pass` or `fail` must name a `judge`. The judge must differ from the maker. The maker is the try's `maker`, else the row `model`.
3. A try graded before judges were recorded is UNVERIFIED. It passes only while its key (`plate-id#attempt`) is on `art-ledger.unjudged.json` beside the ledger. The list only shrinks: an entry that names a judged try, or no try, fails.
4. An optional `art-ledger.config.json` beside the ledger lists adapter ids, each with a role and a family. When it exists, the judge must be a listed judge, and it must not share the maker's family.
5. Append-only mode refuses a new graded try with no judge. Only tries logged before the base can stay unjudged.

## The decision matrix

Each option was scored against the rules in `AGENTS.md`.

| Option | 11 maker is not judge | 7 any vendor | 14 nothing hard-coded | 12 proof, no made-up facts | Add, never replace | 13 no new sign-off |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| A. Do nothing | fails: no record of the judge | holds | holds | fails: G04 and the schema disagree | holds | holds |
| B. Require `judge` everywhere, now | holds | holds | holds | fails: old ledgers must be filled with guessed judges | fails: old rows rewritten | holds |
| C. Optional field, graded tries need it, old tries on a [shrink-only list](../concepts/SHRINK-ONLY-LIST.md) | holds | holds: ids, never company names | holds: ids and families come from config | holds: old tries stay UNVERIFIED and are counted | holds: no old row changes | holds: the judge is a role the rules already name |
| D. A judge per row, not per try | partly: one row can hold tries judged by different tools | holds | holds | partly | holds | holds |

Option C is the only one that keeps every rule. A per-try field also matches gate G04 and its fixtures, which already read `maker` and `judge` on each try.

## Consequences

- The ledger check and gate G04 now agree. The G04 clean fixture passes the ledger check, and `test/art-ledger-judge.test.mjs` proves it.
- A planted maker equal to the judge fails in the ledger check's own fixtures. The mutation matrix already plants the same break for G04.
- The command prints how many tries are UNVERIFIED, read from the list. Nobody types that number.
- The engine ships no adapter list. Each story repo writes its own config.

## Also called

[separation of duties](../concepts/SECOND-CHECKER.md), four-eyes check, grader [provenance](../concepts/MADE-BY-RECORD.md).

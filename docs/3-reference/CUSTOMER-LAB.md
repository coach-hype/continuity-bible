---
title: "Customer lab: personas, message tests, the run ledger and baselines"
doc_id: ref-customer-lab
triadic_leg: diataxis
diataxis_mode: reference
canonical_path: docs/3-reference/CUSTOMER-LAB.md
status: active
last_reviewed: 2026-12-30
canonical: true
what: The one home for customer testing. It names the files a lab holds, the scripts that run it and the rules each run must pass.
why: Tests made one at a time were thrown away, and their readers drifted. A lab keeps the readers, the questions and every run, so results add up.
how: Copy examples/customer-lab into a private repo, fill it in, then run the panel, ledger and baseline scripts on it.
next: Write your product's coverage file, then its first test.
---

# Customer lab

**What this is:** the one home for customer testing. It names the files a lab holds, the scripts that run it and the rules each run must pass.

**Why it exists:** tests made one at a time were thrown away, and their readers drifted. A lab keeps the readers, the questions and every run, so results add up.

**How to use it:** copy `examples/customer-lab` into a private repo, fill it in, then run the panel, ledger and baseline scripts on it.

**Next step:** write your product's coverage file, then its first test.

*Also called:* message testing, simulated customer testing, Jev panel, dry run log.

Every simulated result says it is simulated. No script picks the copy that ships.

## Where things live

The engine is here: schemas, scripts, a made-up demo lab and this page. A product's lab is private: its personas, tests, runs, ledger and baselines. That is the rule in `PRODUCT.md`: structures in the Bible, facts in the story or product repo. The private lab pins these scripts the way story repos pin other Bible files.

## What a lab holds

| Path in the lab | What | Shape |
| :--- | :--- | :--- |
| `registry/dimensions.json` | every way a reader can differ, each value with its evidence ids | `schemas/persona-dimensions.v1.schema.json` |
| `registry/personas/<id>.json` | one simulated reader each: values, a short card, draft or sourced | `schemas/persona.v1.schema.json` |
| `registry/questions.json` | every closed question the judge is asked | `schemas/question-bank.v1.schema.json` |
| `products/<product>.json` | the reader groups every test of the product must include | `schemas/product-coverage.v1.schema.json` |
| `tests/<product>/<id>.json` | one set of copy tests with decoys | `schemas/message-test.v1.schema.json` |
| `runs/<run id>/` | the frozen test, raw answers, results, report, receipts and screenshots | files named in the ledger line |
| `ledger/runs.jsonl` | one line per run of any kind | `schemas/lab-run.v1.schema.json` |
| `baselines/<product>.json` | the champion for each slot and the run that set it | written by `baseline.mjs` |

The settings every script reads are in `customer-lab.config.json`: the judge command, the tie band, the evidence bar and the promo code rule.

## The rules

1. **Readers come from the registry.** A test names persona ids. It never types a reader.
2. **A persona is sourced only with evidence.** Each value it uses needs the number of findings in the config. A draft persona can run, and the run says so.
3. **Coverage is checked.** A persona set that leaves a reader group or a control short does not run.
4. **Every test has a decoy.** If the decoy does not score lowest, the test is void and its numbers do not count.
5. **Choices are asked in both orders.** If the two winners differ, it is a close call.
6. **The rule is set before the run.** A test is sealed first. A sealed file that changed will not run.
7. **Every run leaves a ledger line and a folder.** That covers Jev panels, buyer path dry runs, promo code tests and product checks.
8. **Promo codes are deleted.** A 100 percent off code made for a test run is deleted when the run ends. A line with a code that has no `deleted_at` fails the check.
9. **The ledger only grows.** `ledger.mjs check --against <ref>` fails if an old line changed.
10. **Results compare only within a series.** Two runs compare when their persona set, questions and model match. The baseline says when a new series starts.

## Commands

```bash
node scripts/customer-lab/panel.mjs --lab <dir> --test <file>            # the plan and cost; calls nothing
node scripts/customer-lab/panel.mjs --lab <dir> --test <file> --seal     # fix the test before the run
node scripts/customer-lab/panel.mjs --lab <dir> --test <file> --run      # ask the judge, write the run and its ledger line
node scripts/customer-lab/ledger.mjs check --lab <dir> --against HEAD    # in the lab's pre-commit hook and CI
node scripts/customer-lab/ledger.mjs append --lab <dir> --row <file>     # add a dry run, promo test or product check
node scripts/customer-lab/baseline.mjs compare --lab <dir> --run <id> --promote
```

This page sits on top of [the simulation standard](CUSTOMER-SIMULATION-FRAMEWORK.md), which covers long story runs, and [the fast linter page](CUSTOMER-SIMULATION-AND-TESTING-FRAMEWORK.md).

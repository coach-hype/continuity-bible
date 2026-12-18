---
title: Record a shot in production state
doc_id: how-to-record-a-shot
triadic_leg: diataxis
diataxis_mode: solve
canonical_path: docs/2-how-to/HOW-TO-RECORD-A-SHOT.md
status: active
last_reviewed: 2026-12-18
canonical: true
what: How to move a shot through the production state record.
why: A shot needs one exact file, exact inputs, and an independent check before it can be used.
how: Run one command from the repo root and read the next step it prints.
next: Run node scripts/production-state.mjs status.
---

# Record a shot in production state

This guide shows the one safe path for a shot. The record is `registry/production-state.json`. The rules live in `scripts/production-state.config.json`.

The [production state](../4-explanation/concepts/PRODUCTION-STATE.md) record is the one home for what a shot may use now.

## Check the current state

Run:

```bash
node scripts/production-state.mjs status
```

It prints each shot state and the legal next moves.

Run the gate too:

```bash
node scripts/production-state.mjs check
```

A pass means every hash, reference, step, receipt, and derived file matches.

## Move a shot

Use one command for each step.

1. Compile the prompt job. This moves `planned` or `held` to `prompt_ready`.

```bash
node scripts/production-state.mjs compile --shot 01 --by agent:writer
```

2. Record the rendered picture and the checker receipt. This moves `prompt_ready` to `rendered`.

```bash
node scripts/production-state.mjs record --shot 01 --file path/to/shot.png --receipt path/to/receipt.json --maker image-tool --width 941 --height 1672 --by agent:maker
```

3. Accept, hold, or reject the current picture. Only `rendered` can accept.

```bash
node scripts/production-state.mjs accept --shot 01 --by human:owner --reason "meets the brief"
node scripts/production-state.mjs hold --shot 01 --by agent:maker --reason "needs a new render"
node scripts/production-state.mjs reject --shot 01 --by agent:maker --reason "wrong hand"
```

4. Retire an old accepted picture.

```bash
node scripts/production-state.mjs retire --shot 01 --by human:owner --reason "replaced by the new version"
```

Every move writes through the one store. The gate checks the record after the write.

## What the gate stops

The [gate](../4-explanation/concepts/GATE.md) named G36 stops these problems:

- A rejected or held reference is used by a later shot.
- A picture changed after it was accepted.
- The plan changed and the record hash is old.
- The prompt hash does not match the compiled job.
- The maker is also the checker.
- The attempt count is above the limit.
- A derived page does not match the record.

## Fix a fail

Read the first line from `check`. It names the shot, the field, and the fix. Change the input or run the named command. Then run `check` again.

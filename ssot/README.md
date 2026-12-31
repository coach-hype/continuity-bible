# SSOT spine

**What this is:** the one home for every character fact and every continuity setting Story Bibler ships.

**Why it exists:** when the same value lives in two places, one of them goes stale. Here each value lives once, and a wrong or unknown value fails at check time.

**Benefits:**

- One place to look, and one place to edit.
- A typo or a bare typed name stops the program with one plain fix line.
- Growth in the schemas shows up as a reviewable diff under `schemas/`.

**How to use it:**

| File | What it holds |
| --- | --- |
| `character-registry.json` (repo root, or your story folder) | Names, pronouns, looks, canon tags, forms |
| `schemas/` | Shapes for registries, panels, continuity sheets, art origin |
| `scripts/names.mjs` | Token resolve — the only path that turns `{{id}}` into words |
| `scripts/check.mjs` | Gate that refuses bare names and unknown tokens |
| `scripts/one-home.config.json` | Facts that must not be retyped in code |
| `scripts/remotes.config.json` | GitLab work remote and GitHub publish remote |

Your own story settings go in your story folder. This repository keeps demo and framework copies only.

To add a character fact: put it on the registry entry, reference it with a token, then run:

```bash
npm run check
npm run verify
```

**One next step:** run `node scripts/new-character.mjs` from a story folder to see a registry written for you.

**Also called:** single source of truth, one home for each fact, golden record.

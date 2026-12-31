---
name: story-bibler
description: "Use this plugin when the user wants to check, enforce, or fix story continuity in a repo against their story bible — resolving scene context, compiling panel or shot prompts, checking wardrobe continuity, protecting locked scenes and approved pictures, or running the Bible's continuity gates. Works as a plain agent skill outside Open Design too. Triggers: continuity check, story bible, story continuity, wardrobe drift, locked scene, approved picture lock, panel prompt, shot prompt, scene context, story-bibler."
license: Apache-2.0
metadata:
  author: Coach Hype
  version: "0.1.0"
---

# Story Bibler

**What this is:** a portable story-continuity skill with its own tools. Call them over MCP, or as commands with nothing to install. Every tool wraps an existing script from the Story Bibler repo. It never reimplements a rule and never guesses a fact the Bible does not hold.

**Why it exists:** story repos drift when agents copy continuity rules into prompts by hand. This plugin asks the Bible directly, edits the linked repo in place, then runs the Bible's own check on the result.

**How to use it:** use the `story-bibler` MCP tools if this session has them, and the commands below if it does not. Resolve the scene, run the check, edit only what the check names, then re-run the check until it passes.

**Next step:** call `resolve_scene_context` for the scene in scope. If a fact is missing, return "not in Bible yet" and name the missing file or field.

## When To Use

Use this plugin when:

- The user asks whether a scene, outfit, prop, prompt, or picture still matches the story bible.
- An edit to a linked story repo needs a continuity check before it counts as done.
- The user wants a panel prompt, shot prompt, character sheet, or scene context built from Bible data.
- The user asks to protect a locked scene, approved picture, prompt, or reference.
- An agent in another repo needs the Bible's story truth instead of copying rules into its own prompt.

Do not use it for:

- Writing raw prose without continuity checks.
- Editing the Story Bibler engine's own rule scripts from a story repo. Change rules in the Bible, then pull the pinned copy into the story.
- Changing a locked picture or prompt. A lock moves through `lock-look.mjs` with new dated words from the story owner (Bible rule SIG-LOCK and approved-locks).

## Inputs

Ask only for what is missing:

- **Bible root** — the Story Bibler repo (env `STORY_BIBLER_ROOT`, defaults to `~/story-bibler`).
- **Story root** — the linked story repo on disk.
- **Scene slug** — the scene to check or edit.
- **Story id** — only when a tool needs it to select a story or bundle.

## Tools

Seven tools, the same over MCP and as commands. Full parameters live in [`references/mcp-tools.md`](references/mcp-tools.md).

| Tool | Wraps | Use it to |
|---|---|---|
| `resolve_scene_context` | `scripts/resolve-scene-context.mjs` | Get one scene's cast, age, look, voice, state, chronology for dialogue, art, voice, or playback |
| `compile_panel_prompt` | `scripts/compile-panel.mjs` | Build the panel prompt, cast and picture list from Bible data |
| `compile_shot_prompt` | `scripts/compile-shot.mjs` | Build the shot/storyboard continuity block or JSON |
| `get_character_sheet` | `scripts/character-sheet.mjs` | Build one character's look sheet or a reference prompt |
| `check_wardrobe_continuity` | `scripts/gates/check-wardrobe-continuity.mjs` | Find same-day clothes changes without a named reason |
| `check_approved_locks` | `scripts/check-approved-locks.mjs` | Prove locked pictures, prompts, references, scenes and beats are unchanged |
| `verify_continuity` | `scripts/verify-continuity.mjs` | Run the Bible's full gate list for a story root |

### No MCP tools in this session? Use the commands

They need Node 20 or newer and the Bible folder, and nothing else. Replace `<skill folder>` with the folder that holds this file. Add `--help` to any tool to see its options.

```bash
node "<skill folder>/scripts/story-bibler.mjs" resolve_scene_context --story-id <id> --scene-slug <slug> --medium art --bundle-path <bundle.json>
node "<skill folder>/scripts/story-bibler.mjs" compile_panel_prompt --scene <slug> --manifest <story.json>
node "<skill folder>/scripts/story-bibler.mjs" compile_shot_prompt --scene <slug> --format json
node "<skill folder>/scripts/story-bibler.mjs" get_character_sheet --registry <character-registry.json> --character <id>
node "<skill folder>/scripts/story-bibler.mjs" check_wardrobe_continuity --wardrobe <wardrobe.json> --edition <reading-order.json>
node "<skill folder>/scripts/story-bibler.mjs" check_approved_locks --config <approved-locks.config.json> --root <story root>
node "<skill folder>/scripts/story-bibler.mjs" verify_continuity --root <story root>
```

| Exit code | Meaning | What to do |
|---|---|---|
| 0 | Passed | Carry on |
| 1 | A check failed | Fix what the line names, then run it again |
| 2 | Bad input | Read the message and correct the command |
| 3 | `not in Bible yet` | Name the missing fact or file. Never guess it |

## Workflow

1. **Resolve before judging.** Call `resolve_scene_context` for the scene in scope. State the facts the Bible returned and the gaps it reported.
2. **Never guess.** If a tool reports `not in Bible yet`, or the Bible has no field for the question, say **"not in Bible yet"** and name the missing fact. Do not fill it from memory, another repo, or the prompt.
3. **Run the check.** Use the narrowest gate that covers the change (`check_wardrobe_continuity`, `check_approved_locks`, or `verify_continuity`). Capture the real exit code and output.
4. **Edit in place.** Fix only what the failing line names in the linked repo. Never edit a locked recipe by hand.
5. **Re-run until it passes.** A check that ran before the edit does not count. Report the final check output, the files changed, and anything still open.
6. **Deliver the outputs.** Return the check result, the changed file paths, and the next one command or tool call.

## Output Contract

Produce, in the linked repo or response:

- **Check report** — exact check command, exit code, and PASS/FAIL lines.
- **Changes** — file paths edited, each mapped to the failing check line it fixes.
- **Missing facts** — the literal phrase `not in Bible yet` beside every gap, never a guess.
- **Next step** — one command or tool call to re-run or finish.

## Golden Rules

1. Wrap the Bible's scripts; never reimplement a rule in the plugin or in a page.
2. Derive facts from the Bible resolver or story files; never invent names, dates, clothes, props, or prompts.
3. A locked picture, prompt, reference, scene, or beat moves only with the owner's dated words, through `lock-look.mjs`.
4. Read-only checks are safe to run. Edits stay inside the linked story repo and follow that repo's own gates and hooks.
5. No network calls, no credential collection, no hidden install scripts. The tools only spawn the Bible scripts named in `references/mcp-tools.md`.

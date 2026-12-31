# The seven tools

**What this is:** the exact contract for the seven Story Bibler tools, over MCP or as commands.
**Why it exists:** every tool wraps one existing Story Bibler engine script. If the script or its data is missing, the tool says `not in Bible yet` and never guesses.
**How to use it:** set `STORY_BIBLER_ROOT` to the Story Bibler repo, call the tool, read the output.
**Next step:** connect the server with `node scripts/mcp-server.mjs`, or run `node scripts/story-bibler.mjs --help`.

The server package is `story-bibler-mcp@0.1.0`. It uses the official MCP TypeScript SDK (`@modelcontextprotocol/sdk`) over stdio.

## Common behavior

- **Bible root:** `STORY_BIBLER_ROOT`, else `~/story-bibler`, else `./story-bibler`.
- **No reimplementation:** each tool spawns `node <Bible root>/scripts/<script>` and returns its real stdout, stderr and exit code.
- **Missing script or data:** returns the literal text `not in Bible yet` with the missing script path or data field. It never invents a value or a fallback rule.
- **Read-only by default:** the server writes nothing. The agent edits the linked story repo with `fs:write` only after a check names the fix.

## As commands

`node scripts/story-bibler.mjs <tool> --option value` runs the same tool with no server and nothing installed. Both read one list, `scripts/tools.mjs`.

- Option names are the input names below with dashes: `scene_slug` becomes `--scene-slug`.
- `edition` repeats: `--edition a.json --edition b.json`. `json` takes no value: `--json`.
- Results go to standard output. Problems go to standard error.
- Exit codes: 0 passed, 1 a check failed, 2 bad input, 3 `not in Bible yet`. A Bible script's own code is passed through.

## Tool table

| # | Tool | Wraps | What it returns |
|---|---|---|---|
| 1 | `resolve_scene_context` | `scripts/resolve-scene-context.mjs` | One scene context (`scene-context.v1`) for `dialogue`, `art`, `voice`, or `playback` |
| 2 | `compile_panel_prompt` | `scripts/compile-panel.mjs` | Panel prompt JSON: positive/negative prompt, cast, reference attachments |
| 3 | `compile_shot_prompt` | `scripts/compile-shot.mjs` | Shot continuity block (text) or the same shots as JSON |
| 4 | `get_character_sheet` | `scripts/character-sheet.mjs` | One character's look-sheet HTML, or one reference prompt |
| 5 | `check_wardrobe_continuity` | `scripts/gates/check-wardrobe-continuity.mjs` | PASS/FAIL report for same-day clothes changes |
| 6 | `check_approved_locks` | `scripts/check-approved-locks.mjs` | PASS/FAIL report for locked pictures, prompts, references, scenes and beats |
| 7 | `verify_continuity` | `scripts/verify-continuity.mjs` | The Bible's full gate list report for a story root |

## 1. `resolve_scene_context`

Data comes from the COA-1100 scene-context resolver.

**Inputs**

| Name | Type | Required | Notes |
|---|---|---|---|
| `story_id` | string | yes | Story id the bundle was built for |
| `scene_slug` | string | yes | Scene slug present in the bundle's `scenes` |
| `medium` | enum | yes | `dialogue` · `art` · `voice` · `playback` |
| `bundle_path` | string | yes | Path to the scene-context bundle JSON |
| `edition_id` | string | no | Edition id passed to the resolver |

**Behavior**

- Missing resolver script, missing bundle, or a `scene_slug` absent from `data.scenes` -> `not in Bible yet: ...`.
- Otherwise runs the resolver unchanged and returns its JSON, including `unresolved` gaps such as `AGE_UNCERTAIN` or `LEDGER_MISSING`.

## 2. `compile_panel_prompt`

**Inputs**

| Name | Type | Required | Notes |
|---|---|---|---|
| `scene` | string | yes | Scene slug |
| `story` | string | no | Story id (`--story`) |
| `manifest` | string | no | Story manifest that holds the scene (`--manifest`). Without it the tool answers `not in Bible yet` |
| `registry` | string | no | Character registry path (`--registry`) |

**Behavior**

- Wraps `compile-panel.mjs --scene ...` with the optional flags.
- No manifest, or a scene that is not in it -> `not in Bible yet: ...`. The script alone would fill in defaults such as `day-1`.
- Returns the script's JSON output and exit code.
- Missing script or a script error -> `not in Bible yet` for missing data, or the script's named error unchanged.

## 3. `compile_shot_prompt`

**Inputs**

| Name | Type | Required | Notes |
|---|---|---|---|
| `scene` | string | yes | Scene slug |
| `shot` | string | no | Shot id (`--shot`) |
| `story` | string | no | Story id (`--story`) |
| `registry` | string | no | Character registry path (`--registry`) |
| `format` | enum | no | `block` (default, human prompt block) or `json` (`--json`) |

**Behavior**

- Wraps `compile-shot.mjs <scene>` with the optional flags.
- If the sheet has no such scene or shot, returns the script's named error.

## 4. `get_character_sheet`

**Inputs**

| Name | Type | Required | Notes |
|---|---|---|---|
| `registry` | string | yes | `character-registry.json` path |
| `character` | string | yes | Character id |
| `as_of` | string | no | `YYYY-MM-DD` |
| `prompt` | string | no | `<layer>:<view>` to return one reference prompt instead of HTML |

**Behavior**

- Wraps `character-sheet.mjs --registry ... --character ...` with optional flags.
- Missing character or missing `spine` -> the script's named error, not a made-up sheet.

## 5. `check_wardrobe_continuity`

**Inputs**

| Name | Type | Required | Notes |
|---|---|---|---|
| `wardrobe` | string | yes | Wardrobe JSON with `story_day_matrix` |
| `edition` | string[] | yes | One or more reading-order JSON paths; each becomes `--edition` |
| `weak_limit` | integer | no | Max weak free-text reasons (`--weak-limit`, default 0) |

**Behavior**

- Wraps `gates/check-wardrobe-continuity.mjs`.
- Exit 0 is pass, exit 1 names each clothes problem, exit 2 is bad input. The tool returns the real exit code and output; a failing check is a result, not a server crash.

## 6. `check_approved_locks`

**Inputs**

| Name | Type | Required | Notes |
|---|---|---|---|
| `config` | string | yes | Story `approved-locks.config.json` path |
| `root` | string | no | Story repo root (`--root`; defaults to the current folder) |

**Behavior**

- Wraps `check-approved-locks.mjs --config <config> [--root <root>]`.
- Guards locked pictures, prompts, references, the locked look texts, roster scenes, beats, reading order, totals, and edition names.
- A locked scene is protected: a changed picture, prompt, reference, or lock without new dated words fails with the line naming it.
- Missing script -> `not in Bible yet: scripts/check-approved-locks.mjs ...`.

## 7. `verify_continuity`

**Inputs**

| Name | Type | Required | Notes |
|---|---|---|---|
| `root` | string | yes | Story root to check |
| `only` | string | no | One gate id (`--only`) |
| `json` | boolean | no | Return the machine report (`--json`) |

**Behavior**

- Wraps `verify-continuity.mjs --root <root>` with optional flags.
- Returns the real gate lines and exit code: 0 clean, 1 a gate failed, 2 misuse.
- Missing script -> `not in Bible yet`.

## What is intentionally absent

- No tool invents a character, outfit, age, date, prop, or prompt.
- No tool edits files. Editing is the agent's job under `fs:write`, after a check names the fix.
- No lock-moving tool here. Moving a lock uses the Bible's `scripts/lock-look.mjs` with the owner's dated words.
- Voice-map and storyboard-prompt scripts are only exposed when they exist in the pinned Bible checkout; otherwise the related call returns `not in Bible yet`.

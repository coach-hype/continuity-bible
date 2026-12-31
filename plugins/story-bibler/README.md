<p align="center"><img src="./icon.svg" alt="Story Bibler" width="96" height="96"></p>

<h1 align="center">Story Bibler</h1>

**What this is:** the guide for the Story Bibler plugin folder: what it holds, and how to install and run it.
**Why it exists:** a person or agent who copies this folder alone must see how it works and what it wraps.
**How to use it:** read Install, then Tools. Change settings in `scripts/plugin.config.json`.
**Next step:** run `npm test` in this folder, then read `references/mcp-tools.md`.

<p align="center"><strong>Open Designer for looks, Bibler for stories.</strong><br>
An Open Design plugin and MCP server that checks and fixes story continuity against your story bible, inside any linked repo.</p>

---

## What it does

Agents in story repos drift when they copy continuity rules into their prompts by hand. Story Bibler gives every agent the story bible directly:

- **Seven MCP tools**, each a thin wrapper around an existing Story Bibler engine script.
- **No guessing.** When a fact is not in the Bible yet, the tool returns `not in Bible yet` and names the missing thing.
- **Edits land in place.** The agent edits the linked repo with `fs:write`, then re-runs the Bible's own check before the work counts as done.
- **Locks stay locked.** Approved pictures, prompts, references, scenes and beats are protected by the Bible's locks check.

## Install

Open Design plugins are folders. This folder, `plugins/story-bibler`, is the plugin.

```bash
# From a local clone
od plugin install --source ~/story-bibler/plugins/story-bibler

# From GitHub, once published
od plugin install github:coach-hype/story-bibler/plugins/story-bibler
```

Grant the capabilities it asks for, spelled out because Open Design matches each one exactly (community plugins install `restricted` with only `prompt:inject`):

```bash
od plugin trust story-bibler --capabilities 'mcp,mcp:story-bibler,fs:write,subprocess,network,pipeline:*'
od plugin doctor story-bibler
```

Install the MCP server locally:

```bash
cd ~/story-bibler/plugins/story-bibler
pnpm install
STORY_BIBLER_ROOT="$HOME/story-bibler" node scripts/mcp-server.mjs
```

Or skip the server. Every tool also runs as a command, with nothing to install:

```bash
node ~/story-bibler/plugins/story-bibler/scripts/story-bibler.mjs --help
```

Or, once published to npm:

```bash
npx -y story-bibler-mcp@0.1.0
```

As a plain agent skill outside Open Design:

```bash
npx skills add coach-hype/story-bibler/plugins/story-bibler
```

## Capabilities — why each one

| Capability | Why it is needed |
|---|---|
| `prompt:inject` | The default skill contract: lets Open Design load `SKILL.md`. |
| `mcp` | Runs the `story-bibler` MCP server (`story-bibler-mcp@0.1.0`) so the agent asks the Bible directly. |
| `fs:write` | Lets the agent edit the linked story repo in place after a check names the fix. The check then re-runs before the edit counts as done. |
| `subprocess` | Open Design's rules count any plugin tool server it did not build as a subprocess. Ours starts `node` on the named Bible scripts. |
| `network` | Open Design's rules count a server started with `npx` as network use, because `npx` downloads the package. The server itself makes no network calls. |

Two more grants come from the manifest, not from this list: `mcp:story-bibler` (the named server) and `pipeline:*` (the check and fix stages).

No `bash`, no credentials, no hidden install scripts.

## The tools

| Tool | Wraps Story Bibler engine script | What it does |
|---|---|---|
| `resolve_scene_context` | `scripts/resolve-scene-context.mjs` | Scene-context resolver for dialogue, art, voice, playback |
| `compile_panel_prompt` | `scripts/compile-panel.mjs` | Panel prompt JSON with cast and reference attachments |
| `compile_shot_prompt` | `scripts/compile-shot.mjs` | Shot/storyboard continuity block or JSON |
| `get_character_sheet` | `scripts/character-sheet.mjs` | Character look-sheet HTML or one reference prompt |
| `check_wardrobe_continuity` | `scripts/gates/check-wardrobe-continuity.mjs` | Same-day clothes change gate |
| `check_approved_locks` | `scripts/check-approved-locks.mjs` | Locked picture, prompt, reference, scene and beat gate |
| `verify_continuity` | `scripts/verify-continuity.mjs` | The Bible's full gate list for a story root |

Full parameters and return shapes: [`references/mcp-tools.md`](references/mcp-tools.md). Step-by-step use: [`references/RUNBOOK.md`](references/RUNBOOK.md).

Set `STORY_BIBLER_ROOT` to the Story Bibler repo (defaults to the repo this plugin sits in, then `~/story-bibler`; the old name `CONTINUITY_BIBLE_ROOT` still works).
A missing script or missing data returns the literal phrase `not in Bible yet` and never guesses.

## Example output

[`examples/example.html`](examples/example.html) is one real run of the locks check on the sample story in `examples/approved-locks`:

```text
check-approved-locks: PASS — 2 locked pictures unchanged, 4 scenes and 1 beats present, nothing cut, one order and no edition names in 3 files
```

## Preview

- [`preview/index.html`](preview/index.html) — real output page used for the preview
- [`preview/poster.png`](preview/poster.png) — poster
- [`preview/demo.mp4`](preview/demo.mp4) — short clip of the check running

## Evals

[`evals/evals.json`](evals/evals.json) holds three cases:

1. **drift-fixed** — wardrobe drift is caught and fixed, then the check passes.
2. **bible-has-no-answer** — a missing fact returns `not in Bible yet`, never a guess.
3. **locked-scene-protected** — a locked scene, picture, or prompt cannot change without the owner's dated words.

## Validate it

From an Open Design 0.27.4 checkout, run `od plugin validate ~/story-bibler/plugins/story-bibler`. In this folder, run `npm ci`, `npm test` and `npm run validate`.

## Publishing

Not published yet: not on npm, and not in the Open Design registry.

Registry listing will never imply Open Design endorsement. License: Apache-2.0. See [`CHANGELOG.md`](CHANGELOG.md) and [`SECURITY.md`](SECURITY.md).

## Credits

- Open Design plugin layout follows [`ross-sec/handoff-od`](https://github.com/ross-sec/handoff-od) `v0.1.9` (MIT).
- Security policy pattern follows [`Nutlope/hallmark`](https://github.com/Nutlope/hallmark) (MIT).
- Story truth and rule scripts live in the Story Bibler repo; this plugin wraps them and never copies them.

# RUNBOOK

**What this is:** numbered steps to install, connect, and run Story Bibler with no judgement calls.
**Why it exists:** the skill says what; this file says exactly how.
**How to use it:** set `$BIBLE` and `$STORY`, substitute paths, and run each line.
**Next step:** start at Step 1.

`$BIBLE` = Story Bibler repo (for example `~/story-bibler`).
`$STORY` = the linked story repo (for example `~/my-story`).

---

## Step 1 — install the MCP server locally

```bash
cd ~/story-bibler/plugins/story-bibler
pnpm install
```

Set the Bible root for every run:

```bash
export STORY_BIBLER_ROOT="$HOME/story-bibler"
```

With the public repo, install straight from npm once published:

```bash
npx -y story-bibler-mcp@0.1.0
```

The server speaks stdio MCP. It prints nothing until a client connects; use Ctrl-C to stop.

---

## Step 2 — connect the server to Open Design or an agent

In Open Design, install the plugin folder and grant the capabilities:

```bash
od plugin install --source ~/story-bibler/plugins/story-bibler
od plugin trust story-bibler --capabilities 'mcp,mcp:story-bibler,fs:write,subprocess,network,pipeline:*'
od plugin doctor story-bibler
```

For a plain coding agent, register the stdio command:

```text
command: node
args: ["<repo>/plugins/story-bibler/scripts/mcp-server.mjs"]
env: STORY_BIBLER_ROOT=<repo>
```

---

### No MCP? Use the commands

Every tool below also runs as a command, with nothing to install:

```bash
node ~/story-bibler/plugins/story-bibler/scripts/story-bibler.mjs --help
```

---

## Step 3 — resolve the scene first

Call `resolve_scene_context` with the story id, scene slug, medium, and a real bundle path:

```json
{
  "story_id": "my-story",
  "scene_slug": "the-call",
  "medium": "art",
  "bundle_path": "/path/to/scene-context-bundle.json"
}
```

- If the tool returns `not in Bible yet`, stop. Tell the user which file or field is missing. Do not guess.
- If `unresolved` lists a gap, report it before editing anything.

---

## Step 4 — run the check for the change in scope

| Change in scope | Tool | Required paths |
|---|---|---|
| Clothes changed on one story day | `check_wardrobe_continuity` | `wardrobe`, `edition` |
| Locked picture, prompt, reference, scene, beat | `check_approved_locks` | `config` (and `root`) |
| Everything the Bible gates | `verify_continuity` | `root` |

Example: run the check on the sample story in this repo:

```bash
node "$BIBLE/scripts/check-approved-locks.mjs" \
  --config approved-locks.config.json \
  --root "$BIBLE/examples/approved-locks"
```

Read the exact exit code and line. `PASS` with `2 locked pictures unchanged, 4 scenes and 1 beats present` is the real result captured in `examples/example.html`.

---

## Step 5 — build prompts from Bible data when asked

- `compile_panel_prompt` for a panel prompt JSON.
- `compile_shot_prompt` for a shot continuity block, or `format: "json"` for data.
- `get_character_sheet` for a look sheet HTML, or `prompt: "<layer>:<view>"` for one reference prompt.

Every returned prompt traces to Bible or story data. If a tool says `not in Bible yet`, report the gap instead of filling it.

---

## Step 6 — edit, then re-run

1. Open only the files the failing line names.
2. Make the smallest edit that fixes that line.
3. Do not edit locked recipes by hand. A lock moves only through `scripts/lock-look.mjs` with the owner's dated words.
4. Re-run the same tool. A check result from before the edit does not count.
5. Report the final check output, changed file paths, and one next step.

---

## Step 7 — validate the plugin itself after any change

From an Open Design 0.27.4 checkout (`7f5c0c0`):

```bash
od plugin validate ~/story-bibler/plugins/story-bibler
pnpm guard
pnpm --filter @open-design/plugin-runtime typecheck
cd ~/story-bibler/plugins/story-bibler && npm test
```

If `od plugin validate` prints `atom.planned`, the plugin still passes; errors must be zero. Save the output in the PR.

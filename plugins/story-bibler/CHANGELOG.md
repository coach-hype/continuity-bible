# Changelog

**What this is:** the changelog for the Story Bibler plugin: each release and what changed.
**Why it exists:** a reader can see when a fix or new tool arrived without reading the whole history.
**How to use it:** read the newest section first, under Unreleased.
**Next step:** add a line under Unreleased in the same change as your edit.

All notable changes to Story Bibler are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Moved

- The plugin now lives in the Story Bibler repo, next to the engine it calls, and finds that engine by itself.
- `STORY_BIBLER_ROOT` replaces `CONTINUITY_BIBLE_ROOT`. The old name still works.

### Added

- `story-bibler` command. It runs all seven tools with no MCP server and nothing to install, so the skill works in any agent that can run Node.

### Changed

- Renamed from Story Biblerr to Story Bibler. The plugin id is now `story-bibler`. The npm package and server names stay the same.

### Fixed

- `compile_panel_prompt` now answers `not in Bible yet` for a scene it cannot find. Before, it returned a near-empty prompt with a made-up story day and reported success.
- The MCP server now starts when run through `npx`. Before, it exited without a word, because `npx` starts it through a link.
- Declared `subprocess` and `network`, which Open Design's plugin spec requires for a server started with `npx`.
- The documented `od plugin trust` command now grants every capability a restricted install needs. The old one left out `mcp:story-bibler` and `pipeline:*`, so Open Design would have refused to run the plugin.

## [0.1.0] — 2026-12-22

### Added

- Portable `SKILL.md` skill for checking and fixing story continuity against the Story Bibler.
- `open-design.json` manifest: Open Design plugin spec `1.0.0`, kind `scenario`, taskKind `tune-collab`, mode `refine`, license Apache-2.0.
- `story-bibler-mcp@0.1.0` stdio MCP server built on the official MCP TypeScript SDK, exposing seven tools:
  `resolve_scene_context`, `compile_panel_prompt`, `compile_shot_prompt`, `get_character_sheet`,
  `check_wardrobe_continuity`, `check_approved_locks`, `verify_continuity`.
- Each tool wraps an existing Story Bibler script. Missing scripts or data return `not in Bible yet` and never guess.
- `references/mcp-tools.md` tool contract, `references/mcp-contract.md` Open Design surface, `references/RUNBOOK.md`.
- `evals/evals.json` with three cases: drift fixed, Bible has no answer, locked scene protected.
- Real example output `examples/example.html`: the locks check on the sample story.
- Preview set for Open Design: `preview/index.html`, `preview/poster.png`, `preview/demo.mp4`.
- `SECURITY.md` modeled on Nutlope/hallmark, `LICENSE` Apache-2.0, icon, changelog, tests.

### Known limits

- Voice-map and storyboard-prompt scripts are exposed only when present in the pinned Story Bibler checkout; otherwise the related call returns `not in Bible yet`.
- Not yet published to GitHub, npm, or the Open Design community registry. Those steps wait for the owner's approval.

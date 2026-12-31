# Open Design surface that actually exists

**What this is:** the MCP contract for the Open Design plugin surface this plugin relies on, checked against Open Design 0.27.4 (`7f5c0c0`, `apps/daemon/src/cli.ts`, `apps/daemon/src/plugins/`, the Open Design plugin schema file).
**Why it exists:** plugin authors waste runs hunting for tools and fields that are not there.
**How to use it:** read this before editing `open-design.json`, the MCP contract, or the README.
**Next step:** run `od plugin validate ~/story-bibler/plugins/story-bibler` from an Open Design 0.27.4 checkout.

## Plugin manifest

- Schema: `https://open-design.ai/schemas/plugin.v1.json`
- Required top-level fields: `specVersion`, `name`, `version`.
- `od.kind` is a closed list: `skill`, `scenario`, `atom`, `bundle`. This plugin uses `scenario` (same as `handoff-od`; avoids the `bundle` ranking penalty).
- `od.taskKind` is one of `new-generation`, `code-migration`, `figma-migration`, `tune-collab`. This plugin uses `tune-collab`.
- `od.context.mcp[]` is supported: fields `name`, `command`, `args`, `env`, `url`. This plugin declares `story-bibler`.
- `od.context.atoms[]` and `od.pipeline.stages[].atoms[]` resolve against the first-party atom catalog; unknown ids are errors in `od plugin validate`, planned ids are warnings.
- `od.pipeline.stages[].repeat: true` requires `until`. Allowed `until` signals: `critique.score`, `iterations`, `user.confirmed`, `preview.ok`, `build.passing`, `tests.passing`.
- `od.capabilities` is checked against the v1 vocabulary: `prompt:inject`, `fs:read`, `fs:write`, `mcp`, `subprocess`, `bash`, `network`, `connector`, `connector:<id>`. This plugin asks only for `prompt:inject`, `mcp`, `fs:write`, `subprocess`, `network`.
- Never self-set `od.featured`. It is the curator flag.

## Preview and examples

- `od.preview` accepts `type`, `entry`, `poster`, `video`, `gif`, `motion`.
- `preview/index.html`, `preview/poster.png`, and `preview/demo.mp4` are shipped.
- `od.useCase.exampleOutputs` points at `./examples/example.html`, a real run of the locks check on the sample story.
- `examples/example.html` is real command output on made-up sample data, not a mockup.

## Capabilities and trust

- Untrusted community plugins install as `restricted` and get only `prompt:inject`.
- `mcp` lets the plugin declare and run its MCP server.
- `fs:write` lets the agent edit files in the linked project folder after a check names the fix.
- `subprocess` and `network` are implied by starting a server with `npx` (plugin spec, section 5.3), so they are declared.
- A restricted install must also be granted `mcp:story-bibler` and `pipeline:*`. Open Design compares each name exactly, so `mcp` alone does not cover the named server.
- The user grants these explicitly:
  `od plugin trust story-bibler --capabilities 'mcp,mcp:story-bibler,fs:write,subprocess,network,pipeline:*'`

## CLI validation

```bash
od plugin validate ~/story-bibler/plugins/story-bibler [--json] [--no-daemon]
pnpm guard
pnpm --filter @open-design/plugin-runtime typecheck
```

`od plugin validate` exits 0 when `doctor.ok` is true, 4 when errors exist, 2 on usage errors. Validation also reports known atom ids, `until` expressions, and manifest shape.

## MCP server contract

- Transport: stdio, official `@modelcontextprotocol/sdk` v1.
- Package: `story-bibler-mcp@0.1.0`, binary `story-bibler-mcp`.
- Tools: the ones in [`mcp-tools.md`](mcp-tools.md), each a thin wrapper around one Story Bibler engine script.
- Environment: `STORY_BIBLER_ROOT` selects the Bible repo; default `~/story-bibler`.
- No network, no credentials, no hidden install script, no writes. The server only spawns `node` on the named Bible scripts with the paths and flags the caller passed.

## What this plugin does not rely on

- No `render_preview`, no plugin toolbar button, no custom React component, no OAuth surface.
- No `od.featured`, no registry endorsement implied, no signing claims.

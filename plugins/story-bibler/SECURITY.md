# Security policy

**What this is:** the security policy for the plugin and MCP server.
**Why it exists:** people need one safe way to report a flaw and know what counts.
**How to use it:** read Reporting a vulnerability before you open an issue.
**Next step:** use the Security tab to report a flaw in private.

## Supported versions

Story Bibler has no release branches. Fixes land on `main` and only `main` is supported. Run the installer or `npx -y story-bibler-mcp@0.1.0` again to update.

## Reporting a vulnerability

Report it privately through the repository's **Security** tab with **Report a vulnerability** (GitHub security advisory). Please do not put any details in a public issue, pull request, or comment.

Include what is affected, the steps or a proof of concept, the impact, and the commit you tested. A maintainer will reply on the advisory and work on the fix with you there. When the advisory is published, it credits you unless you ask to stay anonymous.

If the button is missing, open an "Idea or question" issue titled "Security report" with no details at all, and a maintainer will set up a private advisory with you.

## What counts

Story Bibler is an Open Design plugin and an MCP server that runs inside coding agents, which follow its instructions and run its scripts on the user's machine. These are in scope:

- A server or script that runs a command, writes or deletes a file outside what it says it does. The server is read-only by design: it only spawns the Story Bibler engine scripts named in `references/mcp-tools.md`.
- A script that leaks a secret, such as an API key or token, into logs, generated files, or requests to another host. The server makes no network calls and reads no credentials.
- Prompt injection in story data, Bible data, or a tool result that steers an agent toward harm, such as running unrelated commands, sending data off the machine, or skipping a continuity check.
- A capability declaration that asks for more than the plugin needs. The plugin asks only for `prompt:inject`, `mcp`, `fs:write`, `subprocess` and `network`.
- The preview page or any HTML example loading a remote resource that can reach the user's shell or files.

These are out of scope:

- Story repos and agents that use the plugin. Review them like any other code your agent edits.
- Bugs in the Story Bibler engine's own rule scripts. Report those to the Story Bibler repo.
- Bugs in Open Design, Node, the MCP SDK, or the agent itself. Report those upstream.
- Linter or check false alarms in a story repo; open an ordinary issue for those.

# Local MCP host setup
The SDK prototype requires no model subscription for its tests. To use with an entitled MCP host, install and build first, review the chosen manifest, then supply absolute paths. Examples follow the current official docs; configuring a host is an explicit user action and was **not** performed in verification.

Claude Code (local project-scoped config):
```sh
claude mcp add --transport stdio --scope local simcontext -- node "/absolute/path/simcontext/dist/cli/index.js" --manifest "/absolute/path/reviewed-project.json"
claude mcp list
```
Official reference: https://code.claude.com/docs/en/mcp . If testing inside a session, use /mcp to inspect status. Remove the local entry via the documented CLI when done.

Codex:
```sh
codex mcp add simcontext -- node "/absolute/path/simcontext/dist/cli/index.js" --manifest "/absolute/path/reviewed-project.json"
codex mcp list
```
Official reference: https://developers.openai.com/codex/mcp . Prefer an isolated development environment; remove or disable the test entry when finished.

Example test prompt for an authorized session: “Use the simcontext tools to identify the snapshot, analyze its resource graph and explain the declared config problems. Distinguish static evidence from live status. Do not modify the project.” Expected Harbor graph: all four resources in dependency-first order. Current checks use the official MCP SDK client over stdio, not these host UIs. Test actual host compatibility/platform once those clients and permissions are available.

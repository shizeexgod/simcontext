# Local MCP host setup
SimContext requires no model subscription for its tests. To use an entitled MCP host, first build with `npm ci --ignore-scripts && npm run build` (or install a verified local package archive). Review the chosen JSON manifest before connecting a host: its contents will become accessible to that host and its model provider.

## Preview a local configuration

From the source checkout, run:

```sh
node examples/node-multiplayer/export-manifest.mjs "reviewed context.json"
node dist/cli/index.js --check-manifest "reviewed context.json"
node dist/cli/index.js --host-config "reviewed context.json"
```

Use a fresh filename for the example exporter. If you have installed the CLI from an approved archive, run `simcontext --host-config "reviewed context.json"` instead (or use the installed CLI path directly).

The last command prints a JSON object with an `mcpServers.simcontext` entry containing an absolute Node binary path and an argument array with the absolute SimContext entry point, `--manifest`, and the absolute selected manifest path. It schema-validates the selected file first; use `--check-manifest` separately to check graph and config issues. It does **not** install the server, configure any host, write a config file, or start another process. No shell command is assembled, and Windows path separators, spaces, and Unicode are handled by JSON encoding.

For a compatible host accepting local `mcpServers` JSON (e.g. Claude Code), inspect the output and merge only the entry into your local settings via that host's documented interface. Do not overwrite existing settings. Do not commit or share these machine-specific paths. For Codex's `config.toml`, the same command and argument list belong under `[mcp_servers.simcontext]`; follow its documented format. If an installation or reviewed manifest moves, regenerate the preview. If the data changes, review it and restart the MCP session; the preview does not freeze the file or grant an entitlement.

The end-to-end test launches exactly these emitted command/argument values with the official MCP client, in an unrelated working directory, and checks the actual exported Node example's project ID, five-resource graph, downstream impact, adaptive context and static provenance. The same test runs against the installed archive. This verifies the protocol and setup preview, not the interactive Claude Code or Codex applications.

## Optional reviewed handoff

After capturing a reviewed artifact via [handoff freshness](handoff.md), preview the same local MCP launch:

```sh
node dist/cli/index.js --host-config reviewed-context.json --handoff reviewed-handoff.json
```

If the artifact records a source marker, append `--revision <full-current-commit-sha>` supplied by the reviewer. The preview validates the selected artifact against the manifest, but does not read Git, verify source, modify host settings, freeze files or disclose note text. This is an explicit additional file selection; old setups work unchanged. In the host, opt in via `get_agent_briefing` with a `handoff` request object. Re-review and restart if either input changes.

## Manual host setup

Examples below follow official host documentation; configuration remains an explicit user action and has not been performed in verification.

Claude Code (one reviewed session, no persistent server registration):

After reviewing the generated Unity `MCP-preview.json` command and absolute
paths, open an authorized local Claude Code session, optionally using:

```sh
claude --strict-mcp-config --mcp-config "/absolute/path/new-kit/MCP-preview.json"
```

See the [official Claude Code CLI reference](https://code.claude.com/docs/en/cli-reference).
This option selects the explicitly supplied MCP configuration rather than
the normal configured servers; provider-managed policy and built-in services
still apply. It does not change the user's normal settings or bypass any approval.
Use `/mcp` to check the connection, then request a known reviewed result (e.g.
`Movement.ReadWalkSpeed` on the authored example, line 7 before the example
edit). After refreshing the kit, start a new session against the new preview;
do not rely on an old in-memory connection. The workflow is documented, not
a verified authenticated Claude Code model run. Codex uses its own TOML
configuration, not this JSON command.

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

Example test prompt for an authorized session: “Use the simcontext tools to identify the snapshot, analyze its resource graph and explain the declared config problems. Distinguish static evidence from live status. Do not modify the project.” Expected Harbor graph: all four resources in dependency-first order. If using the Node example exported above instead, expect core → auth → rooms → state → client; changing rooms affects state directly and client transitively. Current checks use the official MCP SDK client over stdio, not these host UIs. Test actual host compatibility/platform once those clients and permissions are available.

## Check local installation readiness first

```sh
simcontext --doctor
simcontext --doctor --require unity-context
```

The standalone JSON report checks the supported Node major version and the
three optional pinned parser packages with tiny in-memory synthetic syntax
examples. The C# check uses the same verified WASM grammar as normal indexing.
No project files are opened, no package is installed, no network request is
made, and no paths or environment variables are printed. Missing optional
packages do not block portable metadata browsing or MCP lookup.

Feature gates: `portable`, `ts-js`, `csharp`, `unity-text`, `unity-context`.
The last requires the C# parser for preparation from reviewed metadata;
collecting a new text candidate also needs `unity-text`. A gate returns
exit 2 when unavailable. The default report exits 0 on a supported Node
runtime even with missing optional parsers. It distinguishes a missing
package, unavailable metadata, version mismatch and failed self-test.
Install only an optional peer listed in the report if the associated
feature is needed, in the same installation as SimContext. This is local
installation readiness, not real Claude/Codex host connectivity, Unity
Editor compatibility, or evidence that a particular project can be indexed.

## Optional Unity startup freshness gate

For explicitly reviewed local Unity assets, [guarded Unity startup](unity-asset-revision.md#guarded-mcp-startup-reject-stale-agent-inputs) validates the selected asset/.meta bytes and optional static C# index each time the operator starts the MCP. The already-running server remains an immutable static snapshot; new tool requests cannot access the filesystem.

For reviewed Godot or other project snapshots, the [engine-neutral guarded
startup workflow](guarded-manifest.md) can recheck selected byte fingerprints
and optional declaration index bindings before launching ordinary static MCP.

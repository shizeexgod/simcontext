# Portable reviewed workspace bundles

After reviewing your workspace plan, module snapshots and (optionally) selected source inventories and declaration indexes, export them once. The result is one local JSON file usable by the existing read-only MCP workspace and browser inspector. No source tree, machine input paths, scripts, credentials, new agent permissions or automatic discovery are added.

**Keep the bundle local/private by default.** It copies your selected manifest metadata, including existing configuration and documentation text, verbatim in the validated JSON model. Review these strings, relative filenames, declaration names, hashes and graph relationships before sharing. The bundle does not redact sensitive strings (including any absolute paths or source snippets you placed in your original manifest). It does not read or copy source files; declarations are static metadata only.

## Try the shipped 46-resource example

From the repository or installed package directory:

```sh
simcontext --export-workspace-bundle examples/workspace-map/workspace.json harbor.bundle.json core examples/workspace-map/core.json services examples/workspace-map/services.json client examples/workspace-map/client.json
simcontext --check-workspace-bundle harbor.bundle.json
simcontext --workspace-bundle-host-config harbor.bundle.json
simcontext --inspect-workspace-bundle harbor.bundle.json harbor.html
```

Open the generated local `harbor.html` in a browser, or copy the host-config preview to your MCP-compatible client after reviewing its local command and file path. The preview is **not** itself the portable bundle. It does not change your host settings. The launch command uses your installed Node and CLI; generate a fresh preview on each machine. For a direct stdio session, use `simcontext --workspace-bundle harbor.bundle.json`.

To include reviewed declarations, append one `--module-source <module-id> <inventory.json> <index.json>` per explicitly indexed module to the export command. See [workspace map](workspace-map.md) and [source navigation](source-navigation.md) for creating and reviewing these inputs. Browsing and MCP search of the resulting bundle do not need the optional TypeScript parser or the original project files. The installed package tests exercise the real official MCP stdio client, not a model-backed host.

## What is validated

- Strict version-1 package shape; deterministic SHA-256 consistency ID (object key ordering and module selection ordering are normalized for the ID, array ordering within individual artifacts remains significant).
- Exactly the same reviewed module project, snapshot, example status, graph, and optional complete inventory/index pins as the existing explicit workspace mode. A malformed, mismatched, oversized or inconsistent bundle is refused.
- Maximum 2 MiB encoded bundle, each contained artifact still bounded to 256 KiB, existing module/resource/link/index limits unchanged. Oversized exports fail; no data is silently discarded.
- Consistency hashes are **not signatures** or evidence of trust, source origin, Git revision, real-time freshness or completeness. Review a bundle before loading it. Re-export after source/graph updates. A running MCP session loads only once.
- A binding-valid plan with graph errors may be bundled for diagnosis; check reports exit 2 and impact is withheld as usual. Input failure exits 1. An export or HTML destination must be a new file; existing files are not overwritten.

The SDK exposes `serializeWorkspaceBundle(plan, selections, navigation?)`, `parseWorkspaceBundle(bytes)` and `loadWorkspaceBundle(path)`. Parsing returns the existing plan/selections, optional navigation, validated in-memory workspace view, bundle ID and `verifiedLive:false`. This is not a new manifest or MCP contract and has no agent-controlled filesystem operations.

Keep successive reviewed bundles under separate filenames and use [workspace revision comparison](workspace-diff.md) to identify changed resources, edges and reviewed source evidence. Optionally pass `--baseline <before.json>` to the workspace bundle MCP startup or host-config preview to enable a bounded read-only revision briefing. The [local revision inspector](workspace-inspector.md#compare-a-reviewed-workspace-revision) accepts the same baseline explicitly.

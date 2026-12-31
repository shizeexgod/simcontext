# Reviewed modular workspace map

A project can be too large for one bounded manifest v1. SimContext's local workspace map composes independent reviewed module snapshots without flattening them into a bigger MCP manifest, discovering repositories or changing the existing 32-resource manifest contract. It is a local CLI/SDK workflow and a separate explicit read-only workspace MCP session, not an expanded manifest-v1 capability.

## Example: 46 resources across three modules

The authored [Harbor workspace fixture](../examples/workspace-map/) has 16 core, 16 services and 14 client resources. These are illustrative metadata, not a live multiplayer project. Core and services share the same project ID (separate module exports); the client has its own project ID. Each has a local resource named `core`, identified separately as `core/core`, `services/core` and `client/core`.

From the repository root after building:

```sh
node dist/cli/index.js --check-workspace examples/workspace-map/workspace.json core examples/workspace-map/core.json services examples/workspace-map/services.json client examples/workspace-map/client.json
node dist/cli/index.js --workspace-impact examples/workspace-map/workspace.json core/storage core examples/workspace-map/core.json services examples/workspace-map/services.json client examples/workspace-map/client.json
```

The first prints a valid graph with 46 distinct qualified resource IDs. The second shows that `core/storage` directly affects `services/inventory` and transitively affects `client/inventory`, `services/billing`, `services/checkpoint`, `services/economy`, `services/reports` and `services/vehicles`. Conversely `client/jobs` has no dependents in the selected map; it is not the same resource as `services/jobs`.

For installed packages substitute the local `simcontext` executable, using explicitly selected artifact paths. Both commands read only the plan and explicitly supplied module/manifest pairs, and emit JSON to stdout; no paths contained in any artifact are followed.

## Author your own plan

1. Produce one reviewed manifest v1 export for each module, using its actual supported adapter or a deliberately curated manifest. Each remains independently bounded and valid against manifest schema. Do not assume module exports describe the entire repository.
2. Use `--check-manifest <module.json>` to obtain its exact `snapshotId`; record the actual `project.id` from the manifest. Select a stable workspace ID and distinct module IDs. Module project IDs may be the same (separate exports of one project) or different (explicit composable services). In either case each **must exactly match** its own reviewed plan entry. The workspace's `example` value must equal every selected manifest's example status: do not mix illustrative and real project exports in a map.
3. Create a version 1 JSON plan with `workspaceVersion:1`, `workspace:{id,example}`, `modules:[{id,projectId,snapshotId},...]` and `links:[{consumer:{moduleId,resourceId},prerequisite:{moduleId,resourceId}},...]`. All identifiers are normal resource ID strings (1–48 lower-case alphanumeric, hyphen or underscore, starting alphanumeric). An empty links array is permitted. Plan contains no paths; pass each module ID and manifest filename explicitly on the CLI, in any order.
4. Cross-module links point **consumer → prerequisite**. Only review and include actual known relationships. Local dependency IDs are always resolved within their own module; another module's matching local ID never repairs a missing local reference. Cross links are additive; no reinterpretation of local dependency IDs or overriding existing relationships.
5. On a new module revision, inspect the new manifest and update the exact reviewed pin after review. A mismatched snapshot is refused, even if only metadata ordering changes. There is no automatic refresh.

SDK calls: `parseWorkspacePlanJson(bytes)`, `checkWorkspacePlan(plan, [{moduleId,snapshot},...])`, `analyzeWorkspaceImpact(plan, selections, "module/resource")` using already selected parsed snapshots. These compose in memory and never read files.

## Results and bounds

- 2–8 distinct, nonempty modules, up to 32 resources per manifest v1, at most **128 total resources** and 128 explicitly reviewed cross-module links. Each JSON file is bounded to 256 KiB; CLI validates that the supplied module IDs exactly match the plan before loading their explicit paths. No ZIP, glob, directory scan, path fields or automatic source discovery.
- Qualified IDs are `module/resource` (up to 97 characters including separator). They are local workspace identifiers, **not manifest v1 resource IDs** and not valid as existing MCP tool resource inputs. The map does not merge manifest docs, config/policy, or source artifacts; it only composes selected dependency graphs.
- Check reports sorted module project/snapshot provenance, workspace plan ID, total resource count and declared cross links, graph load order and blocked nodes (all included), number of declared graph edges from existing consumers, missing/duplicate dependency counts, cycle-component count, and missing consumer count. Duplicate counts count unique repeated edges using existing graph rules. Cross link with absent consumer has a dedicated missing-consumer record (including whether its prerequisite is present), not a silently discarded valid edge; a present consumer's absent prerequisite appears as a missing dependency. Diagnostics are exact counts, with first 32 sorted records/component samples per category and an explicit truncation flag. Cycle components include all their member IDs. No project descriptions, code, JSON paths or secrets are included. Report is explicitly bounded to 128 KiB formatted JSON.
- Impact reports all direct/transitive affected resources and direct/all prerequisites for the chosen qualified ID in a **valid selected graph**. If that graph has any missing/duplicate/cyclic links, or absent consumer, impact is deliberately null and graph diagnostics are still shown; do not certify incomplete impact. This is declarative dependency navigation, not semantic code references, runtime state or full workspace discovery.
- Deterministic ordering is independent of plan module/selection and link order; the plan identity hashes its canonical sorted metadata and exact declared snapshot pins, retaining duplicate edges for diagnosis. Snapshot identity and plan identity are consistency evidence, not signatures, repository ownership or Git verification. `verifiedLive:false` is explicit. Reports cover only selected exports plus explicitly approved cross-links.
- CLI exits 0 on valid selected graph, 2 on invalid graph with diagnostics (impact null), 1 on invalid/unreadable inputs, mismatched pin, unsupported size or unknown queried qualified ID. No code/source changes, manifest writes or live calls.

## Separate workspace MCP session

Start the reviewed workspace using exactly the same explicit plan and module/manifest pairs:

```sh
node dist/cli/index.js --workspace examples/workspace-map/workspace.json core examples/workspace-map/core.json services examples/workspace-map/services.json client examples/workspace-map/client.json
```

Replace `--workspace` with `--workspace-host-config` for the exact validated host launch command/argument preview, registered under `simcontext-workspace`. No host configuration is written. This is a distinct server/contract version `1.0.0`; the original demo and `--manifest` sessions, their 10 default tools and optional source declaration search remain unchanged. A workspace session advertises **only** these three read-only tools:

| Tool | Required arguments | Result |
|---|---|---|
| `get_workspace_summary` | none | Exact selected coverage and graph health totals (including missing/duplicate/cycle/missing consumer counts, loadable/blocked resources), budgeted module snapshot pins. |
| `search_workspace_resources` | `query` | Qualified/local resource ID matches, optional `moduleIds` (1–8 distinct known module IDs), ID/kind/blocked metadata only. |
| `analyze_workspace_impact` | `resourceId` (exact qualified module/resource) | Exact direct/transitive prerequisite/dependent counts and budgeted relation rows, or `impact:null` with graph health when the selected graph is invalid. |

All three accept `maxRows` (1–32, default 12), `maxBytes` (128–8192, default 4096), and `maxTokens` (32–2048, default 700). Search query is trimmed, 1–97 characters, restricted to ASCII letters/numbers/underscore/hyphen/slash, and case-insensitive; rank exact qualified/local ID, prefix, then substring, with qualified IDs as deterministic tie-breaker. Impact prioritizes direct prerequisite and direct dependent rows, then transitive prerequisite and dependent rows. Rows are sorted within each relation. Over-limit whole rows are skipped; no row is truncated. `matchedRows`, `returnedRows` and `truncated` describe the selected projection. `projectedBytes` and `exactTokens` measure the same compact JSON rows array, not the whole response or host/model tokens. If an invalid graph yields `impact:null`, no impact projection was computed; graph health totals remain available. For detailed diagnostics use the local check command.

Example requests:

```json
{"query":"inventory","moduleIds":["services"],"maxRows":4,"maxBytes":2048,"maxTokens":250}
```

```json
{"resourceId":"core/storage","maxRows":8,"maxBytes":2048,"maxTokens":300}
```

Every successful result includes workspace ID/example status, exact canonical workspace plan identity, selected module/resource counts, graph validity and `verifiedLive:false`. Summary rows give module project IDs and snapshot pins. The server loads and validates the explicitly chosen plan and manifests once before serving, and keeps only the composed static graph and module provenance. It does not re-read files, discover projects, expose source text/descriptions/paths, use any parser or run live operations. Changed artifacts require a reviewed restart. Malformed, missing, mismatched or over-limit plan/manifest selections fail before server or preview; structurally valid but invalid dependency graphs may be inspected and cannot produce impact results. The official stdio client and installed package (without optional TypeScript parser) have been tested.

SDK users can call `createWorkspaceView(plan, selections)` and its `summary`, `search`, and `impact` methods with these exact request/response schemas; `createWorkspaceServer(view)` creates the separate MCP server. `WORKSPACE_TOOL_NAMES`, `WORKSPACE_CONTRACT_VERSION`, `WorkspaceInputs` and `WorkspaceOutputs` are distinct from the manifest-v1 contract.

The initial map and separate MCP session support useful larger-than-v1 reviewed graph navigation. Studio visual graphs, source-index sharing across modules and richer workspace-level CI are separate future work; the default MCP manifest/tool bounds have not changed.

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

Replace `--workspace` with `--workspace-host-config` for the exact validated host launch command/argument preview, registered under `simcontext-workspace`. No host configuration is written. This is a distinct server/contract version `1.0.0`; the original demo and `--manifest` sessions, their 10 default tools and optional source declaration search remain unchanged. A workspace session advertises these three read-only tools by default:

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

## Optional reviewed declaration federation

If selected modules also have complete reviewed [source inventory and TS/JS declaration index](source-navigation.md) artifacts, pass them explicitly after the module/manifest pairs. Repeat `--module-source <moduleId> <inventory.json> <index.json>` for each selected module that should permit declaration search (1–8 distinct known module IDs). Every pair must bind to that module's exact pinned manifest snapshot, project and resource IDs. Do not assume all modules have indexed source; only the selected subset is searchable.

The authored workspace fixture includes separate local source selections under `examples/workspace-map/navigation/services` and `examples/workspace-map/navigation/client`. After building and explicitly installing the optional TypeScript parser for **capture only**, choose fresh local JSON output filenames and the canonical path of each reviewed source root:

```sh
node dist/cli/index.js --capture-source examples/workspace-map/services.json "$(cd examples/workspace-map/navigation/services && pwd -P)" examples/workspace-map/navigation/services/source-files.json > services-inventory.json
node dist/cli/index.js --index-source examples/workspace-map/services.json "$(cd examples/workspace-map/navigation/services && pwd -P)" services-inventory.json > services-index.json
node dist/cli/index.js --capture-source examples/workspace-map/client.json "$(cd examples/workspace-map/navigation/client && pwd -P)" examples/workspace-map/navigation/client/source-files.json > client-inventory.json
node dist/cli/index.js --index-source examples/workspace-map/client.json "$(cd examples/workspace-map/navigation/client && pwd -P)" client-inventory.json > client-index.json
node dist/cli/index.js --workspace examples/workspace-map/workspace.json core examples/workspace-map/core.json services examples/workspace-map/services.json client examples/workspace-map/client.json --module-source services services-inventory.json services-index.json --module-source client client-inventory.json client-index.json
```

On Windows supply the equivalent native canonical root (instead of POSIX shell substitution). Replace `--workspace` with `--workspace-host-config` to preview the exact validated launch including artifact selections. The server reads the precomputed inventory/index pairs locally once at startup, not their source files or parser. Wrong module, duplicate selection, mismatched project or snapshot, incomplete/invalid artifact refuses startup/preview. There is no auto-detection or live refresh.

The fourth tool `search_workspace_declarations` is advertised only when at least one valid module pair is explicitly enabled. The three default workspace tools (and manifest-v1 capabilities) otherwise remain unchanged. Request example:

```json
{"query":"DockInventory.reserveItem","moduleIds":["client","services"],"maxRows":8,"maxBytes":4096,"maxTokens":700}
```

Optionally restrict to 1–8 distinct known module IDs and/or 1–8 distinct known **qualified** resource IDs (`resourceIds:["services/inventory"]`); both filters intersect. Unknown IDs refuse; a known unindexed module or resource is valid but has no searchable declarations. Result coverage includes the total selected workspace modules/resources, indexed modules/resources/files/declarations, a bounded binding record per indexed module (project, exact snapshot, inventory and index identities, parser version and counts), searched module IDs/indexed resource count, and explicitly requested unindexed qualified resource IDs. Thus zero matches in covered scope differs from zero covered resources. Each returned row contains module ID, qualified resource ID, local file/resource IDs, reviewed relative path within that module, symbol kind/name/class container/export modifier and inclusive 1-based line spans. The example returns client/inventory lines 6–8 and services/inventory lines 4–8, even though symbol and local identifiers are identical. Use your own reviewed module root/path mapping to locate a source file; no absolute source root or contents is provided by the tool.

The same syntax ranking as local source search (Unicode NFC + lowercase, exact name/class-qualified name, prefix, substring) is used across **all** eligible declarations before applying the existing workspace row, byte and token budgets. Ties use module ID, local file ID and source line spans. There is no hidden per-module top-20 projection. Maximum complete reviewed set: 8 indexes × 256 declarations (2,048) and at most 512 selected files; exact matching count before global projection, no extrapolation to unindexed modules/files. Projection metrics cover the returned rows array, not fixed binding metadata, whole response, model input or cost. No path input, raw source bodies, imports or semantic references; `verifiedLive:false` remains explicit. A valid static pair may be old on disk; explicitly recapture and restart after reviewed changes.

The SDK accepts a third `createWorkspaceView(plan, selections, [{moduleId,inventory,index},...])` argument and a `declarations(request)` method. `view.capabilities` identifies the actual workspace tool list. The installed package official stdio tests verify federated search with no TypeScript parser installed. Studio visuals, semantic navigation and richer workspace-level CI remain future work; the manifest-v1 MCP limits have not changed.

For an interactive local visual overview of the same reviewed graph, see [Workspace Inspector](workspace-inspector.md). It is a self-contained local HTML report, not a hosted Studio application.

# Local Workspace Inspector

The Workspace Inspector is an initial local visual surface for reviewing selected module snapshots. It is an ordinary self-contained HTML file, not a hosted product or a downloadable SimContext Studio desktop application. It uses the same explicit reviewed workspace plan and exact pinned module manifests as [the workspace CLI/SDK](workspace-map.md).

## Generate and open

After building the SDK, from the repository root:

```sh
node dist/cli/index.js --inspect-workspace examples/workspace-map/workspace.json workspace-inspector.html core examples/workspace-map/core.json services examples/workspace-map/services.json client examples/workspace-map/client.json
```

Open the new `workspace-inspector.html` file in your browser. Use a new writable `.html` filename; the command creates it exclusively and refuses to overwrite an existing file (including an existing symlink). Missing/rejected inputs cause no output creation. The installed package supports the same command via its local `simcontext` executable. Explicit plan and module artifact filenames are startup inputs; the browser cannot choose or read additional filesystem paths.

The authored Harbor fixture contains **3 reviewed modules and 46 qualified resources**. In the resource search, enter `core/storage`: the neighborhood map and detail lists show its direct prerequisite `core/state`, direct dependent `services/inventory` and six transitive dependents, including `client/inventory`. Module and resource IDs remain separate even when local identifiers overlap.

SDK: `generateWorkspaceInspectorHtml(plan, [{moduleId,snapshot},...])` returns the complete HTML string in memory. It does not write a file, open a browser, change the selected snapshots or start a service.

## What the visual report shows

- Compact workspace summary: selected module/resource counts, declared cross-module links, graph health and blocked count. Module cards filter the resource list and show project and abbreviated snapshot pins (full pin available in the tooltip/accessibility label; full plan identity in footer).
- Search qualified IDs or resource kinds, optionally within one selected module. Select by click or keyboard. Clearing resets the filter; an empty search shows no resource selected. Selecting a neighbor outside the active filter keeps the filter and clearly labels the inspected resource as outside that filter.
- Direct dependency neighborhood diagram with arrows in the declared **consumer → prerequisite** direction. In the diagram only the first eight sorted direct neighbors on each side are drawn to keep it readable; full direct lists appear below and omitted diagram counts are disclosed. Keyboard-accessible nodes and detail buttons navigate to the selected resource. On narrow screens scroll the diagram horizontally; the other panels fit a single column.
- Direct prerequisites/dependents and disjoint transitive prerequisite/dependent lists, only within a valid selected graph. Invalid reviewed graph still shows declared direct links and exact diagnostic totals/samples but explicitly withholds transitive impact. Loadability is a property of the selected declared graph, not proof that a running project builds or starts.
- Light/dark theme switch with system preference initially, visible keyboard focus, text status and responsive panels. No external fonts, libraries or remote assets.

The report is static. It does not refresh or certify on-disk source, live server, semantic calls, actual runtime dependencies, repository completeness or Git authenticity. The graph is limited to explicitly reviewed modules (workspace bounds: 2–8 nonempty manifests, 128 resources, 128 reviewed cross-module links). Resource descriptions, config, docs, source bodies, absolute source paths and handoff notes are not embedded. Optional reviewed declaration artifacts (below) may include relative source locations and symbol names. Qualified resource IDs and module/project/snapshot pins are still project metadata; review the report before sharing.

## Optional reviewed declarations

Add the same repeated module artifact flags used by [workspace declaration federation](workspace-map.md#optional-reviewed-declaration-federation), after the explicit plan/module manifest pairs:

```sh
node dist/cli/index.js --inspect-workspace examples/workspace-map/workspace.json workspace-with-declarations.html core examples/workspace-map/core.json services examples/workspace-map/services.json client examples/workspace-map/client.json --module-source services services-inventory.json services-index.json --module-source client client-inventory.json client-index.json
```

The inventory/index filenames are those already captured via the workspace federation instructions; the inspector does not capture source files or load a parser. Each complete reviewed pair must match the corresponding explicit module's exact pinned project, snapshot and resource IDs. Duplicate or unknown module selections, incomplete or mismatched artifacts fail without creating the report. The SDK accepts an optional third argument `generateWorkspaceInspectorHtml(plan, selections, [{moduleId,inventory,index},...])`. Omitting artifacts leaves the graph-only inspector unchanged.

When a reviewed selection is present, **View declarations** jumps to the optional declaration section. Filter the static index for the selected graph resource or search all indexed resources by name/class-qualified name (Unicode NFC + lowercase, exact/prefix/substring ranking followed by module, file ID and line positions). The authored fixtures show the same `DockInventory.reserveItem` in `client/inventory` at `src/inventory.ts:6–8` and `services/inventory` at `src/inventory.ts:4–8`. A result shows module/resource identity, declaration kind and reviewed relative path with inclusive line range. Selecting it inspects that graph resource; it does not open or read a source file. Results show exact match counts and 24 whole rows per page; all eligible selected declarations are searchable with Previous/Next, rather than truncating a module. The coverage statement reports exact indexed module/resource/file/declaration counts relative to the selected graph; an unindexed resource and an indexed search returning zero results have different messages. Per-module project/snapshot/inventory/index provenance is inspectable. Static indices are not current on-disk verification: explicitly recapture after review when sources change.

The optional embedded model contains only the reviewed symbol metadata, relative file paths and binding/count records. Maximum input scope remains eight indexes and their existing file/declaration limits; the existing **512 KiB HTML cap still applies**. If the complete reviewed selection exceeds it, explicitly narrow the selected indexes and generate a new output; the inspector does not silently omit artifacts. Relative file paths and symbol names can be sensitive project metadata, so review before sharing.

## Local safety and checks

The generated HTML is limited to 512 KiB. The fixed embedded script reads an escaped JSON data element, renders with DOM text/element APIs and computes navigation over the bounded selected graph. No dynamic evaluation, remote scripts or browser-origin network calls. A restrictive document CSP allows only the hashes of the fixed script and stylesheet and blocks connections, external resources and form submission. A generated HTML document is still a local artifact, not a signed or tamper-proof file; do not run an untrusted modified copy.

Portable Node/installed-package tests check exact graph evidence, deterministic generation, fixed script/style hashes, script compilation, exclusion of arbitrary manifest text/invalid identities, invalid graph diagnostics and CLI no-overwrite behavior. The optional browser smoke in the source checkout also tests real DOM interaction, keyboard selection, themes, mobile overflow, correct cross-module impact, invalid graph warnings, no page errors and no network requests:

```sh
npm run build
python scripts/smoke-workspace-inspector.py
# Also generate the explicitly reviewed declaration artifacts using the optional local parser:
python scripts/smoke-workspace-inspector.py --declarations
```

Requires Python Playwright and an already installed local Chromium executable; set `SIMCONTEXT_CHROMIUM_EXECUTABLE` if needed. It does not install browsers or publish anything. Optionally pass `--screenshots <new-directory>` to save local desktop dark/light and mobile screenshots. The source checkout's browser test is separate from the portable default Node suite. The workspace inspector was actually exercised in local headless Chromium at desktop 1440×1000 and mobile 390×844; this is not a formal external accessibility or cross-browser certification.

The existing single-manifest `--inspect` output and separate MCP tools remain unchanged. Live editor embedding and a polished desktop Studio application are separate future milestones.

## Compare a reviewed workspace revision

For portable workspace bundles, supply an explicit previous baseline to the current report:

```sh
simcontext --inspect-workspace-bundle after.bundle.json revision.html --baseline before.bundle.json
```

Both selected artifacts are validated using the existing same-workspace comparison contract, including module project identity and exact pins. The new offline **Review changes** panel shows exact known root and resource totals, current/baseline graph validity, reviewed selected-file evidence, aggregate impact by valid graph side, and the exact before/after bundle and plan pins. Use the category selector to view changed roots, added/removed resources, modified metadata field names, changed composed graph edges and instance counts, current/baseline dependents, or source evidence. Each category displays its exact total and bounded whole-row sample (up to 24 per comparison subgroup), explicitly marking sampled results. A row can navigate only to a resource present in the current selected graph; removed resources are shown as unavailable, not as clickable live paths.

If a graph side is invalid its aggregate impact is withheld, while the valid side and declared change counts remain visible. Missing selected-source coverage is not evidence that source is unchanged or changed; matching selected files are not whole-project verification. The revision panel embeds only the existing safe comparison data; no baseline paths, source bodies, documentation excerpts or config values. Existing current declaration-index behavior is unchanged. Report generation obeys the existing 512 KiB local HTML cap, fails before writing on invalid input or excessive output, and never overwrites an existing file. The ordinary workspace inspector is unchanged without a baseline. The SDK can likewise generate from two explicit byte artifacts with `generateWorkspaceRevisionInspectorHtml(beforeBytes, afterBytes)`.

Optional actual browser smoke: after building locally and installing Python Playwright + a trusted local Chromium runtime, run `python scripts/smoke-workspace-revision.py` (set `SIMCONTEXT_CHROMIUM_EXECUTABLE` if needed). It stages only authored fixtures, edits a real method body, exercises keyboard graph selection, source coverage/sample counts, removed resources, invalid side withholding and desktop/mobile offline layout.


## Review a multi-resource task

```sh
simcontext --inspect-workspace-bundle harbor.bundle.json task.html --task-roots core/events services/inventory
simcontext --inspect-workspace-bundle harbor.bundle.json task-with-revision.html --baseline before.bundle.json --task-roots core/events services/inventory
```

This opt-in local panel displays the same bounded report as the task-scope
CLI/SDK/MCP tool, built from the selected bundle at generation time, not by
recomputing the graph in the browser. Full root list, exact totals, reviewed
index coverage counts, related-role filter, and sampled related rows are
visible. Click a root or related row to inspect it on the existing graph.
The invalid-graph case withholds the related scope. Counts describe the
full selected snapshot, while displayed rows are limited by the report's
row/byte/token caps. No new machine paths or source bodies, no network,
and no change to the default or revision-only inspector.

For an optional real local Chromium check from a source checkout with
Python Playwright, a trusted Chromium build and the optional TypeScript
parser installed, run `npm run build` followed by
`python3 scripts/smoke-workspace-task-inspector.py`. The test uses only the
authored Harbor fixture and verifies role filtering, keyboard navigation,
index coverage, revision combination, invalid scope, 1440px desktop and
390px mobile, and local-file-only requests. Use
`SIMCONTEXT_CHROMIUM_EXECUTABLE` to select an installed browser and
`--screenshots <new-directory>` to retain the resulting images.


## Inspect selected-file freshness before handing off a task

Generate a new, self-contained local Studio report from the exact reviewed
bundle and one explicit module/root/inventory triplet per selected module:

```sh
simcontext --inspect-workspace-freshness harbor.bundle.json freshness.html core /canonical/core core.inventory.json services /canonical/services services.inventory.json client /canonical/client client.inventory.json
```

The SDK equivalent is
`await generateWorkspaceFreshnessInspectorHtml(bundleBytes, selections)`.
It returns the HTML and exact preflight report. The visual **Context
readiness** panel shows selected-file checks, graph coverage, changed or
missing files, each module's blockers and inventory pins, direct/transitive
dependents from the prior reviewed graph, and unmapped resources. The queue
filters link to the existing resource inspector; an invalid graph withholds
downstream impact. No source bodies or local root paths are copied.

Unlike a guarded MCP launch, a well-formed blocked preflight still writes a
new HTML diagnostic and exits 2. A matching complete selection exits 0;
bad input or existing destination exits 1 and does not overwrite. An
explicit `--allow-partial-coverage` immediately after the output path permits
an incomplete selection only if the selected bytes still match; coverage
and unmapped rows remain visible. The HTML is a static local report,
not a live watcher, atomic verification or game runtime monitor. Regenerate
after any edit; review its metadata and relative paths before sharing.

## Review memory pins and prerequisites in Studio

```sh
simcontext --inspect-workspace-memory workspace.bundle.json memory.json memory.html logic /canonical/logic logic.inventory.json world /canonical/world world.inventory.json
```

The new offline **Reviewed memory** panel accompanies Context readiness. One
complete explicit selected-byte check powers both panels. Filter by fresh,
stale or missing status, or by a qualified root/prerequisite resource; note
cards show their IDs, kinds, current covered resources and changes, with
buttons linking to the reviewed dependency map. References absent from the
current graph are shown as unavailable. By default the HTML contains no note
titles or summaries, including fresh notes. Note IDs, selected metadata,
scopes and relative paths may still be sensitive.

To explicitly embed fresh note prose in a private local HTML report, add
`--include-fresh-prose` immediately after the output filename. This never
embeds stale/missing prose. Freshness is checked only at generation time;
review the entire file before sharing. The output cannot refresh a note,
start an engine, contact a model, or read source files after export.

A matching complete selected-byte guard with stale or missing notes writes
the review report and exits 2. All fresh exits 0. An invalid/stale input
guard or existing filename exits 1 without writing. The SDK equivalent is
`await generateWorkspaceMemoryInspectorHtml(bundleBytes, selections,
handoff, {includeFreshProse: false})`. Default, task, revision and freshness
reports are unchanged without explicit memory inspection.

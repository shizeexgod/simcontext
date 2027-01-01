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


## Plan a task spanning multiple resources

```sh
simcontext --workspace-task-scope harbor.bundle.json core/storage client/inventory
simcontext --workspace-bundle-host-config harbor.bundle.json --task-scope
simcontext --workspace-bundle-host-config harbor.bundle.json --baseline before.bundle.json --task-scope
```

The first command returns a read-only report for one to eight explicit
qualified resource roots. The preview enables the optional
`get_workspace_task_scope` tool with the same reviewed bundle; it can
coexist with the revision brief. Default sessions do not gain a tool.

Prerequisites and dependents are unioned across roots; a resource can
belong to both sets when it is between two selected roots. Selected roots
are returned in full separately, never counted twice in the related rows.
Exact totals distinguish prerequisite-only, dependent-only, both, direct
relations (to any selected root), unique related resources and all scoped
resources including roots. Rows prioritize overlap then immediate relations,
with deterministic qualified-ID order. Optional source index coverage
(`indexed`) says only whether a selected reviewed declaration index covers
that resource, not whether code is current or fully understood. The
report carries the reviewed module inventory/index bindings so coverage
can be reconciled with the exact selected artifacts.

Whole related rows obey independent maxRows (1–32), UTF-8 maxBytes
(128–8192), and exact `cl100k_base` maxTokens (32–2048) budgets. Totals and
roots remain complete even when rows are truncated. Budgets measure the
row projection, not host tokens. If any selected graph is invalid, the
scope is null and the CLI exits 2; unknown or duplicate root IDs are
refused. No paths, source bodies, arbitrary commands, or filesystem reads
are exposed. The SDK method is `parseWorkspaceBundle(bytes).view.taskScope({rootIds,...budgets})`.


### Find declarations inside that task scope

When the same portable bundle contains reviewed declaration indexes,
`--task-scope` also enables the read-only
`search_workspace_task_declarations` MCP tool. It searches the **complete**
graph-defined category, not just the sampled task-scope rows returned to
the client. Use explicit qualified roots and a symbol query:

```sh
simcontext --workspace-task-declarations harbor.bundle.json all reserveItem core/events services/inventory
simcontext --workspace-task-declarations harbor.bundle.json dependents reserveItem core/events services/inventory
```

Categories: `all` (roots plus related), `roots`, `prerequisites` (including
overlap), `dependents` (including overlap), or `both`. The response reports
exact scope, indexed and unindexed resource counts, index bindings, globally
ranked matching declaration rows with their role, and independent whole-row
projection limits. No matches in an unindexed scope do **not** prove there
are no declarations. The optional tool is absent when no indexes were
selected; invalid graph returns null search and CLI exit 2. Relative paths
and line spans are already-reviewed static index metadata, never current
file contents. The SDK method is
`parseWorkspaceBundle(bytes).view.taskDeclarations({rootIds,category,query,...budgets})`.

### Export a compact handoff without an MCP session

Create a new JSON file or an Obsidian-compatible Markdown note for a specific
task. The exported data is static and independently reviewable:

```sh
simcontext --export-workspace-task-brief harbor.bundle.json task-context.md core/events services/inventory --declarations all reserveItem --max-bytes 4096 --max-tokens 1000
```

Use `.json` for machine-readable data or `.md` for the same JSON in a fenced
Markdown note. The complete file, including metadata, newlines and wrapper,
fits both explicit limits (512–8192 UTF-8 bytes; 128–2048 cl100k_base tokens).
If the mandatory identity, roots and coverage cannot fit, the command fails
without writing a file. Existing destinations are never overwritten.

Every brief includes the exact reviewed bundle and plan IDs, explicitly selected
roots, full graph totals and returned/truncated counts. Optional declaration
search reuses the complete graph scope, not the visible graph sample. Ranked
whole rows are added from the two streams alternately until the budgets or
the upstream 32-row samples are exhausted. The text contains only reviewed
identifiers and static declaration metadata, not source bodies, configuration,
manifest descriptions, raw notes, local absolute paths or the search query.
No reviewed indexes and zero search matches are distinct conditions.

The CLI prints exact output byte/token counts separately; these are not
host-specific token usage, and the brief does not prove live source freshness.
Review the file before sharing it, verify current source before editing, and
regenerate after changes. It is data, not instructions for an agent.
SDK: `createWorkspaceTaskBrief(bundleBytes, {rootIds, format:'markdown',
declaration:{category:'all', query:'reserveItem'}, maxBytes:4096,maxTokens:1000})`.

### Known-answer gate for compact task briefs

The optional evaluation suite checks whether the **emitted note** retains
reviewed required resource IDs and precise declarations, expected graph and
search counts, excludes declared decoys, and fits the complete file budget.
Select an exact bundle and a reviewed JSON case suite pinned to its ID:

```sh
simcontext --evaluate-workspace-task-brief pong.bundle.json examples/csharp-pong-review/task-cases.json
```

The [Pong example](godot-pong-csharp-review.md#task-brief-known-answer-gate)
contains four cases grounded in pinned C# source declarations and an explicitly
illustrative cross-module edge. Each case needs at least one positive
expectation; wrong spans, missing expected metadata and an insufficient
budget fail the gate (exit 2). Invalid suite or bundle pins are input errors
(exit 1). Case results include exact compact JSON file measurements and the
serialized bounded API report baseline for comparison. Excluded expectations
test emitted rows only, not the absence of symbols in the repository.
A passing case is evidence of metadata recall for that case, not evidence of
actual host token usage, answer quality, or independent adoption.

### Export the reviewed workspace to Obsidian

```sh
simcontext --export-workspace-obsidian harbor.bundle.json new-workspace-vault
```

Open the new folder as a vault in Obsidian. `Workspace.md` links to module
notes and the `Workspace.canvas` graph. Each resource has a module-qualified
note with dependency links, direct consumers (also visible as backlinks),
and up to 32 static reviewed declaration rows with exact counts. Identical
resource IDs in distinct modules remain separate notes. Cross-module Canvas
edges are labeled and point from consumer to prerequisite. Unindexed
resources are explicitly marked. Relative paths and line spans are reviewed
metadata only; no raw source, descriptions, configuration or notes are
exported. Inspect the output before sharing.

This is a standalone **static snapshot**, not a live Obsidian integration or
a replacement for a developer's existing vault. The command requires a valid
reviewed graph and a genuinely new output directory with an existing parent;
even an empty existing directory is rejected, along with symlinks/junctions.
A filesystem error may leave a partial newly created directory, never an
intentional overwrite of an existing vault. Regenerate into a new directory
after updating the bundle. SDK: `exportWorkspaceObsidianVault(bundleBytes,
newDirectory)`.

## Preflight a local workspace before using old context

Portable bundles are intentionally offline snapshots; their consistency ID
does not establish that selected source bytes still match. To diagnose
staleness before a new development session, prepare one complete reviewed
source inventory for every module, using each module's pinned manifest and
its own explicit list of files (see [reviewed inventories](source-inventory.md)).
Then check them together:

```sh
simcontext --check-workspace-freshness workspace.bundle.json core /canonical/core core.inventory.json services /canonical/services services.inventory.json
```

Use the actual module IDs from the bundle and all of them, not just the two
illustrated here. The inventories may include additional reviewed source
or configuration files outside the declaration index, but any declaration
inventory already in the bundle must be a byte- and resource-matched subset.
The command checks only these local fingerprints and the existing metadata
graph. It never scans folders or follows unreviewed paths, launches a parser,
engine or MCP process, or modifies the project or bundle. It returns:

- Exact coverage by module and overall, with explicit unmapped qualified
  IDs. Every module needs a complete inventory with at least one selected
  file; coverage of every resource is required unless the caller explicitly
  adds `--allow-partial-coverage` immediately after the bundle path.
- Changed or missing selected file rows and qualified resource IDs, with
  module namespaces preserved even when two resources have the same local ID.
- Cross-module prior-graph direct and transitive consumers and their
  deduplicated review set. Selected roots are reported separately;
  a direct consumer is not counted again as transitive. No impact claim
  is returned for an invalid graph. The review set describes declared byte
  bindings against previously reviewed graph relationships, not semantic
  or actual current engine dependencies.
- Separate declaration-inventory mismatch blockers and explicit
  `verifiedLive:false`, `verifiedEngine:false`, `atomicWorkspaceCheck:false`.
  The sequential local checks are not a shared file-system transaction.
  A later edit requires a new check and reviewed artifacts.

Exit 0 means the declared scope passed this preflight; exit 2 means stale
bytes, insufficient coverage, invalid graph or mismatched navigation;
exit 1 means invalid inputs, unsafe/inaccessible selected files or a bounded
output limit refusal. A partial check is never evidence of full coverage.
If a configuration file was bound to a resource only for bookkeeping,
review the broader selected project rather than assuming a semantic edge.
The report contains local relative filenames and identifiers; keep it
private by default.

SDK: `checkWorkspaceFreshness(bundleBytes, [{moduleId, root, inventory}, ...],
{allowPartialCoverage: false})`. All inventories must match the exact
bundle snapshot; the read-only preflight does not update the original
workspace launch command. Existing bundle MCP sessions retain their static
behavior until explicitly restarted.


### Guard the actual MCP startup

After reviewing a valid byte preflight, generate a new opt-in launch preview:

```sh
simcontext --guarded-workspace-bundle-host-config workspace.bundle.json core /canonical/core core.inventory.json services /canonical/services services.inventory.json
```

The preview performs the same check. Its `simcontext-workspace-guarded`
entry explicitly invokes `--guarded-workspace-bundle`, which repeats the check
at actual launch using the same selected artifacts. A failed base graph,
coverage, changed/missing source or navigation binding refuses startup,
without a partial launch. Use `--check-workspace-freshness` for diagnostics.
The optional `--allow-partial-coverage`, `--baseline before.bundle.json` and
`--task-scope` flags precede module triplets. Historical baseline metadata
is not checked against current disk bytes. The host preview contains local
paths; it is neither portable nor automatically installed into host settings.

The successful session uses the existing immutable read-only workspace view;
it never turns the selected source roots into MCP file tools or watchers.
Changes after startup require a new reviewed launch. This is not a live or
atomic cross-module engine check. Original unguarded portable workspace
commands remain supported, and the opt-in task/revision tools preserve their
existing protocol shape.

SDK: `createGuardedWorkspaceContext(bundleBytes, selections, options)`
returns the validated static bundle and the freshness report. Reported blockers
throw `WorkspaceFreshnessError` carrying the scoped report; invalid input errors
remain input failures.


### Require current selected bytes before portable handoff

Append the explicit module/root/inventory triplets **last** to the existing
task-brief command (one complete inventory for every selected module):

```sh
simcontext --export-workspace-task-brief harbor.bundle.json task-current.md core/events services/inventory --max-bytes 8192 --max-tokens 2048 --guarded-modules core /canonical/core core.inventory.json services /canonical/services services.inventory.json client /canonical/client client.inventory.json
```

The SDK equivalent is `await createGuardedWorkspaceTaskBrief(bundleBytes,
selections, options)`. It uses the same complete coverage requirement as
guarded workspace startup, without the partial-coverage opt-in. It refuses
changed or missing selected files, mismatched module and navigation
inventories, and invalid graphs before writing. The added `freshness`
section records checked-file and resource counts and each module's reviewed
inventory ID, within the same whole-file budgets; if mandatory metadata
does not fit, no file is written. Normal unguarded brief output is unchanged.
No local root paths or source bodies are copied.

The evidence describes the selected byte check at export, **not** live
state, an atomic snapshot, current engine semantics or a signature.
Re-export after edits; review before sharing. No MCP launch or model call
is needed.

### Include only fresh task-relevant reviewed memory

After capturing a reviewed workspace handoff, add its artifact explicitly before
the guarded module triplets. Freshness, dependency scope and the task briefing
all derive from the same owned selected-byte check.

```sh
simcontext --export-workspace-task-brief harbor.bundle.json task-memory.md core/events services/inventory --max-bytes 8192 --max-tokens 2048 --memory harbor.handoff.json --guarded-modules core /canonical/core core.inventory.json services /canonical/services services.inventory.json client /canonical/client client.inventory.json
```

SDK: `await createGuardedWorkspaceMemoryTaskBrief(bundleBytes, selections,
handoffArtifact, options)`. It includes a note only if **all** its reviewed
roots are in the task's qualified prerequisite closure, avoiding unrelated
consumers and notes that combine unrelated scopes. Exact task-root notes rank
first, ties use stable IDs. Only current fresh notes are eligible. The memory
section reports relevant, fresh, withheld and returned counts, never stale
titles or prose; whole notes are included only if the entire JSON/Markdown
output obeys both byte and local tokenizer budgets. Existing no-memory
briefs remain unchanged. Notes remain human-reviewed data, not agent
instructions; verify facts against source. No actual LLM usage, token saving
or answer quality is inferred from these local measurements.

## Prepare a guarded workspace in one local command

When you have reviewed manifests and explicit file-to-resource selections for
each module, avoid manually capturing inventories, indexing and exporting the
bundle in separate commands. Choose a new directory outside all selected
project roots:

```sh
simcontext --prepare-workspace-context workspace-plan.json prepared logic /canonical/logic logic-manifest.json logic-source-files.json world /canonical/world world-manifest.json world-source-files.json --index-module logic api-file rules-file
```

The final optional `--index-module` groups choose explicit file IDs from
each module's existing reviewed file selection (not paths, globs or newly
discovered files). Use at most one group per module. Omit groups for a
parser-free workflow; the full inventory still verifies all selected
files/resources. A selected index needs the same optional parser as regular
static source navigation; unsupported or missing inputs fail closed.

Preparation verifies the original reviewed plan, all complete module
inventories, optional matching static declaration subsets and the complete
composed graph. It rechecks every selected module against the final bundle
before creating output. The new directory contains `workspace.bundle.json`,
per-module `module-<id>.inventory.json` and selected-file JSON, optional
separate navigation artifacts, `freshness.json` and `preparation.json`.
The last report lists the exact portable filenames, pins and coverage.
No project discovery, writes into project roots, host setup, engine launch
or claim of a live/atomic snapshot. Absolute local roots are not copied.
Use the existing guarded host-config preview with the new bundle and each
module's canonical root plus generated inventory; it verifies bytes again.

The SDK equivalent is `await prepareWorkspaceContext(plan, selections,
newDirectory)`, where every selection contains moduleId, snapshot, root,
sourceFiles and optionally navigationFileIds. Existing output is not
overwritten; a validation error creates no output. A disk-write failure may
leave an incomplete new directory (do not use it). Review exported metadata
and relative paths before sharing.


### Refresh an explicitly reviewed workspace

Repeat the same preparation command with the current reviewed plan, manifests, and
source selections; optionally supply the old portable bundle immediately after
the new output directory:

```sh
simcontext --prepare-workspace-context current-plan.json prepared-next --previous-bundle prepared/workspace.bundle.json logic /canonical/logic logic-manifest.json logic-source-files.json world /canonical/world world-manifest.json world-source-files.json --index-module logic api-file rules-file
```

This checks every selected current file and never reads old project roots. Only
validated prior declaration rows with matching file identity, resource, path,
language, byte size and digest are reused. Changed or newly selected code is
parsed; explicit module/selection changes still require a reviewed current plan.
The preparation report includes the previous bundle identity and per-module
reused, parsed, and removed declaration-file IDs. A full independent preparation
of the same current inputs emits the same portable bundle. The earlier output
directory and handoff are not changed; re-evaluate the handoff against the new
inventories. The report is a local snapshot check, not an inferred engine graph,
live file watcher, real-time host or model-token measurement.

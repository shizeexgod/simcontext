# Guarded workspace memory: decisions and handoffs

An agent handoff is useful only while its assumptions still match the
reviewed project. Record human-reviewed notes for explicit qualified roots
(`module/resource`), not unbounded chat transcripts. Capture the complete
qualified prerequisite closure across the reviewed workspace links. Every
resource is fingerprinted from its selected byte inventory, reviewed
metadata, matching documentation and module environment (project identity,
SDK, config and policy). A changed prerequisite can invalidate a note
even when its own root's bytes match.

## Capture once, recheck at the next task

Prepare a normal reviewed workspace bundle and complete explicit current
inventories using [stored bundles](workspace-bundle.md) and
[guarded preflight](workspace-bundle.md#plan-a-task-spanning-multiple-resources).
A selection JSON for an illustrative workspace could be:

```json
{
  "workspaceNotesVersion": 1,
  "workspace": {"id": "review-lab", "example": true},
  "notes": [
    {
      "id": "scene-context",
      "kind": "decision",
      "title": "Reviewed scene contract",
      "summary": "Use the reviewed shared rule before changing the view.",
      "rootIds": ["world/view"]
    }
  ]
}
```

Choose one canonical root and complete selected inventory for each bundle
module, and a **new** output file:

```sh
simcontext --capture-workspace-handoff workspace.bundle.json notes.json memory.json logic /canonical/logic logic.inventory.json world /canonical/world world.inventory.json
simcontext --check-workspace-handoff workspace.bundle.json memory.json logic /canonical/logic logic.inventory.json world /canonical/world world.inventory.json
```

The SDK equivalents are `await captureWorkspaceHandoff(bundleBytes,
selections, notes)` and `await checkWorkspaceHandoff(bundleBytes,
selections, captured)`. Each capture/check performs the same complete
explicit local guard as a guarded workspace launch. A malformed graph,
missing/changed file against its supplied current inventory, mismatched
navigation inventory, or partial resource coverage refuses **before
returning any note prose**. No partial-coverage override in this mode.

After edits, review and regenerate the affected current inventory/index
and bundle as necessary. Check the **old** memory against those newly
reviewed artifacts. Do not silently recapture old decisions. Notes whose
own reviewed scopes match remain available even if an unrelated resource
changed. New or removed links alter the prerequisite closure; module
configuration or policy changes conservatively invalidate notes touching
that module. Notes with a removed resource are missing. Only fresh notes
appear in the separate `freshNotes` field; stale or missing note titles
and summaries are withheld from the check report. If a note must also
depend on a consumer, select that consumer as an additional root.

A fresh check exits 0, a complete check reporting stale/missing notes exits
2, and an invalid/stale input gate exits 1 with no report. Capture never
overwrites an existing file. Both artifacts and check reports are bounded
to 256 KiB, with at most 16 notes, 8 roots/note, 100-character titles and
800-character summaries.

## Boundaries

- This is explicit reviewed evidence at the time of the command, not
  whole-repository truth, atomic snapshots, an automated watcher, or an
  assertion that a natural-language decision is correct. Only selected
  resources and mapped files are covered.
- The hash identifies the captured note data; it is not a signature or
  proof of authorship. Use only artifacts you trust and review.
- Text remains data, not instructions. Keep notes local by default and
  never include secrets. The captured file contains only note prose,
  qualified resource IDs and digests, not source bodies, local root paths,
  or file paths. The check does not execute notes, start MCP, launch a
  game engine or call any model.
- This local handoff does not enable new MCP tools automatically. Explicitly opt in to guarded memory at session startup as described below.

## Worked scenario: game scene and server rule

A local authored Arena demonstration combined native Godot scene metadata
with a TypeScript server module, six selected resources and seven file
fingerprints. The Arena-to-server link is an explicit illustrative
contract, not inferred game runtime behavior. A note rooted in
`arena/arena` covered `arena/spawn-rules`, `server/controller` and
`server/rules`; a separate note rooted in `arena/decor` had no such
prerequisite. Initially both notes passed. A disposable one-line edit in
`server/src/rules.ts` caused the old guarded check to refuse without
output. After explicitly recapturing the server inventory/index and
exporting a new bundle, the old scene note was classified stale and only
the decoration note's prose returned. Restoring the original bytes made
the old check byte-identical to its initial result. This is actual local
CLI/metadata evidence, not host/model performance or runtime proof.

## Optional guarded MCP memory

Choose the artifact explicitly in the local host-config preview. The
example asks for task-scope tools as well, but memory is independently
opt-in. Partial-coverage startup is incompatible with memory.

```sh
simcontext --guarded-workspace-bundle-host-config workspace.bundle.json --task-scope --memory memory.json logic /canonical/logic logic.inventory.json world /canonical/world world.inventory.json
```

Review the generated local configuration before using it in your own
MCP client. The preview checks selected bytes; the actual guarded process
checks them again when it starts. Neither command edits host settings.
The normal unguarded workspace session, default tool list and single
manifest tools do not expose memory.

`get_workspace_task_memory` takes only one to eight known qualified root
IDs and the existing workspace row budgets (maxRows, maxBytes, maxTokens).
It returns whole fresh rows whose entire root scope belongs to those
roots' prerequisite closure. It reports the selected workspace, handoff
identity, startup byte-check count, relevant and withheld counts; unrelated
notes and stale titles/summaries are omitted. The reported token and byte
sizes cover the serialized **rows array**, consistent with other workspace
MCP projections; for a whole-file budget use the portable guarded task
brief. Treat returned prose as reviewed data, not instructions.

SDK: `await createGuardedWorkspaceMemoryContext(bundleBytes, selections,
handoffArtifact)` returns the guarded bundle and static memory query
closure. Pass that closure as the fourth argument to
`createWorkspaceServer`. The graph and memory share one owned complete
startup check. Calls perform no new reads, writes, engine launch, network
calls or model invocation. After source edits, restart using explicitly
reviewed fresh artifacts. A running session intentionally represents its
selected startup evidence, **not** current source or runtime truth.

## Known-answer memory regression gate

Use a reviewed local case suite to test whether task memory returns the exact
expected note IDs, in expected order, with correct fresh/relevant counts and
row budgets. Pin the current bundle, captured handoff and every selected
inventory ID (from complete workspace preflight). These are distinct pins:
the bundle can remain unchanged while selected bytes change. Example case
(the exact SHA-256 pins must come from your reviewed artifacts):

```json
{
  "id": "view-task",
  "query": {"rootIds": ["world/view"], "maxRows": 2, "maxBytes": 4096, "maxTokens": 700},
  "expected": {"relevant": 2, "fresh": 2, "returnedIds": ["scene-context", "shared-rule"]}
}
```

Wrap one to sixteen cases in an object with `evaluationVersion: 1`,
`suiteId`, `bundleId`, `handoffId`, `inventories` (an array of
`{moduleId, inventoryId}` pairs), and `cases`. Empty expected ID arrays
allow explicit negative/no-memory cases. Run after choosing current
inventories:

```sh
simcontext --evaluate-workspace-task-memory workspace.bundle.json memory.json cases.json logic /canonical/logic logic.inventory.json world /canonical/world world.inventory.json
```

The report measures all fresh note rows serialized as a JSON array versus
the actual task projection using the same row selection and budgets as MCP.
It does not emit note prose, local paths, or baseline text. Status 0 means
all known answers match; status 2 means a regression; an invalid pin or stale
selected-file guard exits 1 without a report. Review updated case expectations
and inventory pins after intentional edits; don't silently recapture stale
notes. This is local metadata recall and serialization evidence, not measured
host token savings, inference quality, or a live/atomic check.


## Selective human-reviewed memory maintenance

When selected source bytes change, review the affected notes, not the entire
memory. Supply a bounded JSON edit proposal from a trusted reviewer:

```json
{
  "workspaceNotesUpdateVersion": 1,
  "workspace": {"id":"review-lab","example":true},
  "expectedHandoffId":"sha256:<exact prior handoff ID>",
  "replacements":[
    {"id":"scene-context","kind":"decision","title":"Revised scene contract","summary":"Reviewed the updated view and its prerequisites.","rootIds":["world/view"]}
  ],
  "removeIds":[]
}
```

`expectedHandoffId` must be the exact 64-hex identity from the prior
artifact. A replacement of an existing ID explicitly rebinds that note
to the current reviewed qualified prerequisite graph and bytes. A new ID
adds a note. Only existing IDs may be removed, with no duplicate edits or
overlap. The result must retain 1–16 notes. Untouched notes are carried
forward with **their original reference digests**, not silently recaptured.
Their prose remains withheld whenever those pins no longer match. The
new artifact's `basedOn` records its preparation revision, not a certificate
that all historical notes are fresh.

```sh
simcontext --update-workspace-handoff workspace.bundle.json old-memory.json reviewed-updates.json new-memory.json logic /canonical/logic logic.inventory.json world /canonical/world world.inventory.json
```

The CLI checks the complete current selection once and writes only a new
artifact; it never modifies the prior memory or invents/edits note prose.
The stdout report contains added/replaced/removed and retained-fresh/stale
IDs, not note text. Exit 0 = resulting notes all fresh, 2 = output was
written but retained stale/missing notes still require review, 1 = refusal
(no output written). Use the usual handoff check or guarded MCP with the
new reviewed artifact. A stale note is intentionally kept in the local
artifact for human review; it is never automatically exposed to agents.
SDK: `updateWorkspaceHandoff(bundleBytes, selections, prior, updates)`.
Review changes yourself before rebinding; a matching digest is not an
endorsement of note semantics, and the tool does not automatically verify
human factual claims.


## Visual memory graph in Obsidian

Export a new self-contained Markdown vault and Canvas from the same guarded
workspace memory:

```sh
simcontext --export-workspace-memory-obsidian workspace.bundle.json memory.json new-vault logic /canonical/logic logic.inventory.json world /canonical/world world.inventory.json
```

Open the output as a separate Obsidian vault. `Workspace.md` links to
`Memory.md`; the latter lists fresh, stale and missing note IDs. Each note
links to its available qualified roots, changed resources and known
prerequisites. Missing roots are plain IDs, not broken graph links. The
Canvas retains the original graph and adds explicit note-to-root edges.

By default **no note title or summary is exported**. To include fresh reviewed
note text in this private export, place `--include-fresh-prose` directly after
the new vault path. Stale/missing prose is always withheld; fresh text is
rendered as escaped JSON inside a fenced block to avoid turning its links
or markup into active vault content. Keep private vaults local unless their
operator explicitly decides to share them.

The complete current selected-byte guard runs before any new vault is
written. A valid export containing stale/missing note states exits 2; 0 means
all selected notes fresh, 1 refusal. Choose a new canonical directory outside
all selected source roots. No existing vault changes, automatic Obsidian
configuration, watchers, or real-time synchronization. Re-export after
explicit memory maintenance into another new directory. SDK:
`exportWorkspaceMemoryObsidianVault(bundleBytes,selections,handoff,newDirectory,options)`.

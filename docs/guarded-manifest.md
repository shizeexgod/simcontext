# Engine-neutral guarded MCP startup

The generic guard is an opt-in startup step for any valid reviewed manifest
and a complete explicit source inventory. It complements the Unity-specific
GUID/meta guard, rather than replacing it. No engine, scanner or model is
started by the guard.

```sh
simcontext --capture-source manifest.json /canonical/project reviewed-files.json > inventory.json
simcontext --guarded-manifest-host-config /canonical/project manifest.json inventory.json
```

The preview emits normal `mcpServers` configuration only; the actual local
stdio launch rechecks those bytes at every explicit startup. A changed,
missing, aliased or invalid selected file, stale inventory, changed metadata
snapshot or invalid declared graph refuses startup. All selected resource
IDs must have a reviewed fingerprint by default. If a resource cannot be
tied to a local file, `--allow-partial-coverage` is a deliberate opt-in; it
does not weaken integrity checks on any mapped file. SDK callers receive
the exact covered/unmapped IDs and counts in the startup report.

Optional static navigation can be a subset of the guarded inventory:

```sh
simcontext --guarded-manifest-host-config /canonical/project manifest.json inventory.json --source-navigation source-only-inventory.json index.json
```

Each indexed file must have the same reviewed path, resource binding, byte
count and digest as the guarded baseline. Its index must also pass normal
snapshot/inventory identity validation. A changed source cannot reuse a
newer index with an old restored baseline. Once started, MCP retains only
the static metadata and optional index. It cannot read files in response to
tool calls, watch edits or auto-refresh. Restart using new reviewed artifacts
after changes. Do not treat an old running session as current live state.

## Diagnose a stale context before starting the agent

```sh
simcontext --check-guarded-manifest /canonical/project manifest.json inventory.json
```

A JSON preflight reports the exact selected file IDs, relative paths,
changed/missing status, coverage gaps, and affected resource IDs. It includes
direct and transitive consumers **in the prior reviewed graph** and the union
of resources to review. These are declared file bindings, not a claim that
a changed file's semantics or the engine's current graph have been analyzed.
For a configuration file bound only for bookkeeping (such as project.godot),
review the full selection; that binding is not a semantic dependency.
An invalid graph yields no impact claim. The preflight does not check an
optional declaration index, launch MCP or an engine, recapture metadata,
or overwrite artifacts. It reads the same explicitly selected local bytes
as the startup guard. Exit 0 means the base byte/graph/coverage gate passes;
exit 2 means the reviewed context has blockers (including partial coverage
without opt-in); exit 1 means invalid inputs or unsafe/inaccessible files.
Use a fresh reviewed export/index and rerun the startup guard after changes.
SDK: `checkGuardedManifest(root, snapshot, baseline, {allowPartialCoverage})`.
Keep the JSON local by default; it includes relative paths and reviewed IDs.

## Godot one-step preparation

For an explicitly reviewed Godot selection, a trusted local engine can
produce both its native selected dependency metadata and a matching byte
inventory in one command:

```sh
simcontext --prepare-godot-context /canonical/godot/project reviewed-selection.json /absolute/new-context
simcontext --guarded-manifest-host-config /canonical/godot/project /absolute/new-context/manifest.json /absolute/new-context/inventory.json
```

The preparation captures exact selected resource bytes and the documented
extra `project.godot` and any existing adjacent selected script `.uid` files before and after the existing reviewed engine
enumeration, refuses observed drift, and writes the base artifacts in a new
canonical output directory **outside** the project: manifest, explicit
source-file selection, inventory and preparation report, plus a local MCP preview. No project scan,
gameplay run or inferred script runtime dependency. The project
configuration fingerprint is bound to one selected resource only as
inventory bookkeeping; it does not assert a semantic edge or impact
classification. Unselected resources, other companions and runtime assets are not fingerprints unless explicitly added in a separately reviewed inventory. Selected scripts without adjacent UID sidecars are listed; the generic manifest guard does not watch for new sidecars or future changes outside the inventory. Use the dedicated Godot guard below to check selected adjacent sidecars at startup.

For selection v2, native engine external reference edges and explicitly
owner-declared GDScript or C# edges keep their distinct provenance. The guard
validates only the supplied reviewed bytes, not engine runtime behaviour or
whole-project completeness. The native Godot test uses the bundled actual
Arena export, verifies prepared context and guarded launch, changes one
reviewed resource byte and demonstrates unchanged native metadata with a
refused stale launch; changing project.godot also invalidates the guard.
No Unreal integration is implied; later engine adapters can reuse the
same engine-neutral startup boundary.


### Combine native Godot scene context with static C# navigation

If selection v2 includes reviewed `.cs` files, opt into the pinned optional
C# parser with `--index-csharp` (regular preparation has no parser requirement):

```sh
simcontext --doctor --require csharp
simcontext --prepare-godot-context /canonical/godot/project reviewed-selection.json /absolute/new-context --index-csharp
simcontext --guarded-manifest-host-config /canonical/godot/project /absolute/new-context/manifest.json /absolute/new-context/inventory.json --source-navigation /absolute/new-context/navigation-inventory.json /absolute/new-context/navigation-index.json
```

In addition to the four regular artifacts, this produces
`navigation-source-files.json`, `navigation-inventory.json`, and
`navigation-index.json`. Only explicitly selected C# files are indexed.
Their bytes must agree with the full selected inventory; the full selection
is rechecked after indexing. Missing parser, no selected C# file, stale
bytes or invalid graph refuse before creating the output directory. The
preparation report records the actual worker-reported Godot 4 version
and counts of adjacent script UID sidecars covered or absent. Syntax
navigation does not compile or understand semantic C# type references.
A guard preview and actual later session recheck selected bytes but do not
launch the engine. See the independently pinned
[Pong Lobby slice](godot-pong-csharp-review.md#native-lobby-scene-and-c-syntax-in-one-step).

### Refresh a reviewed Godot kit after edits

Run the native metadata enumeration and selected-byte check again, keeping
the old reviewed kit intact:

```sh
simcontext --refresh-godot-context /canonical/godot/project reviewed-selection.json /absolute/old-context /absolute/new-context
simcontext --guarded-manifest-host-config /canonical/godot/project /absolute/new-context/manifest.json /absolute/new-context/inventory.json
```

The new kit includes `comparison.json`: metadata changes, added/removed
reviewed paths, changed bytes at matching paths, and affected dependents
on the before/after declared graphs. An added/removed path alone is not
proof of a rename. `project.godot` changes are reported separately;
their actual project-wide effect is unclassified. Prior manifest and
inventory identities must match, every prior resource must be covered,
and the reviewed project identity must remain the same.

An existing C# navigation pair is retained automatically: all selected
bytes are checked again, and only matching previous C# declaration rows
are reused. Changed or added scripts are parsed with the pinned optional
parser. The new index can be passed to the same guarded MCP host preview
shown above. Explicit `--index-csharp` enables indexing for an unindexed
prior kit. If no C# scripts remain selected, prepare a new unindexed kit.
The prior kit is read only, the destination must not exist or be nested
inside it, and no host config is edited. Comparisons are evidence of
reviewed selections, not runtime compatibility or measured AI savings.

### Carry reviewed agent decisions across guarded revisions

A new session can reuse only the still-current project memory. Prepare a
reviewed note file (`reviewedNotesVersion: 1`, matching project ID and
example flag, with bounded decision/handoff entries and explicit resource
IDs), then capture it against a checked kit:

```sh
simcontext --capture-guarded-manifest-handoff /canonical/godot/project /absolute/old-context/manifest.json /absolute/old-context/inventory.json reviewed-notes.json > reviewed-handoff.json
simcontext --guarded-manifest-host-config /canonical/godot/project /absolute/new-context/manifest.json /absolute/new-context/inventory.json --handoff reviewed-handoff.json
```

Capture checks actual selected local files before printing the source-bound
artifact. Start the new session from the reviewed preview. Ask the MCP tool
`get_agent_briefing` for `handoff: { resourceIds: ["arena"] }`, or
`handoff: {}` for the bounded fresh projection. Optional
`--source-navigation <inventory.json> <index.json>` can still coexist
with the full handoff inventory: each indexed path, resource and body
fingerprint must match the full checked revision.

For Unity, use the corresponding capture/host preview with the full
asset revision (including selected adjacent metas):

```sh
simcontext --capture-guarded-unity-handoff /canonical/unity/project /absolute/old-context/reviewed-export.json /absolute/old-context/revision.json reviewed-notes.json > reviewed-handoff.json
simcontext --guarded-unity-host-config /canonical/unity/project /absolute/new-context/reviewed-export.json /absolute/new-context/revision.json --handoff reviewed-handoff.json
```

The preview contains paths only, not note text. No model is invoked. No
host settings or project files are written by the command. Redirect
capture output to a new file rather than overwriting a previous artifact.

At actual guarded startup, the selected file bytes are rechecked before
evaluating the old handoff against the **new full** checked inventory.
Every resource in a note's declared prerequisite closure must be covered
by file fingerprints on both revisions. Changed, missing or uncovered
scopes do not contribute prose. Metadata-only handoff artifacts are not
accepted by these guarded commands. A selected Godot `project.godot`
change is conservatively treated as an environment change for every note;
its inventory association alone does not establish resource coverage.
Optional recorded Git revision markers require `--revision <sha>` and
remain caller-declared, not Git-verified. Approved notes are untrusted data,
not instructions. An already running session is frozen; restart after
refresh. This is scoped revision evidence, not proof of gameplay, semantic
correctness, or all-project completeness.

### Godot kit startup and selected UID presence

Prepare or refresh a reviewed native Godot kit as above. The new
`MCP-preview.json` is a review-only local path preview. To relocate a kit
or check its current source revision, run:

```sh
simcontext --check-guarded-godot-context /canonical/godot/project /absolute/prepared-kit
simcontext --guarded-godot-context-host-config /canonical/godot/project /absolute/prepared-kit
```

The dedicated startup validates the exact fixed manifest and inventory,
requires one primary resource file per reviewed resource plus
`project.godot`, and permits only reviewed adjacent script UID companions.
An optional C# navigation pair must cover exactly the selected C# subset
and match the guarded source fingerprints. It does not install parsers or
start the engine. `--handoff reviewed-handoff.json` and an optional
`--revision <sha>` use the same complete-scope memory gate as ordinary
guarded startup. No host configuration is written.

Unlike the generic byte-only guard, the Godot guard additionally checks
the exact expected-absent `.uid` names beside explicitly selected
GDScript and C# scripts. If one appears, preflight returns exit 2, reports
the resource and affected declared dependents, and refuses a fresh MCP
session until the reviewed kit is refreshed. It checks existing UID
bytes via the normal inventory. An unrelated, unselected script is not
scanned. The prior preview is not trusted as an identity or authorization;
regenerate it after moving directories. Existing sessions remain frozen.
This is a local startup observation, not a filesystem watcher or proof of
whole-project engine state.

This dedicated preview was also exercised on the exact pinned upstream
[Pong Lobby slice](godot-pong-csharp-review.md), using actual Godot 4.8
metadata preparation and the installed C# grammar. The official MCP
client resolved `Lobby._Ready` at `logic/Lobby.cs:17–33`.
Changing one selected UID byte refused a new session; restoring the exact
bytes restored readiness. The separate authored native C# fixture proved
that a new adjacent UID is detected even when every previously inventoried
byte is unchanged. No game was started or script compiled.

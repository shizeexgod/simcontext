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
extra `project.godot` before and after the existing reviewed engine
enumeration, refuses observed drift, and writes four files in a new
canonical output directory **outside** the project: manifest, explicit
source-file selection, inventory and preparation report. No project scan,
gameplay run or inferred script runtime dependency. The project
configuration fingerprint is bound to one selected resource only as
inventory bookkeeping; it does not assert a semantic edge or impact
classification. Unselected resources, optional UID companions, scripts or
runtime assets are not fingerprints unless explicitly added in a separately
reviewed inventory. Review any such file before trusting the context.

For selection v2, native engine external reference edges and explicitly
owner-declared GDScript edges keep their distinct provenance. The guard
validates only the supplied reviewed bytes, not engine runtime behaviour or
whole-project completeness. The native Godot test uses the bundled actual
Arena export, verifies prepared context and guarded launch, changes one
reviewed resource byte and demonstrates unchanged native metadata with a
refused stale launch; changing project.godot also invalidates the guard.
No Unreal integration is implied; later engine adapters can reuse the
same engine-neutral startup boundary.

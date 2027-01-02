# Unity 6 Editor bridge candidate (not yet Editor-compiled)

This optional, original editor-only C# bridge is a **candidate** for direct
imported asset metadata, not a native integration proven in Unity yet. The
portable envelope, comparison, and official MCP protocol are separately tested
in Node. The checked-in synthetic JSON was authored by hand; it is not an
actual Unity capture.

## Install and use on an authorized Unity 6 installation

1. In a disposable copy or otherwise reviewed Unity 6 project, use Package
   Manager → **Add package from disk** and choose the
   [`com.flov.simcontext/package.json`](com.flov.simcontext/package.json) from
   a writable local copy of the package folder (shipped in the npm archive).
   This is the standard Editor-only UPM package candidate, with no runtime
   assembly or dependencies. Its preview version is independent of the Node
   SDK. Do not also use the earlier manually copied bridge script. Let the
   Editor compile it; resolve any compilation issues before proceeding.
   See [package instructions](com.flov.simcontext/README.md).
2. In the Project window select 1–32 assets (not folders or scene objects).
   Choose **Tools → SimContext → Review selected assets**. Enter a stable
   project ID and safe display label; leave Public example off unless this is
   an actual public example.
3. Click Preview. Inspect the exact JSON and partial-selection warning.
   Dependencies outside the explicit selection remain GUIDs, never silently
   dropped. Unresolved built-in/package paths and more than ten distinct direct
   dependencies block export; reduce the selected scope or resolve the
   unsupported case explicitly.
4. Save to a **new JSON file** outside the project. The bridge re-captures the
   exact original selection and current project fields before writing and
   refuses changed previews or existing destinations. It does not modify the
   selected assets, start a server, execute scripts, or send network requests.
5. With the local SimContext CLI:

```sh
simcontext --check-unity-editor-capture unity-editor-capture.json
simcontext --extract-unity-editor-export unity-editor-capture.json > reviewed-export.json
simcontext --import-unity reviewed-export.json > manifest.json
simcontext --check-manifest manifest.json
simcontext --host-config manifest.json
```

Use new output filenames and UTF-8 shell output. Exit 2 emits valid partial
metadata if GUIDs are missing or the declared graph contains cycles; it is not
a complete capture. Exit 1 refuses malformed input. To prepare a C# static
index as well, select scripts and use the existing `--prepare-unity-context`
with the extracted reviewed export and optional parser. The MCP runtime reads
only the portable files, not Unity. Engine version is reported by the envelope;
the CLI validates structure, not the truth or freshness of that claim.

The capture uses
[AssetDatabase.GetDependencies(path, false)](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/AssetDatabase.GetDependencies.html)
and [AssetPathToGUID(...OnlyExistingAssets)](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/AssetDatabase.AssetPathToGUID.html).
It exposes direct imported dependencies, not file-level serialized refs,
C# calls, runtime-loaded assets, subobjects, build inclusion, or every asset in a
project. The config/policy values exist solely for Manifest v1 compatibility.
They are not Unity settings.

## Compare direct imported and raw serialized evidence

Use the existing text collector with precisely the same project ID and
selected GUIDs where their asset formats are supported; the CLI compares the
two evidence domains without treating differences as errors:

```sh
simcontext --compare-unity-evidence unity-editor-capture.json reviewed-text.json
```

Report: shared, Editor-only and text-only direct references for each common
asset; selected GUID differences, path/type mismatch and graph validity.
Exit 2 means selections differ or a declared graph is invalid; distinct
reference sets alone are not a failure. No source bodies are opened.

## Native acceptance checklist (pending)

On an already available licensed Unity 6 Editor, use an authored disposable
project, with independent expected edges scene → prefab → material and an
unrelated decoy. If the material needs a shader or built-in resources, include
or explicitly classify them; do not force equality with raw YAML. Record exact
Editor version, fixture revision and selected GUIDs, then check:

- Scene's direct edges include prefab, not its transitive material as a
  manufactured direct edge. Prefab references material. No fabricated decoy
  edge. If the Editor actually reports extra direct edges, record and review.
- Omit the material from selection and confirm exit 2/missing GUID (or an
  explicit refusal for an unresolved dependency), not a complete graph.
- Rename a selected asset and confirm stable existing GUID and changed path;
  delete an asset and ensure deleted-cache GUIDs cannot stand in for existence.
- Change selected asset dependencies after preview and verify Save refuses a
  stale preview; existing files must not be overwritten.
- Round-trip the complete or partial capture through the installed CLI, official
  MCP client, and inspect the graph. Keep compilation/UI/import logs separate
  from the Node contract tests; no successful Editor run is claimed here.

Native API behavior, package/built-in references, compile compatibility and UI
are unverified until these checks run. No Unity installation or license is
provided by this repository.

## Local freshness before starting the agent

After extracting the reviewed export, [capture/check the selected local asset and .meta bytes](../../docs/unity-asset-revision.md) to detect edits that do not change the dependency graph. This does not replace a fresh Editor capture or native acceptance.

## Explicit native Unity 6 acceptance (fixture, not yet executed here)

The optional runner creates a fresh disposable project containing four
authored ScriptableObjects (Root → Middle → Leaf, Decoy unrelated) and one
script. It imports them with a **trusted already installed, licensed Unity
6 Editor** that the operator selects. It embeds the exact shipped Editor-only package in the disposable project,
then creates full and omit-Leaf captures through the same bridge used by the Editor window, validates
direct vs transitive edges, stable GUIDs, complete vs partial selected
graph, and round-trips both through the local installed CLI. The
ScriptableObject fixture avoids renderer/scene default assets; a full
scene/prefab/material and real-project import are separate next tests.

Source checkout (example path/version; substitute your exact installed Editor):

```sh
npm run test:unity-native -- --unity /absolute/path/to/Unity --version 6000.0.1f1 --output /absolute/new-output
```

Installed package, from the consumer directory:

```sh
node node_modules/simcontext/examples/unity-editor/native-acceptance/run.mjs --unity /absolute/path/to/Unity --version 6000.0.1f1 --output /absolute/new-output
```

On macOS the executable inside Unity.app is typically
`Unity.app/Contents/MacOS/Unity`; Windows selects the installed Unity.exe.
No installer, license activation, user project modification or provider
request is performed by the runner. Unity itself performs its normal
startup/import and may need an existing licensed session. Existing output
directories are rejected. Failure retains a local diagnostic project and
log; do not share raw logs that may contain system paths or account data.
Only a completed process with two valid captures and exact CLI round-trip
creates native-report.json. It is local evidence, not a signed attestation.

Without an installed Editor, the automated Node tests exercise a synthetic
oracle, prepare a fresh minimal fixture, verify refusal of malformed inputs,
and round-trip the partial graph through the official MCP stdio client.
C# syntax is tested with the pinned grammar; no claim of Editor compilation,
native run or Unity scene compatibility follows from those tests.


### Additional native scene/prefab and GUID-move acceptance candidate

A separate opt-in fixture extends the basic ScriptableObject runner. It
creates an empty scene, an authored prefab with a data-only component
referencing a ScriptableObject, and an unrelated decoy. Captures are
complete, omit only the referenced Value asset, and rename the prefab
through the official AssetDatabase move API. The oracle requires the
scene-to-prefab and prefab-to-component/value direct references, checks
exact missing GUIDs after omission, rejects any decoy consumer, and
requires the moved prefab's original GUID and all edges to be preserved.
The portable snapshot diff must identify one path description change and
the scene as downstream. Other observed imported references are preserved,
not made up or assumed to be build/runtime dependencies.

```sh
npm run test:unity-native-scene -- --unity /absolute/path/to/Unity --version 6000.0.1f1 --output /absolute/new-scene-output
# or in an installed package:
node node_modules/simcontext/examples/unity-editor/native-acceptance/run-scene.mjs --unity /absolute/path/to/Unity --version 6000.0.1f1 --output /absolute/new-scene-output
```

The scene runner also requires local optional `yaml@2.8.3` and
`@modelcontextprotocol/client@2.6.0` in the same consumer as SimContext.
A source checkout installs these with the locked dev dependencies; a minimal
installed consumer can explicitly install them using
`npm install --ignore-scripts yaml@2.8.3 @modelcontextprotocol/client@2.6.0`.
The runner checks these prerequisites before launching the Editor.

The runner accepts an existing trusted Unity 6 executable with the exact
version, uses a fresh disposable project and never modifies an existing
user project, installs Unity or activates a license. It records all three
captures, reviewed exports, manifests, move diff and editor log. The
complete **moved** capture is prepared against the still-existing matching
local asset and .meta bytes before the disposable project is cleaned up.
The local official MCP client checks the prefab's known consuming scene.
A temporary metadata change must make new guarded startup exit 1 while
the existing session remains frozen; the exact metadata bytes are restored
and the guarded preview must match again. The ephemeral absolute-path
preview is removed after success because the disposable project no longer
exists. The retained `scene-moved-guarded/` is historical evidence only,
not a runnable context kit. `scene-guarded-loop.json` records these results
without local absolute paths. Only a successful observed process, oracle,
installed CLI round-trip and guarded loop produce `native-scene-report.json`;
otherwise the fixture is retained for local diagnosis. Do not publish raw
Editor logs or local diagnostic previews without review.

The current shipped candidate passes pinned C# syntax tests and an offline
synthetic oracle/installed CLI/MCP test. **It has not been compiled or run
in an actual Unity Editor.** Imported built-in or unexpected dependency
rows may block the first real run; investigate the real captures rather
than weakening the oracle or claiming support.

Relevant official API documentation: [direct dependencies](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/AssetDatabase.GetDependencies.html),
[save prefab](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/PrefabUtility.SaveAsPrefabAsset.html),
[move asset](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/AssetDatabase.MoveAsset.html).


## One-step guarded preparation after reviewed Editor export

After exporting and reviewing the declared Editor envelope, use the installed
CLI to bind that exact selection to the current local asset and adjacent
`.meta` bytes (requires pinned optional YAML parser 2.8.3):

```sh
simcontext --prepare-unity-editor-context /canonical/project unity-editor-capture.json /canonical/new-context
```

Add `--index` for static C# declarations (requires the optional pinned
C# parser); select actual C# scripts in the envelope. Add `--allow-partial`
only if an explicitly reviewed missing-reference graph is intentional.
Cycles are refused even with that option. A partial accepted graph writes
the new kit with exit 2. The default complete case exits 0; invalid input
or failed current byte/metadata checks refuse before the output is created.

The new separate directory contains the exact envelope bytes, canonical
reviewed export, manifest, revision, preparation report and local-only
`MCP-preview.json`. Optional `--index` also writes the exact script
selection, inventory and declaration index. All inputs are checked again
before writing; the preview invokes the existing guarded Unity MCP server
which repeats the selected-byte check at each new startup. Preview contains
absolute paths, so review it locally and do not publish it. The command
does not install the bridge or configure any host. These are declared
Editor metadata and checked current file bytes, **not** proof that the
envelope is freshly captured or was generated by an actual Editor.
Re-export after dependency changes. No Unity Editor or game execution is
performed by the preparation command.


## Refresh an existing guarded Unity context

Keep the previous prepared kit and export a new explicitly reviewed Editor
capture after changing the selected project. Run:

```sh
simcontext --refresh-unity-editor-context /canonical/project new-capture.json /canonical/prior-kit /canonical/new-kit
```

The new kit is separate and exclusive. The CLI checks the exact old revision
and optional inventory/index pair, checks current selected asset and .meta bytes,
then writes `comparison.json` with reviewed changed/added/removed resources,
path moves, direct dependency changes and declared before/after impact. It
does not read the old source tree or execute the old MCP preview. A missing or
mismatched current file refuses creation; use `--check-unity-asset-revision`
to inspect that condition. It refuses a different project identity, malformed
old artifacts and incomplete prior inventory/index pairs. If the previous
kit was indexed, unchanged C# rows with matching ID, path and bytes are reused;
changed, added or moved script rows are parsed again. All currently selected
bytes are still fingerprinted. If the previous kit was metadata-only, use
`--index` to add static C# navigation. Include at least one reviewed C# script
when retaining or adding C# navigation. A successful refresh produces a new
local-only MCP preview; review it and explicitly restart the host to use the
new context. An earlier running session remains frozen.

`preparation.json` includes the previous revision identity, changed and affected
counts, and source navigation reuse/parse counts when an old index is reused.
`--allow-partial` must be chosen explicitly for a deliberately incomplete
missing-reference graph (exit 2); cycles and invalid local bytes still refuse.
Graph impact describes only selected declared asset references, not runtime
C# calls. This is incremental static parsing, not proof of fewer model tokens
or a verified Unity Editor run.

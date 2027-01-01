# Native Godot 4 example

An original minimal Godot project. Unlike the Node-based `godot-style` example, the exporter actually runs Godot's resource loader to discover the arena scene's external dependency on `SpawnRules.tres`. Only explicitly approved paths and short public metadata appear in the JSON; no scene content, arbitrary directory scan, or live server access.

## Run

Install a Godot 4 editor binary (a working `godot` command, or use its absolute path). From the SimContext repository after `npm ci --ignore-scripts && npm run build`:

```sh
godot --headless --path examples/godot-native --script res://export_context.gd -- /tmp/godot-arena-context.json
node dist/cli/index.js --check-manifest /tmp/godot-arena-context.json
node dist/cli/index.js --manifest /tmp/godot-arena-context.json
```

Choose a new absolute filesystem output path outside the source project; on Windows use an absolute Windows path. The last command starts the read-only MCP server; it does not start Godot. The snapshot is static and uses the same manifest contract as other adapters.

To run the native integration test, set `GODOT_BIN` if the binary is not named `godot`, then run `npm run test:godot-native`. This optional test requires Godot locally and uses only a temporary copy of the example. It verifies a real dependency, removes the scene reference and re-exports, checks the rejection of an unapproved resource, and validates a deliberately incomplete snapshot. It also compares the original export with the reviewed portable snapshot and exercises the [known-answer context gate](../../docs/context-evaluation.md) on the engine result, including negative cases after the edge is removed and a prerequisite is missing, and the paired baseline/candidate gate fails on the removed dependency and passes on the reverse recovery. The dedicated native Linux CI job runs this gate; the existing cross-platform Node matrix is still separate. Verified locally with Godot 4.8 stable on Linux; other Godot versions and operating systems are not established by that test.

## Export from your own reviewed project (no script edits)

The packaged CLI can run the fixed reviewed metadata worker against a different trusted local Godot 4 project. You do not need to install a plugin, copy the worker into your project, or edit its script. Prepare a selection using [reviewed-selection.json](reviewed-selection.json) as an example:

```sh
simcontext --export-godot /absolute/canonical/project /absolute/reviewed-selection.json /absolute/new-context.json
simcontext --check-manifest /absolute/new-context.json
simcontext --host-config /absolute/new-context.json
simcontext --inspect /absolute/new-context.json /absolute/new-inspector.html
```

Use your own installed Godot 4 command or set `GODOT_BIN` to the executable's path. The output and inspector must be new filenames. The MCP preview has no Godot process or source filesystem access; only the explicitly generated manifest is passed to the MCP client after you review it.

### Selection contract

`selectionVersion:1`, project identity/name/version/example status, documentation, config and policy are explicitly supplied by the project owner. Each of 1–32 resources has a unique identifier, reviewed relative path, kind, version and description. The native worker enumerates direct external resource dependencies via `ResourceLoader.get_dependencies`; each dependency must map to another explicitly selected resource, maximum ten direct dependencies each. The CLI does not invent server settings, read resource bodies, search directories, collect unselected resources, start the game, or execute tool scripts. Selection version 1 supports **text .tscn and .tres only**. Version 2 also allows explicitly reviewed GDScript and C# entries, described below. Texture, binary/imported and other unsupported external references are not silently omitted: a reference outside the selection refuses export. Use a reviewed manual manifest for unsupported assets for now.

### Selection version 2: approved script references

Use `"selectionVersion": 2` with the same top-level owner metadata. For every explicitly approved `.gd` or `.cs` entry provide an owner-reviewed `dependencies` array of distinct selected resource IDs (maximum ten), **including an explicit empty array** when no dependencies are declared. Text `.tscn/.tres` entries must not have this field. At least one text resource is required:

```json
[
  {"path":"Scenes/Workshop.tscn","id":"workshop","kind":"asset","description":"Reviewed scene","version":"1"},
  {"path":"Scripts/Workshop.gd","id":"workshop-script","kind":"shared","description":"Reviewed script","version":"1","dependencies":["helper"]},
  {"path":"Scripts/Helper.gd","id":"helper","kind":"shared","description":"Reviewed helper","version":"1","dependencies":[]}
]
```

This is the `resources` array, not a complete selection. Godot enumerates external references **only for the selected text scenes/resources**. A scene reference to an approved script maps to that script's selected ID, but the wrapper does not read the script's source, and the worker never invokes dependency enumeration or loading for script paths. The declared script dependencies come solely from the owner's review, not `preload` scanning, dynamic loads, semantic analysis, or code execution. Changing a script body alone does not change these reviewed declarations; revise them after reviewing edits.

For v2 the CLI emits a separate bounded JSON provenance report on stdout, with project ID, exact generated manifest snapshot ID, counts and per-resource evidence labels `engine-external-dependency-metadata` or `owner-declared-script-dependencies`. It contains only reviewed IDs and edges, not paths/source/doc values, and `verifiedLive:false`. Save the stdout report to a separate file if needed (choose a fresh report filename; shell redirection is controlled by you). The generated artifact remains **manifest v1**, so existing MCP/Inspector/workspace use is unchanged and the manifest alone does **not** retain the report's edge-origin evidence. Keep both files together when provenance matters. Selection v1 retains its original textual success output and no script support.

The project root is a canonical absolute directory; selected files are regular canonical paths contained within it, with no traversal, symlink/alias, or case-colliding selection. Input and manifest caps are 256 KiB. Output is exclusively created outside the project. Existing output is never overwritten. Godot is invoked with a fixed packaged `MainLoop` worker, not a `SceneTree`, main scene, editor import or plugin. In actual local fixtures an autoload and a referenced tool script did not execute. This is **not an isolation sandbox**: the engine's own startup can be influenced by trusted project configuration or native extensions. Only run against your own trusted stable local projects and trusted Godot binaries, not unfamiliar projects with unknown plugins/extensions. Engine cache/log activity may occur. Review source changes before exporting again; the result proves only selected external dependency metadata at export time, not source semantics, runtime behavior, or whole-project coverage.

The optional `npm run test:godot-native` now verifies both the original legacy example and separately authored text-only and script-reference projects in temporary directories, selected dependency parity, excluded decoys, refusal of an omitted actual dependency and unchanged original source. If a locally installed Godot 4 executable is available, general package verification also runs the same native test using the installed tarball's exporter. The dedicated `native-godot` Linux CI job does **not** skip: it pins the official Godot 4.8 stable Linux x86_64 archive, validates its SHA-256 before extracting only the expected executable, checks the exact runtime version, and runs the required source and installed-package native suites. It is independent of the existing Node matrix/package jobs. Local reproduction:

```sh
npm ci --ignore-scripts
npm run test:godot-native
npm run test:godot-native-package
```

Both explicit native commands require a working Godot 4 binary and fail if tests are skipped, cancelled, missing or unsuccessful. Optionally set `SIMCONTEXT_GODOT_EXPECTED_VERSION=4.8.stable.official.6b1d9928d` to enforce the same engine version locally; set `GODOT_BIN` for your chosen trusted executable. The focused native package gate uses an isolated tarball install without the optional TypeScript parser, not the full Node package suite. CI pin source: [official Godot 4.8 stable release](https://github.com/godotengine/godot-builds/releases/tag/4.8-stable) and [release asset metadata](https://api.github.com/repos/godotengine/godot-builds/releases/tags/4.8-stable). Native Linux Godot 4.8 tested; other engine versions/platforms are not yet established by that test.

References: [Godot command line](https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html), [ResourceLoader.get_dependencies](https://docs.godotengine.org/en/stable/classes/class_resourceloader.html#class-resourceloader-method-get-dependencies).

## One-step native preparation and guarded MCP

Use the explicit reviewed selection with the trusted installed local Godot
engine and a new output directory outside the input project:

```sh
simcontext --prepare-godot-context /canonical/project reviewed-selection.json /absolute/new-context
simcontext --guarded-manifest-host-config /canonical/project /absolute/new-context/manifest.json /absolute/new-context/inventory.json
```

See [guarded-manifest.md](../../docs/guarded-manifest.md). The selected
resource bytes and project.godot are fingerprinted on both sides of
native metadata enumeration; local byte drift refuses startup even if
the declared dependency graph has not changed.


## Native scene metadata plus optional C# syntax navigation

Selection v2 can bind a selected scene's external C# script to its reviewed
resource ID even with the non-Mono Godot 4.8 binary. Script-to-script
dependencies remain owner-declared. No script load, .NET restore, build
or game execution is required. Use the optional pinned C# syntax parser
(see [source navigation](../../docs/source-navigation.md)) and add
`--index-csharp` to [one-step preparation](../../docs/guarded-manifest.md#godot-one-step-preparation)
to produce a source-only index bound to the full selected byte inventory.
The preparation report records the engine version observed from the worker
itself. Existing adjacent selected script `.uid` files are fingerprinted;
absent sidecars are listed as absent at preparation, not promised absent
in future. See the [independent Pong Lobby proof](../../docs/godot-pong-csharp-review.md#native-lobby-scene-and-c-syntax-in-one-step).

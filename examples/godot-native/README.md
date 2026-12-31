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

To run the native integration test, set `GODOT_BIN` if the binary is not named `godot`, then run `npm run test:godot-native`. This optional test requires Godot locally and uses only a temporary copy of the example. It verifies a real dependency, removes the scene reference and re-exports, checks the rejection of an unapproved resource, and validates a deliberately incomplete snapshot. It also compares the original export with the reviewed portable snapshot and exercises the [known-answer context gate](../../docs/context-evaluation.md) on the engine result, including negative cases after the edge is removed and a prerequisite is missing, and the paired baseline/candidate gate fails on the removed dependency and passes on the reverse recovery. It is separate from the package's normal Node-only CI. Verified locally with Godot 4.8 stable on Linux; other Godot versions and operating systems are not established by that test.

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

`selectionVersion:1`, project identity/name/version/example status, documentation, config and policy are explicitly supplied by the project owner. Each of 1–32 resources has a unique identifier, reviewed relative path, kind, version and description. The native worker enumerates direct external resource dependencies via `ResourceLoader.get_dependencies`; each dependency must map to another explicitly selected resource, maximum ten direct dependencies each. The CLI does not invent server settings, read resource bodies, search directories, collect unselected resources, start the game, or execute tool scripts. This v1 worker supports **text .tscn and .tres only**. Script, texture, binary/imported and other external reference types are not silently omitted: a reference outside this selection refuses export. Use a reviewed manual manifest for unsupported assets for now.

The project root is a canonical absolute directory; selected files are regular canonical paths contained within it, with no traversal, symlink/alias, or case-colliding selection. Input and manifest caps are 256 KiB. Output is exclusively created outside the project. Existing output is never overwritten. Godot is invoked with a fixed packaged `MainLoop` worker, not a `SceneTree`, main scene, editor import or plugin. In actual local fixtures an autoload and a referenced tool script did not execute. This is **not an isolation sandbox**: the engine's own startup can be influenced by trusted project configuration or native extensions. Only run against your own trusted stable local projects and trusted Godot binaries, not unfamiliar projects with unknown plugins/extensions. Engine cache/log activity may occur. Review source changes before exporting again; the result proves only selected external dependency metadata at export time, not source semantics, runtime behavior, or whole-project coverage.

The optional `npm run test:godot-native` now verifies both the original legacy example and a separately authored project in temporary directories, selected dependency parity, excluded decoys, refusal of an omitted actual dependency and unchanged original source. If a locally installed Godot 4 executable is available, package verification also runs the same native test using the installed tarball's exporter. Node-only CI explicitly skips this optional engine check if Godot is absent. Native Linux Godot 4.8 tested; other engine versions/platforms are not yet established by that test.

References: [Godot command line](https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html), [ResourceLoader.get_dependencies](https://docs.godotengine.org/en/stable/classes/class_resourceloader.html#class-resourceloader-method-get-dependencies).

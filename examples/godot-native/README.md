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

To adapt it to your own reviewed project, replace the explicit resource map and metadata in `export_context.gd`. The script refuses unapproved engine-reported dependencies; review and map them rather than silently ignoring them. Do not run unfamiliar projects/scripts. Only the explicitly produced manifest should be given to MCP. The example does not start a multiplayer game, simulate players, read arbitrary resources, or change the source project. It is not a general Godot scene interpreter or live plugin.

References: [Godot command line](https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html), [ResourceLoader.get_dependencies](https://docs.godotengine.org/en/stable/classes/class_resourceloader.html#class-resourceloader-method-get-dependencies).

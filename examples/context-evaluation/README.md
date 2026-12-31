# Reviewed known-answer examples

- `godot-native-context.json` is the reviewed metadata output of the original local `examples/godot-native` exporter run with installed Godot 4.8.stable.official.6b1d9928d on Linux. No engine assets or private data are embedded in the snapshot. The optional native test re-exports the authored fixture and compares its validated snapshot identity, then confirms the gate fails after an actual scene-reference removal.
- `godot-cases.json` pins independently reviewed Arena information: scene root, SpawnRules prerequisite, approved Arena documentation and unrelated Decor excluded. The cases run both lexical ranking methods.
- `unity-cases.json` refers to the original reviewed Unity-format metadata in `examples/unity-reviewed/reviewed-export.json`, not a live Unity export. Movement navigation and the scene's real serialized-format fixture reference graph define the expected IDs. Unity Editor import is not verified.

The expected answers are maintained from the approved fixtures and their declared references, not copied from ranking outputs at runtime. Normal Node-only CI can use these snapshots and cases; only the separate Godot test requires an engine. See [context evaluation](../../docs/context-evaluation.md).

# Adapters

SimContext adapters produce a reviewed Project Context Manifest. They never give the MCP process a filesystem, shell, or live server by default.

## Current adapters

| Adapter | Mode | Status |
|---------|------|--------|
| DemoAdapter | synthetic-demo | Built-in, fully tested |
| SnapshotAdapter | local-manifest | Loads a user-reviewed JSON export |

## Writing a new adapter

1. Export only metadata the project owner explicitly allows (resource IDs, kinds, declared dependencies, short excerpts, safe config).
2. Produce a JSON object that validates against `schemas/project-manifest.v1.json`.
3. Load it with `SnapshotAdapter` or implement `DevelopmentAdapter` if you need custom behavior.
4. Keep the process read-only. Do not scan the filesystem recursively or open network connections unless the user runs a separate, reviewed exporter.

## Example: simple Node multiplayer exporter (sketch)

A project using a plain Node server can write a small script that reads its own resource registry and emits a manifest:

```js
// export-manifest.mjs (run by the project owner, not by the MCP server)
import { writeFileSync } from 'node:fs';
const resources = [
  { id: 'core', kind: 'shared', version: '1.0', dependencies: [], description: 'Core state' },
  // ...
];
const manifest = {
  manifestVersion: 1,
  project: { id: 'my-server', name: 'My Server', sdkVersion: '1.0', example: false },
  resources,
  documentation: [],
  config: { name: 'dev', tickRate: 20, maxPlayers: 32, resources: resources.map(r => r.id) },
  policy: { tickRate: { min: 10, max: 60 }, maxPlayers: { min: 1, max: 128 } },
};
writeFileSync('context.json', JSON.stringify(manifest, null, 2));
```

Then:

```sh
node dist/cli/index.js --check-manifest context.json
node dist/cli/index.js --manifest context.json
```

Godot, Unity, or custom engine exporters follow the same pattern: a reviewed, explicit export step outside the MCP process.

## Concrete example: node-multiplayer

See `examples/node-multiplayer/`.

```sh
node examples/node-multiplayer/export-manifest.mjs /tmp/context.json
node dist/cli/index.js --check-manifest /tmp/context.json
node dist/cli/index.js --manifest /tmp/context.json
```

The exporter only writes the explicit registry defined in `resources.js`. It does not scan directories or connect to a server.

## Concrete example: godot-style

See `examples/godot-style/`.

```sh
node examples/godot-style/export-manifest.mjs /tmp/godot-context.json
node dist/cli/index.js --check-manifest /tmp/godot-context.json
node dist/cli/index.js --inspect /tmp/godot-context.json
```

The exporter emits an explicit list (core → inventory → quests, player → hud). It does not open Godot or scan `res://`.

## Concrete example: colyseus-style

See `examples/colyseus-style/`.

```sh
node examples/colyseus-style/export-manifest.mjs /tmp/colyseus-context.json
node dist/cli/index.js --check-manifest /tmp/colyseus-context.json
```

Maps lobby / auth / game / state / client. Explicit registry only.

Write operations are not implemented. See [write-path-design.md](write-path-design.md).

## Concrete example: unity-style

See `examples/unity-style/`.

```sh
node examples/unity-style/export-manifest.mjs /tmp/unity-context.json
node dist/cli/index.js --check-manifest /tmp/unity-context.json
```

Maps ScriptableObjects and prefabs. Does not open the Unity Editor or scan Assets/.

## Unity reviewed export ingestion

The [Unity reviewed metadata contract](../examples/unity-reviewed/README.md) maps asset GUIDs, project-relative navigation paths and direct references into a static manifest. A hand-authored Unity-format fixture tests the known reference graph and the CLI/MCP path, not engine import. An optional [Unity 6 Editor bridge candidate](../examples/unity-editor/README.md) provides reviewed direct imported dependency metadata and a separate comparison with the text capture. The C# source and portable contract are present, but no actual Unity Editor compilation or native run has been verified.

## Native Godot 4 example

[Native Godot example](../examples/godot-native/README.md) uses Godot itself to resolve external resource dependencies from a reviewed path map. The optional `npm run test:godot-native` tests a real scene edit and snapshot validation with an installed engine. The MCP server still reads only the explicit JSON export.

The [explicit native Unity acceptance runner](../examples/unity-editor/README.md#explicit-native-unity-6-acceptance-fixture-not-yet-executed-here)
creates a disposable authored direct dependency fixture and validates two
native captures when an already licensed Unity 6 executable is supplied.
Portable oracle tests are separate from an actual Editor run.

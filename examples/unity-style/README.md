# Unity-style exporter example

Explicit ScriptableObject / prefab list → SimContext manifest.

```sh
node examples/unity-style/export-manifest.mjs /tmp/unity-context.json
node dist/cli/index.js --check-manifest /tmp/unity-context.json
node dist/cli/index.js --inspect /tmp/unity-context.json
```

For a real Unity project, generate the list from an Editor script or a reviewed config. Do not let the MCP process walk `Assets/` or launch the Editor.

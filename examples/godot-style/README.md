# Godot-style exporter example

This is an **explicit** exporter, not a Godot addon that scans your project.

## Usage

```sh
node examples/godot-style/export-manifest.mjs /tmp/godot-context.json
node dist/cli/index.js --check-manifest /tmp/godot-context.json
node dist/cli/index.js --inspect /tmp/godot-context.json inspector.html
node dist/cli/index.js --manifest /tmp/godot-context.json
```

## How to adapt for a real Godot project

1. Keep a small reviewed list (or generate it from your own autoload/registry).
2. Map scenes/scripts to `id`, `kind`, and declared `dependencies`.
3. Emit only the metadata you want an AI agent to see.
4. Do not let the MCP server walk `res://` or run Godot headless unless you have reviewed that path separately.

See also `docs/adapters.md`.

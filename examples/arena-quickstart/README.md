# Arena: a complete local quickstart

This original MIT example pairs a tiny authored Godot scene and a
TypeScript server policy with a **reviewed illustrative dependency graph**.
The two are not a live game/server integration. The selected scene
metadata was captured from the authored Godot example; the portable
workflow here uses the saved reviewed manifest, not an engine run.

From a built checkout:

```sh
node dist/cli/index.js --quickstart-arena arena-demo
# Optional static TS declarations with TypeScript 5.9.3 installed:
node dist/cli/index.js --quickstart-arena arena-indexed --index
```

From a blank consumer workspace install the tested CI archive, then run
the local executable:

```sh
npm install /absolute/path/to/simcontext.tgz
npx --no-install simcontext --quickstart-arena arena-demo
```

Choose a new directory under an existing canonical parent. No model,
engine, private FloV code, parser in the default mode, or live service
required. It reads only the shipped explicit example files, writes
copies, and derives the outputs from actual local byte checks. No prior
directory is overwritten; if an operation fails after creation, inspect
or choose another new directory.

1. **Quickstart.json**: exact 7-file/6-resource coverage and known-answer
   task memory gate (scene-contract and rule-contract only). Token
   numbers are local text projections, not subscription savings.
2. **Studio.html**: local offline graph and memory inspector.
3. **Obsidian-Vault**: standalone metadata-only graph with Canvas and memory status.
4. **task-context.json**: scoped compact JSON for the Arena task.
5. **prepared**, **memory.json**: reusable reviewed artifacts with source
   fingerprints and note prerequisite pins.
6. **MCP-preview.json**: review the local absolute paths before manually
   adding the exact entry to a compatible MCP host. It does not install
   settings or start the host. Do not publish this path-specific preview.

With the optional index, the reviewed server files have four static
declarations across three files. The actual game and model-host
integrations, gameplay and real-world token savings are not tested by
this quickstart. Start with a separate independently reviewed project
when adopting the workflow. See [workspace workflow](../../docs/workspace-bundle.md)
and [memory maintenance](../../docs/workspace-handoff.md).

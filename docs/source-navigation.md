# Reviewed TypeScript, JavaScript and C# source navigation

SimContext can build a deterministic syntax-level declaration index from explicitly reviewed local TypeScript/JavaScript or C# files. This helps a developer find a named declaration and its location without dumping source bodies or scanning an entire project. It is a local CLI and SDK workflow with an optional read-only MCP search capability using explicitly selected precomputed artifacts. The MCP gateway never reads source files.

## Optional parser

The index command uses the official TypeScript compiler parser **5.9.3** (Apache-2.0), already used to build SimContext, as an optional pinned peer dependency. It is dynamically loaded only during index capture. The ordinary installed SDK, MCP server, inventory and index-search commands do not require it. Install it explicitly in the same consuming project as SimContext if not already present:

```sh
npm install --save-dev typescript@5.9.3
```

No automatic installation, download, code execution, module resolution, tsconfig load, compiler program or type checking is performed. Source checkout users who already ran the normal pinned development dependency install have the parser. A missing or different parser version fails with an actionable message. The parser occupies roughly 23 MiB in the tested local installation; it is not shipped in the SimContext archive.

## Reproducible example

The [authored source-navigation fixture](../examples/source-navigation/) maps two small source files to the existing Harbor example resources. After building, run from the repository root (POSIX shell; on Windows supply the exact native canonical project directory instead of the command substitution):

```sh
node dist/cli/index.js --capture-source examples/harbor-project.json "$(cd examples/source-navigation && pwd -P)" examples/source-navigation/source-files.json > reviewed-inventory.json
node dist/cli/index.js --index-source examples/harbor-project.json "$(cd examples/source-navigation && pwd -P)" reviewed-inventory.json > reviewed-index.json
node dist/cli/index.js --search-source examples/harbor-project.json reviewed-inventory.json reviewed-index.json HarborInventory.addItem
```

Use fresh output names; shell redirection can overwrite files even though SimContext reads only the explicitly selected inputs and writes JSON to stdout. The final query should locate `addItem` in reviewed file `inventory-code`, resource `inventory`, at lines 19–24 of `src/inventory.ts`. The query `startJob` finds the JavaScript declaration at lines 2–4 of `src/jobs.js`.

For installed packages substitute the local executable or `simcontext` command; verify the examples/manifest location before running. SDK functions:

- `captureSourceNavigation(snapshot, canonicalRoot, inventory)` returns an index after re-reading only the complete, explicitly reviewed inventory selection, using the same byte hashing, file-size, canonical-path and stability checks as [source inventory](source-inventory.md).
- `searchSourceNavigation(snapshot, inventory, index, query)` compares selected static JSON artifacts in memory. `parseSourceNavigationJson(bytes)` parses bounded UTF-8 JSON. No source reads or TypeScript parser required for search.

## Contract and bounds

All selected files must be complete and match the exact inventory file IDs, resource mapping, paths, byte counts and SHA-256 fingerprints. Capture refuses a different project/snapshot, stale fingerprint, missing file, unsupported extension, invalid UTF-8, or TypeScript parser diagnostics. It supports lower-case extensions `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`. Select only these source files in a TypeScript/JavaScript index. For C#, use a separate homogeneous lower-case `.cs` inventory as described below.

Reviewed fixture files use pinned LF checkout attributes for reproducible test evidence. Real source capture preserves exact bytes: CRLF and LF produce distinct fingerprints and index pins, even if declaration lines match.

The index records project/example, snapshot and inventory IDs, parser version, selected file IDs, corresponding resource IDs, language, byte counts and digests, index identity, and declarations. Supported declarations:
- Named top-level functions, classes, interfaces, type aliases, enums and simple identifier variable declarations.
- Named methods (including private identifier methods), constructors and getters/setters of named top-level classes.
- Syntactic `export` modifier on top-level declarations, not effective public API or semantic visibility. Class members are not labeled as top-level exports.

The declaration start and end are **1-based inclusive lines**, excluding leading trivia/comments. Variable declarations start at their own declarator, not necessarily the statement modifier. Nested declarations, destructuring bindings, namespace/object members, anonymous default declarations, computed/string-literal members, re-export statements and imports are intentionally outside this initial contract. Overloaded named declarations may appear more than once with their own spans. Parser diagnostics are not compiler/type/grammar completeness or semantic resolution.

Limits: 64 files, 1 MiB each, 8 MiB total from the reviewed source inventory; up to 64 indexed declarations per file and 256 total, identifier names up to 120 UTF-16 code units, serialized formatted artifact at most 256 KiB. Capture rejects excess, not silent truncation. Index identity is deterministic over its canonical sorted files and declared metadata.

Search validates complete artifact identity and exact binding to the selected inventory/project/snapshot. It uses Unicode NFC normalization and JavaScript lowercasing (not language-aware case folding or fuzzy transliteration). Query is trimmed, 1–120 UTF-16 code units, no control characters. Exact name or class-qualified name ranks first, prefix next, substring last; ties ordered by selected file ID and line spans. Results include stable file/resource IDs, reviewed relative path, language, symbol kind, optional class container, modifier and inclusive lines. The output counts eligible matches and returned matches. It selects up to 20 whole rows whose compact JSON array is at most 8,192 UTF-8 bytes; `projectedBytes` measures that array, not the response envelope or LLM input. No raw source bodies, comments, literals, import strings or absolute paths are returned. Symbol names and relative paths can still contain sensitive project metadata; review before sharing.

## Optional MCP declaration navigation

After capturing and reviewing both artifacts, launch the selected snapshot with:

```sh
node dist/cli/index.js --manifest examples/harbor-project.json --source-navigation reviewed-inventory.json reviewed-index.json
```

Replace `--manifest` with `--host-config` to print the exact local host command/argument preview. No host settings are written. The optional `search_source_declarations` capability is advertised by `listTools` and `get_project_info` only when both artifacts are loaded and validated. The normal ten-tool list remains unchanged for demo or manifest without navigation. The startup option can be appended after the existing `--handoff <json> [--revision <sha>] [--source-inventory <json>]` options; if a current source-aware handoff inventory is also selected, its ID must equal the navigation inventory ID. A legacy metadata-only handoff can be used independently.

Call the tool with a reviewed symbol query and optional known manifest resource IDs (1–8 distinct IDs), for example:

```json
{"query":"HarborInventory.addItem","resourceIds":["inventory"],"maxResults":4,"maxBytes":2048,"maxTokens":256}
```

The result returns only whole ranked declaration rows. Defaults: 8 rows, 4096 compact JSON-array bytes, 700 `cl100k_base` tokens; supported ranges: 1–20 rows, 128–8192 bytes and 32–2048 tokens. `matched` counts matching rows after resource filtering but before caps, `returned` is the selected count. `projectedBytes` and `exactTokens` measure the same compact JSON matches array, not the response envelope, host tokens or cost. Oversized rows are skipped, never truncated. No file path is accepted as a tool input, nor can the agent expand its approved source selection; unknown resource IDs and extra fields are rejected. Results include reviewed relative paths, declaration names and spans, index/inventory provenance, `verifiedLive:false`, and no code bodies.

Both JSON artifacts are validated and copied into memory exactly at session startup; an invalid, incomplete or mismatched pair fails before serving or preview. The session neither re-reads its source inventory/index nor loads the optional compiler. Refresh artifacts and restart after changes. The official MCP stdio client has been tested with the installed package without the optional parser, not an interactive paid host application.

## Honest provenance

A capture hashes the same guarded bytes passed to the parser and rejects any observed change before returning. The local trusted stable filesystem caveat of source inventory still applies; this is not an adversarial filesystem sandbox. Stored JSON identities detect inconsistency, not malicious artifact authorship. Search reads **only** the explicitly selected precomputed artifacts, hence `verifiedLive:false`. Even a valid pair can be outdated on disk; recapture the inventory and index after reviewed source changes. No Git verification, semantic references, call graph, dependency resolution, complete repository discovery, Unity Editor integration or model token savings are claimed.

Exit 0 for valid capture or search (including a legitimate empty match set), 1 for invalid/unreadable inputs or unavailable parser, 2 for invalid CLI usage. The current installed package tests cover parser absent and explicitly installed; native Godot remains a separate adapter test.

For multiple reviewed modules, [optional workspace declaration federation](workspace-map.md#optional-reviewed-declaration-federation) uses the same pinned inventory/index artifacts, exact per-module provenance and a single global result budget without per-module truncation.


## Optional C# syntax navigation

A separate homogeneous reviewed lower-case `.cs` inventory can be indexed
using the pinned optional **@vscode/tree-sitter-wasm 0.3.1** dependency
(MIT). Install explicitly in the consuming project:

```sh
npm install --save-dev @vscode/tree-sitter-wasm@0.3.1
```

Only capture loads this parser/grammar. It does not run C# code, invoke
.NET/Unity, restore packages, resolve namespaces, or read project
configuration. The implementation verifies the exact package version and
packaged C# grammar SHA-256
`d12d85996c25957b4c1b71e26db2d7cc8a294997b60642e9c2a3b031b2c66dd3`.
No parser is required to search the precomputed reviewed index.

The C# artifact uses `indexVersion:2` and
`parserVersion:"csharp-wasm-0.3.1"`; TS/JS version 1 remains unchanged.
Within a module, use separate homogeneous inventories; mixed C# and TS/JS
files in one index are refused. Distinct reviewed modules can use different
parser versions. Supported named type declarations include classes,
structs, records, interfaces, enums, delegates and nested types, plus
named methods, constructors, properties and fields of named types. The
container is the immediate simple type name, not a resolved namespace or
full semantic type path. The existing `exported` field means explicit
`public` modifier for C# only, not effective visibility. Conditional
declaration syntax, unsupported directives, parser diagnostics, invalid encoding and excess
limits are rejected rather than partially indexed. Method-local symbols,
enum member declarations, generated code, semantic references, and
compiler/Unity behavior are not represented.

The same authored [Unity-format fixture](../examples/unity-reviewed/)
contains two C# source files. Use the reviewed manifest from
`--import-unity`, `source-files.json`, and the canonical fixture directory
with `--capture-source` then `--index-source`. Search
`Movement.ReadWalkSpeed` for the native C# syntax result
`Assets/Scripts/Movement.cs:7–10`. This is static reviewed source
navigation, not a real Unity Editor run.

## Incremental refresh after a reviewed edit

Keep the old manifest, complete inventory and reviewed static index. Review
the new selected metadata and capture a new current inventory. An opt-in
refresh can reuse exact unchanged declaration rows without parsing every file:

```sh
simcontext --refresh-source-index before-manifest.json before-inventory.json before-index.json manifest.json /canonical/project inventory.json new-index.json
```

The command validates the previous snapshot/index/inventory binding and requires
the same project ID and example status. All explicitly selected current bytes
are hashed again with the usual canonical regular-file and stability checks.
Only rows with the same file ID, resource ID, relative path, digest, byte
count, language and supported parser/index contract are reused. Changed,
moved, rebound and added files are parsed; removed files are not included.
No old source directory is needed. A fully unchanged reviewed selection
can refresh without installing the optional parser; at least one file
requiring parsing needs the corresponding pinned optional peer. Any stale,
missing or otherwise invalid selected byte refuses output, including those
scheduled for reuse.

The new index has the same versioned shape, bounds and deterministic identity
as a full capture of the reviewed current inventory. It is written only to
a new JSON filename; the prior artifacts and project are untouched. JSON
stdout reports exact parsed/reused/removed file IDs and checked file count.
Source and installed tests compare complete incremental results to full
TS/JS and C# captures. In an authored 48-file test, one changed file parses
one and reuses 47 while still hashing all 48. That is a local parsing-work
count, not a measured wall-time, model-token or model-quality saving.

Review the prior artifact before reuse; its hashes establish internal
consistency, not authenticity. Declaration semantics are syntax-only, and
a future parser/extraction contract change must invalidate incompatible
prior indexes. This command is local-only; MCP never refreshes or reads
source files itself.

SDK: `refreshSourceNavigation(beforeSnapshot, beforeInventory, beforeIndex,
currentSnapshot, root, currentInventory)` returns `{index, report}`.

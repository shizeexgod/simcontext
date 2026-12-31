# Reviewed local source fingerprints

A metadata-only manifest can stay unchanged when a selected file's code changes. This explicit local inventory workflow hashes only the files the developer has reviewed and mapped to known resource IDs, then compares those byte fingerprints between reviewed versions. It can be used independently or explicitly linked to [source-aware reviewed handoff freshness](handoff.md#optional-source-aware-review). It does not give an MCP tool filesystem access.

## Try the authored Unity-format fixture

After building the SDK, select a new output name and a canonical project directory. Use a UTF-8 shell; the redirections are shell operations and can overwrite existing files, while SimContext itself writes only stdout.

```sh
node dist/cli/index.js --import-unity examples/unity-reviewed/reviewed-export.json > reviewed-context.json
node dist/cli/index.js --capture-source reviewed-context.json examples/unity-reviewed examples/unity-reviewed/source-files.json > reviewed-source-inventory.json
node dist/cli/index.js --check-source reviewed-context.json examples/unity-reviewed examples/unity-reviewed/source-files.json reviewed-source-inventory.json
```

When the checkout path uses an alias (for example a symlinked parent or noncanonical case), use the actual canonical project root path instead. To obtain the operating system's native canonical spelling locally, use Node's `fs.realpathSync.native` on the explicitly chosen directory; the inventory checks against native realpath and does not silently accept path aliases. The [source selection](../examples/unity-reviewed/source-files.json) points only to the two original hand-authored C# fixture scripts. Tests edit Movement's method body in a temporary copy and verify the content fingerprint changes while the Unity-format metadata snapshot stays identical. No Unity Editor execution or compilation is involved.

## Explicit selection v1

Use JSON with `sourceFilesVersion: 1`, matching `project: {id, example}`, optional exact `snapshotId` pin, and 1–64 entries `{id, resourceId, path}`.

- File `id` is a unique, stable reviewer-assigned identifier (not derived from the path). Its `resourceId` must exist in the selected manifest.
- `path` is a canonical relative file path using forward slash separators, at most 240 characters. Provide only specifically reviewed source files within the chosen project directory; never point at an entire filesystem root. Traversal components, absolute paths, Windows device/path syntax, reserved names, ambiguous case/Unicode collisions and repeated identities are refused rather than normalized or searched.
- The selected root and its listed paths must be canonical regular local filesystem objects. Every path segment is checked; symlinks/junctions, nonregular files, hard-linked file aliases and alternate/case-mismatched paths are refused. A path that does not exist is explicitly reported missing. No recursive scan or directory listing discovers files.
- Reads are bounded to 1 MiB per file and 8 MiB combined. Each selected file is checked before/after hashing, and path identity/metadata are rechecked on the explicit list before completion. Observed concurrent changes or limit violations abort without an inventory. No file is written or executed.

This is intentionally for a **stable, trusted local filesystem** selected by the project owner. It is not an operating-system security sandbox or a guarantee against hostile concurrent filesystem mutations. Stop concurrent editing during capture, do not use untrusted directories, and use ordinary permission/isolation controls locally.

## Capture and compare

Capture emits an inventory with project/snapshot identity, stable file IDs, resource IDs, relative paths, file states, byte lengths and SHA-256 byte digests. Its deterministic `inventoryId` hashes the canonical inventory metadata (entries sorted by ID). Reordering the explicit list does not change the ID. A complete capture exits 0; missing files produce `complete: false`, null byte/digest fields and exit 2, and cannot be used as a valid baseline. Invalid input, aliases, nonregular files, changing paths or exceeded limits fail with exit 1 and no inventory.

Check requires a complete valid same-project baseline inventory (including its recomputed identity) and an explicitly reviewed **current** file list. It emits before/after metadata, affected resource IDs and per-file status:

- `unchanged`: path, resource mapping, bytes and hash agree.
- `changed`: content or resource mapping changed.
- `moved` / `moved-and-changed`: the reviewer explicitly selected a new path for the same stable file ID; the latter also changed its content or resource mapping. This is not automatic file/rename discovery.
- `missing`: currently selected file absent. Leaving the old path alone after a physical rename results in missing, not a guessed move.
- `added` / `removed`: ID added to or removed from the reviewed selection (removed does not prove deletion from disk).

`changedFields` reports path/resourceId/content differences without source text. Check exits 0 only if all selected file identities and byte fingerprints are unchanged and current inventory is complete; changes/missing entries exit 2 with a report. Invalid/unreadable inputs or baseline mismatch exit 1 without a report. Incorrect CLI syntax exits 2 with usage.

Metadata snapshot changes are reported separately as `metadataSnapshotChanged`; `allUnchanged` means this specific reviewed source selection, not the entire project's metadata or source. Use graph diff, metadata handoff and quality gates separately. A content-only edit can invalidate an old code handoff even when metadata stays identical, so opt into reviewed source-aware handoff checks using the complete captured artifacts. The MCP server does not read source files and does not refresh inventories automatically.

SDK: `captureSourceInventory(snapshot, root, reviewedFiles)`, `checkSourceInventory(snapshot, root, reviewedFiles, baseline)` and `parseSourceInventoryJson(bytes)`. Capture/check are async local I/O operations intended only for explicitly approved paths; no host or model is called.

## What the report does not establish

Neither source contents nor absolute paths are returned or logged by the CLI; relative paths, lengths and content digests are still project metadata. Do not select credentials/private code or share inventories without reviewing them. Hashes are not encryption, proof of authorization, semantic code analysis, proof of current Git revision, signatures or evidence that an unlisted file is unchanged. A saved artifact must be trusted by the reviewer; recomputing its identity detects accidental inconsistency, not malicious authorship. No automatic scanning, code execution, memory refresh or source access through the MCP gateway is provided.

For complete reviewed TS/JS selections, the local [source navigation workflow](source-navigation.md) can index declared symbols and line spans using the exact guarded bytes verified against the captured inventory. It does not expose file access through MCP.

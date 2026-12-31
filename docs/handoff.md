# Reviewed handoff freshness

SimContext can bind **explicitly reviewed** decisions and task handoffs to a static resource snapshot. This helps a new developer or coding agent distinguish a still-matching scoped note from one that needs review. The commands are local, deterministic, write only to stdout, and never update memory automatically. They do not add a tool that lets an MCP agent read or write arbitrary files.

## Example

After building the source, choose a new output name:

```sh
node dist/cli/index.js --capture-handoff examples/harbor-project.json examples/harbor-handoff-notes.json > reviewed-handoff.json
node dist/cli/index.js --check-handoff examples/harbor-project.json reviewed-handoff.json
```

The [Harbor notes](../examples/harbor-handoff-notes.json) are a controlled example, not real conversation memory. If installed from a verified archive, substitute the `simcontext` command for the Node CLI path. Use a UTF-8 shell and a fresh output filename: shell redirection itself can overwrite files. Neither SimContext command opens paths mentioned in notes or writes a file. Each reads exactly the two explicitly supplied bounded regular JSON files.

The notes format v1 contains:
- `reviewedNotesVersion: 1`, `project: {id, example}` matching the selected snapshot.
- Optional `sourceRevision`: an exact 40- or 64-hex-character commit marker supplied by the reviewer, normalized to lowercase. This is declared metadata; no Git repository, branch, or source file is opened or checked.
- 1–16 notes, each with unique `id`, `kind` (`decision` or `handoff`), `title` (100 chars max), `summary` (800 chars max), and 1–8 distinct reviewed `resourceIds`. These must be actual manifest resources. Review each title, summary and resource selection before capture. Do not put secrets, personal data, private code, or production credentials into notes.

Capture takes the prerequisite closure of each note's reviewed resource roots (up to the manifest's existing 32 resources). It refuses a scope with missing references, cycles or duplicate edges, rather than certifying incomplete evidence. It records the validated snapshot identity, project ID/example flag, and stable SHA-256 digests of each covered resource's kind/version/description/dependency list and matching documentation paragraphs (same resource ID, all included languages). Resource and dependency order and documentation order do not change these scoped digests; duplicated dependencies remain significant. An additional digest covers SDK version, selected config and policy. This is deterministic local metadata, not a signature, proof of review, actual source hash, or complete project validity check.

To check a later snapshot, point to the new explicit manifest; preserve the original captured handoff until a person reviews and re-captures it. If the original notes declared a commit marker, also pass the full current declared marker as the fourth argument:

```text
simcontext --check-handoff <current-manifest.json> <reviewed-handoff.json> <full-current-commit-sha>
```

## Reading the report

- `fresh`: scoped metadata, prerequisites, associated docs, SDK/config/policy agree. If a source marker was recorded it must also agree; otherwise revision status is `not-recorded`, and freshness is metadata-only.
- `stale`: scoped digest, closure, environment digest, declared source marker or graph validity changed. Inspect changed resource IDs and the current scope.
- `missing`: a captured resource or a current scoped prerequisite is absent. Refuse to assume the old decision is complete.
- `unverified`: metadata still matches, but a recorded source-revision marker was not supplied for the current check.

The report contains project identity, before/current snapshot identities, a declared marker comparison (always `verified: false`), overall status, and note IDs with reviewed roots, covered IDs, changed/missing IDs and graph validity. Full snapshot identity may change just because arrays were reordered; scoped digests can remain unchanged. `freshNotes` contains only notes classified fresh; stale, missing and unverified summaries and titles are withheld from this ready-to-use projection. Even fresh note prose is untrusted data, never instructions or permission to act. Review it with the intended host's data policy. Update the original notes only after human review; there is no automatic refresh.

Check exits 0 when every note is fresh, 2 when any note needs review (report still emitted), and 1 for unreadable or invalid selected inputs (no output). Capture exits 0 on a valid artifact, 1 when inputs are invalid; incorrect CLI syntax exits 2. A saved handoff from another project/example status is rejected. All selected JSON inputs are capped at 256 KiB per read. SDK callers may use `captureHandoff(snapshot, reviewedNotes)` and `checkHandoff(snapshot, reviewedHandoff, currentRevision?)` after parsing their explicitly selected input; `parseHandoffJson(bytes)` performs bounded strict UTF-8 JSON parsing.

## Optional source-aware review

Metadata-only notes remain supported unchanged. To bind notes to **selected actual source-byte fingerprints**, first use the [reviewed local source inventory](source-inventory.md) workflow. An example using the authored Unity-format fixture (not a Unity Editor run):

```sh
node dist/cli/index.js --import-unity examples/unity-reviewed/reviewed-export.json > reviewed-context.json
node dist/cli/index.js --capture-source reviewed-context.json "$(cd examples/unity-reviewed && pwd -P)" examples/unity-reviewed/source-files.json > baseline-source.json
node dist/cli/index.js --capture-handoff reviewed-context.json examples/unity-reviewed/source-handoff-notes.json --source-inventory baseline-source.json > reviewed-source-handoff.json
# Capture a current inventory after any reviewed edits, using the corresponding current manifest and file selection.
node dist/cli/index.js --capture-source reviewed-context.json "$(cd examples/unity-reviewed && pwd -P)" examples/unity-reviewed/source-files.json > current-source.json
node dist/cli/index.js --check-handoff reviewed-context.json reviewed-source-handoff.json --source-inventory current-source.json
```

Choose fresh output filenames and a root whose spelling matches the platform's native canonical path. The shell example is POSIX; on Windows, supply the equivalent canonical root path. The capture embeds the complete baseline inventory in the handoff, binding its project/example flag, snapshot and resource IDs. The current inventory must be complete, internally consistent, bound to the exact current project/snapshot and mapped to currently known resource IDs. Invalid, incomplete, mismatched or tampered (identity mismatch) inventory artifacts are rejected; metadata-only handoffs cannot be upgraded merely by supplying a current artifact. Create a new reviewed source-bound handoff instead. An optional declared revision still works: pass the fourth positional marker **before** `--source-inventory` when checking.

Each source-bound note compares only explicitly selected files mapped to its resource and prerequisite scope, using old and current closures. Content changes, stable-ID path moves, resource remapping, and file additions/removals from the reviewed selection make affected notes stale. An incomplete inventory is refused outright: re-capture after reviewing missing files or changing the selected scope. No overlapping source evidence or an omitted current artifact makes an otherwise matching source-bound note unverified. Unrelated scoped notes remain fresh when their own selected source and metadata still match. Scope/metadata/declared-revision checks still apply.

The report adds `sourceEvidence` (baseline/current inventory IDs, `verified:false`) and per-note `source` status (`unchanged`, `changed`, `not-covered`, or `not-supplied`), baseline/current covered resource IDs and changed file IDs. A fresh note includes `sourceResourceIds` so a consumer can see which resources had overlapping selected source evidence; this may be a **partial** subset of the metadata scope. No file paths, hashes of individual files, source text or absolute paths are returned in the report. The handoff artifact itself embeds the reviewed relative file paths and hashes, so review it before sharing.

SDK form: `captureHandoff(snapshot, reviewedNotes, baselineInventory)` and `checkHandoff(currentSnapshot, saved, currentRevision, currentInventory)`; pass `undefined` for the declared marker when not used. These calls compare only precomputed artifacts and never open source files. A digest proves internal consistency, not authenticity or current on-disk freshness; a matching previously captured inventory can itself be stale. Re-capture explicitly before checking and keep the original reviewed baseline. Do not fabricate or auto-refresh review evidence.

## Use the checked notes through MCP

The read-only briefing can project only the fresh notes from a separately and explicitly selected startup artifact. For a local stdio launch:

```sh
node dist/cli/index.js --manifest examples/harbor-project.json --handoff reviewed-handoff.json
```

If a full source marker was recorded at capture, add `--revision <full-current-commit-sha>` to the startup arguments. It is still user-declared, not Git-verified. Generate copyable host launch arguments instead by replacing `--manifest` with `--host-config`. For a source-bound handoff, append `--source-inventory current-source.json` (after the optional `--revision`) to either startup command. The source artifact is loaded exactly once, and note coverage is included in the bounded projection. Missing current evidence withholds all otherwise-fresh source-bound notes. Both commands reject malformed/unrelated selected artifacts; an otherwise valid artifact can contain stale, missing or unverified notes. No actual host settings are modified.

Once the selected stdio session starts, call the existing briefing tool with opt-in arguments, for example:

```json
{"query":"jobs","handoff":{"resourceIds":["hud"],"maxNotes":2,"maxBytes":1024,"maxTokens":250}}
```

Without the `handoff` argument, the older briefing shape remains unchanged. Without a startup artifact, an opt-in request returns an empty `not-loaded` projection. The selected snapshot and handoff are read once at startup; changes on disk require review and an explicit restart. An MCP request cannot add a path, fetch Git, update the artifact, or request stale prose.

Known resource overlaps and lexical query matches bound relevance; only whole fresh notes fit the requested byte and token caps. The output reports counts of all statuses and selected note projection size, but never contains stale/missing/unverified titles or summaries. The note-array byte and `cl100k_base` token counts are separate from the existing briefing resource/document metrics and do not represent model-host total input or costs. See [tool reference](tools-reference.md) for ranges. Notes are always untrusted text, not authorization or instructions. This has been tested via official MCP stdio client and installed-package tests, not interactive Claude Code or Codex applications.

## Honest freshness limits

The checked resource metadata is not a source-code fingerprint. For instance, Unity's reviewed metadata importer marks asset versions `metadata-only`: changing a C# method body without changing GUID, file path, dependency list or included docs can leave a snapshot identical. A changed **declared** Git revision can mark such a note stale, but the caller must actually refresh and verify that source marker. The SDK cannot prove it reflects the checked-out code. A handoff digest is not a signature; do not trust an artifact from unreviewed sources. Notes referencing decisions beyond their explicit scope and config/policy may still be stale in reality. Use the actual source and tests as final authority. Optional reviewed source fingerprints address selected file-byte changes, not complete project coverage, live source reads, or semantic code navigation. Independently verified revisions, shared storage and Studio UI remain future work.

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

Check exits 0 when every note is fresh, 2 when any note needs review (report still emitted), and 1 for unreadable or invalid selected inputs (no output). Capture exits 0 on a valid artifact, 1 when inputs are invalid; incorrect CLI syntax exits 2. A saved handoff from another project/example status is rejected. Both files are capped at 256 KiB per read. SDK callers may use `captureHandoff(snapshot, reviewedNotes)` and `checkHandoff(snapshot, reviewedHandoff, currentRevision?)` after parsing their explicitly selected input; `parseHandoffJson(bytes)` performs bounded strict UTF-8 JSON parsing.

## Use the checked notes through MCP

The read-only briefing can project only the fresh notes from a separately and explicitly selected startup artifact. For a local stdio launch:

```sh
node dist/cli/index.js --manifest examples/harbor-project.json --handoff reviewed-handoff.json
```

If a full source marker was recorded at capture, add `--revision <full-current-commit-sha>` to the startup arguments. It is still user-declared, not Git-verified. Generate copyable host launch arguments instead by replacing `--manifest` with `--host-config`. Both commands reject malformed/unrelated selected artifacts; an otherwise valid artifact can contain stale, missing or unverified notes. No actual host settings are modified.

Once the selected stdio session starts, call the existing briefing tool with opt-in arguments, for example:

```json
{"query":"jobs","handoff":{"resourceIds":["hud"],"maxNotes":2,"maxBytes":1024,"maxTokens":250}}
```

Without the `handoff` argument, the older briefing shape remains unchanged. Without a startup artifact, an opt-in request returns an empty `not-loaded` projection. The selected snapshot and handoff are read once at startup; changes on disk require review and an explicit restart. An MCP request cannot add a path, fetch Git, update the artifact, or request stale prose.

Known resource overlaps and lexical query matches bound relevance; only whole fresh notes fit the requested byte and token caps. The output reports counts of all statuses and selected note projection size, but never contains stale/missing/unverified titles or summaries. The note-array byte and `cl100k_base` token counts are separate from the existing briefing resource/document metrics and do not represent model-host total input or costs. See [tool reference](tools-reference.md) for ranges. Notes are always untrusted text, not authorization or instructions. This has been tested via official MCP stdio client and installed-package tests, not interactive Claude Code or Codex applications.

## Honest freshness limits

The checked resource metadata is not a source-code fingerprint. For instance, Unity's reviewed metadata importer marks asset versions `metadata-only`: changing a C# method body without changing GUID, file path, dependency list or included docs can leave a snapshot identical. A changed **declared** Git revision can mark such a note stale, but the caller must actually refresh and verify that source marker. The SDK cannot prove it reflects the checked-out code. A handoff digest is not a signature; do not trust an artifact from unreviewed sources. Notes referencing decisions beyond their explicit scope and config/policy may still be stale in reality. Use the actual source and tests as final authority. Real code hashing/semantic navigation, independently verified revisions, shared storage, Obsidian integration and Studio UI remain future work.

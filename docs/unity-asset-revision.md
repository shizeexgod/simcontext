# Unity asset and .meta freshness

The portable Unity manifest records selected GUIDs, paths, types and direct
dependencies, not file-content revisions. An asset body or importer setting
can change while every declared dependency remains the same. SimContext now
has a separate explicit byte-fingerprint artifact for **reviewed local
Assets/** files and their adjacent .meta files.

This is a bounded local check, not Unity import, live freshness, automatic
watching, C# semantic analysis, or a complete project graph.

## Capture a baseline and check before using agent context

Install the explicit optional YAML peer `yaml@2.8.3` alongside SimContext to
validate each .meta GUID. Use a canonical reviewed project root and an
existing reviewed export (for example, the output of the static text capture
or extracted Editor capture); choose a new local JSON filename.

```sh
simcontext --capture-unity-asset-revision /canonical/unity/project reviewed-export.json > asset-revision.json
simcontext --check-unity-asset-revision /canonical/unity/project reviewed-export.json asset-revision.json
```

For a fresh capture after a deliberate metadata or file change, review the
metadata again, check the old baseline with the current reviewed export, then
capture under a new filename. Do not automatically roll forward a baseline
until the changes are reviewed.

- Captures exact bytes (including line endings) for each selected asset and
  meta file. No new directory or file is discovered; the body is streamed to
  a hash without parsing or storing it, and only .meta bytes are inspected for
  existing GUID equality. Up to 32 assets / 64 regular files, 1 MiB per file,
  8 MiB total. The existing canonical-root, no-symlink/no-hardlink, bounded
  hash and repeat-stat checks apply.
- Local binary assets are supported within those limits, without decoding.
  Missing, malformed or duplicate ambiguous .meta GUID contents and GUID
  mismatches refuse a complete capture. `Packages/` and direct meta-file
  selections are rejected; package asset identity may stay in the portable
  metadata but is not claimed as local byte evidence. No files outside the
  explicit safe scope are read.
- The returned artifact contains reviewed metadata plus stable GUID-derived
  file IDs, SHA-256 digests, sizes and identity pin. No source/asset/meta
  contents are copied. The reviewed export may already contain approved
  documentation; review it and the paths before any external sharing.
- Check uses the same project ID/example flag, verifies the frozen baseline
  identity and exact file mappings, and examines current explicitly
  selected paths only. It reports moved-with-same-GUID, bytes changed in
  asset or meta, added/removed from selection, file missing, or meta identity
  invalid. Removal from selection is **not** proof of disk deletion; it never
  searches for missing GUIDs in unreviewed directories.
- Metadata snapshot drift and byte drift are separate. Impact follows
  the old and new **declared selected** dependency graph, including
  downstream assets even when only a file digest changed. Missing edges and
  graph validity remain explicit. No claim of Unity compiler/runtime impact
  or unselected-project coverage.
- Exit 0 on unchanged complete current selected files and unchanged
  metadata snapshot; exit 2 on byte/selection/identity/metadata drift, with
  report; exit 1 on invalid baseline, invalid input or unsafe file read.
  `allFresh:true` means only the explicit bytes and metadata are unchanged;
  a partial declared graph can still have `afterValid:false`. Apply
  `--check-manifest` separately for graph/configuration gating. A file can
  change after any finite check; rerun before relying on it.

## Independent real Mirror slice proof (no Unity runtime)

Using the exact four public MIT Mirror blobs and license from
[the pinned provenance](../examples/unity-reviewed/mirror-basic-provenance.json),
the local CLI captured the [portable baseline](../examples/unity-reviewed/mirror-basic-asset-revision.json)
with four regular file fingerprints:
`sha256:55b40a557a4b29aed4d8ae9a236590365f67d80cbe1e5fbf55cd867be763f861`.

The initial check was fresh with two intentionally unselected referenced GUIDs.
In a separate disposable copy, appending one newline to Player.cs caused
exit 2, marked its asset bytes changed while the metadata snapshot ID stayed
the same, and identified the Player prefab as affected. The two missing
external GUIDs stayed present in the report; no engine/editor or third-party
game server was run. Source/asset bodies are not distributed. The bundled
portable baseline cannot prove freshness when the original reviewed files are
absent; the tests explicitly verify that it reports missing files in that case.

Reproduce with an independently verified copy of the four source blobs:
```sh
simcontext --check-unity-asset-revision /canonical/mirror-slice examples/unity-reviewed/mirror-basic-candidate.json examples/unity-reviewed/mirror-basic-asset-revision.json
```
Match Git blob hashes first. Do not change the original project; make a
disposable source copy for the byte-drift experiment.

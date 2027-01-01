# Reviewed context quality gate

`--evaluate-context` checks the existing adaptive context selector against independently reviewed, known-answer cases. It gives a project a repeatable CI acceptance gate: correct resource/document selection, complete prerequisite recall, explicit decoys excluded, and bounded local projection. It does not run a model, contact a host, read project source, discover files or change anything.

## Try the approved examples

Build first with `npm ci --ignore-scripts && npm run build`. From the checkout:

```sh
node dist/cli/index.js --evaluate-context examples/context-evaluation/godot-native-context.json examples/context-evaluation/godot-cases.json --text
node dist/cli/index.js --import-unity examples/unity-reviewed/reviewed-export.json > reviewed-unity-context.json
node dist/cli/index.js --evaluate-context reviewed-unity-context.json examples/context-evaluation/unity-cases.json
```

Use a new UTF-8 output filename for the shell redirection; the evaluation itself only prints to stdout. With an installed verified archive, use the `simcontext` CLI and explicit paths to the included fixtures. The portable Godot example is an actual metadata export of an authored local scene through installed Godot 4.8; the optional native Godot test runs the engine again and verifies correct positive/negative gate outcomes. The Unity cases test the portable reviewed Unity-format importer, not Unity Editor execution. See [fixture provenance](../examples/context-evaluation/README.md).

## Reviewed case format

Use a bounded JSON suite, version 1, with a unique `suiteId`, matching `project: {id, example}`, optional exact `snapshotId` (pin if desired), and 1–24 cases.

Each case has:
- Unique `id`; `request` follows the current `get_adaptive_context` input contract (query, optional language, ranking method and resource/doc/byte limits).
- `maxProjectionTokens`: explicit integer ceiling (1–32,000) for the exact measured local projection. This is a gate, not a selector token-truncation setting. The selector uses its normal resource/doc/byte limits; an otherwise-correct selection can fail this additional token ceiling.
- `expected.resources`: independently known roots that must appear, at most 16.
- `expected.prerequisites`: complete independently known transitive prerequisite IDs of those roots, excluding roots themselves, at most 32. These are checked against both the selected projection and the current declared graph. Added/removed dependencies are reported as ground-truth drift even if all original IDs happen to be retrieved. Review the changed graph and update the answers explicitly if intended.
- `expected.documentation`: up to 12 required document keys, each `{id, language}`. A document's other language variant does not count as a match.
- Optional `expected.excludedResources` and `expected.excludedDocumentation`: explicit decoys (up to 32 each) that must not appear. Other unlisted selections are not automatically treated as false positives.

At least one required root or doc is mandatory for each case. Empty expectations, duplicate IDs, contradictory required/excluded items and malformed inputs are rejected, not treated as passes. A missing expected item in a newer snapshot is a failing case, not silently dropped. Keep answers separate from selector output; review against source metadata or engine evidence before intentionally changing the suite. Do not put secrets, private code or raw logs in a query or shared case file.

## Reports and CI

Exit 0: every case passed. Exit 2: at least one case failed (report is still emitted); invalid CLI syntax also exits 2 with usage. Exit 1: invalid/unreadable inputs, wrong project or mismatched optional snapshot pin, no report. Use JSON stdout for automation or append `--text` for a concise human-readable summary. No output paths are opened.

JSON report includes:
- Project/example, snapshot ID, and a SHA-256 digest of the parsed reviewed suite (including defaults, queries and array order) for repeatability.
- Per-case pass/fail and stable issue codes for resource/prerequisite/doc recall, prerequisite ground-truth drift, invalid required scope, explicitly excluded selections and projection budget.
- Separate recall counts and missing IDs for roots, prerequisite IDs and document language/IDs. Recall is null when that category has no expectations, rather than a fabricated success rate. The selected IDs and document keys are reported without returning queries, descriptions or excerpts.
- Exact selected projection bytes and `cl100k_base` tokens, plus the full same-shape unfiltered resource/document projection counts for comparison. This is not total host context, API bill, latency, model answer quality or evidence of real-world savings. Excluded-item checks apply only to explicitly labelled negatives; the gate does not claim full precision or semantic retrieval quality.
- Current whole-graph validity as information; each required root scope must be valid to pass. Use `--check-manifest` separately for whole-project graph and configuration validation.

The existing `npm test` and installed-package smoke suite run the fixture acceptance and negative cases. For your own project, choose reviewed fixture(s), author independent case suites and call `--evaluate-context` from CI before approving context/index changes. Use the SDK `evaluateContext(snapshot, reviewedCases)` and `formatContextEvaluation(report)` for custom automation; they perform no I/O. This is an initial local known-answer gate, not a replacement for actual host/model comparisons and held-out developer-task correctness evaluation.

## Compare two reviewed revisions

`--compare-context` evaluates one baseline and one candidate manifest against **exactly the same reviewed suite**. Use it when an asset export or context manifest changes; it does not determine Git commits, read code or choose updated expectations automatically.

```sh
simcontext --compare-context baseline-context.json candidate-context.json reviewed-cases.json
simcontext --compare-context baseline-context.json candidate-context.json reviewed-cases.json --text
```

Both manifests must match the suite project and example status. If the optional suite `snapshotId` is present, it must match **both**; omit the pin when comparing different snapshot identities. The report preserves each evaluated snapshot ID and the common suite digest.

For every case the comparator retains baseline and candidate recall, issues, exclusions, required scope and exact projection metrics. Its transition is `passed`, `regressed` (previously passed, now failing), `recovered`, or `failing` (failed both times). Newly introduced issue codes, missing required IDs, selected forbidden IDs and new prerequisite-ground-truth drift are separately reported as new failure evidence even for an already-failing case. Exact signed byte/token deltas are candidate minus baseline for the same projection shape, including full-projection deltas. Size growth **within a passing budget** is not inherently a quality regression, and a smaller projection cannot excuse a failed answer.

Exit 0 requires that every candidate case independently passes and no new failure evidence is present. An unchanged failing baseline/candidate pair still exits 2; a repaired passing candidate exits 0. Exit 1 means invalid/unreadable inputs or mismatch (no report); invalid CLI syntax exits 2 with usage. JSON stdout is suitable for CI; `--text` summarizes transitions and signed deltas. The API is `compareContextEvaluations(baseline, candidate, reviewedCases)` and `formatContextComparison(report)`.

## Discriminative Unity fixture controls

The original reviewed Unity fixture has five resources: two equally placed scene roots Arena and Training share three prerequisites (Player prefab, ArenaSpawner script, Movement script). The full-resource Arena case is intentionally a graph-completeness check, **not** proof of ranking relevance.

For the paired checks, use `maxResources: 4` so only one scene and its full three-item closure can fit. For both keyword-overlap and TF-IDF-lite, an Arena query must retrieve Arena and the closure but exclude Training, while a Training query must retrieve Training and the same closure but exclude Arena. The reviewed labels come from the authored fixture paths and GUID references, not from observed ranking output. Tests swap only the query while keeping the original expectations, method and limits; each must fail root recall and the forbidden-selection check. An unrelated query also cannot pass both opposite expectations under this budget. These are deliberately small, reproducible lexical controls; they are not held-out real-project, interactive model, or host-token quality evidence.

## Real-use comparison protocol

The separate [paired host evaluation](host-evaluation.md) freezes identical read-only prompts, exact context artifact pins, independent answer keys and run order, then scores manually supplied host observations. It does not invoke a model or certify actual usage.

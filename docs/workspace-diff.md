# Compare reviewed workspace revisions

Save two separate [reviewed workspace bundles](workspace-bundle.md) after reviewing each revision:

```sh
simcontext --diff-workspace-bundles before.bundle.json after.bundle.json
```

The command reads only those two bounded JSON files. It outputs a deterministic JSON report that helps narrow a developer's review:

- Added/removed module IDs and qualified resources; common resource metadata field names that changed. Same named resources in separate modules remain distinct.
- Changed composed graph edges (including dependency instance multiplicity), plus separately counted declared cross-module links. Cross-links from a missing consumer can exist in a faulty plan without a composed edge, hence the separate counts.
- Changed snapshot pins and per-module documentation change counts, project/config/policy field names. No description, documentation excerpt, config value, source text, hash of an individual source file or machine path is included.
- Scope-specific source evidence for common qualified resources: `changed` / `matching-selected` if the same selected file IDs exist on both sides; `coverage-changed` if selections differ; `uncovered-before`, `uncovered-after` or `uncovered-both` if a side lacks evidence. Matching selected file IDs are compared by captured digest, size and reviewed relative location; file paths are not output. This is evidence only for those reviewed files, not an assertion that all code or the repository is unchanged. Coverage change alone is not proof of a source edit. Known changes to overlapping selected file IDs are counted even if coverage also changed.
- Exact root and aggregate dependent counts per valid graph side. Roots are existing qualified resources added/removed, changed metadata, consumers of modified dependency edges/links, or resources with a known selected-file content/location change. Nonexistent consumers remain graph diagnostics, not impact roots. Each side reports its present roots and affected resources excluding roots; direct dependents of any root take precedence over transitively-only affected resources. If a graph is invalid, impact for that side is `null`, not guessed. Documentation/config/policy changes have no resource-level dependency binding and are reported at module level rather than inventing impact.

Both bundles must share the same workspace identity and example status. A shared module ID must retain the same project ID; explicitly add/remove module IDs instead of reusing an ID for another project. Existing pins, limits and consistency IDs must validate. New snapshot pins can differ even if graph metadata did not change, and a method-body edit can change source evidence while both graph plans are identical.

Each bounded list includes an exact count, up to 24 complete rows and an explicit truncation flag; the report has a 128 KiB encoded cap. The graph summary, module rows and source status groups are exact for the selected artifacts. Exit 0 means both reviewed graphs are valid, **not** that there were no changes; 2 means a structurally accepted graph is invalid (report emitted), 1 means invalid input/identity/size (no report). Nothing is written.

SDK: `compareWorkspaceBundles(beforeBytes, afterBytes)` validates both bundles and returns the same report. No MCP runtime source reads, Git/authenticity verification, dependency discovery, automatic refresh, source access or model-backed token-savings claims. Compare newly reviewed snapshots when files change.

## Agent-facing revision briefing

A portable workspace MCP session can optionally start with **one explicit reviewed baseline bundle**:

```sh
simcontext --workspace-bundle-host-config after.bundle.json --baseline before.bundle.json
simcontext --workspace-bundle after.bundle.json --baseline before.bundle.json
```

Generate and review the local host-config preview, then use it as a stdio server entry. Both artifacts are selected at startup, validated against the same workspace and module project identities, and compared once. No tool can select another baseline/filename or reload the comparison. The original workspace and single-manifest sessions behave as before when this optional startup flag is absent.

`get_workspace_revision_brief` is advertised only with a validated baseline. Optional `category` distinguishes:

- `roots`: known changed qualified resources across the reviewed revisions.
- `after-impact` / `before-impact`: aggregate dependent rows excluding roots on that graph side, direct takes precedence over transitive-only. Invalid graph side has `null` impact, never an estimate.
- `source`: reviewed evidence for common selected resources, including changed, matching selected files, changed coverage and missing coverage in either/both revisions.
- `all` (default): roots, current impact, previous impact, then source evidence. Its count is the sum of category row counts, not a count of distinct resource IDs across categories. A resource may occur once per category/side.

Every output includes exact bundle/plan pins, graph validity, resource and root totals, per-side impact counts (or null), source coverage status totals and static `verifiedLive:false`. The CLI comparison itself samples at most 24 complete rows per category/subgroup; `matchedRows` refers to the **full** selected category count, `availableSampleRows` to this comparison's available sample, and `comparisonTruncated` flags any omitted rows. The further MCP projection has `budgetTruncated`, `returnedRows` and overall `truncated`. The usual `maxRows`, `maxBytes` and `maxTokens` bound the exact JSON row projection (not the fixed report metadata or model context); bytes and `cl100k_base` token estimates are measured from returned rows only. Use a specific category to focus the bounded result. See the separate CLI comparison for diagnostics. No paths, source code, config/document text, live refresh or model-backed savings claim.


## Compare complete reviewed file evidence (including non-code assets)

The default portable bundle comparison intentionally covers only declaration
inventories embedded in the bundles. If the two preparation outputs also
contain complete module inventories, supply both sides explicitly:

```sh
simcontext --diff-workspace-bundles before/workspace.bundle.json after/workspace.bundle.json --before-inventory logic before/module-logic.inventory.json --before-inventory world before/module-world.inventory.json --after-inventory logic after/module-logic.inventory.json --after-inventory world after/module-world.inventory.json
```

Provide exactly one complete inventory per module on each side, including
all reviewed resource IDs; a module added or removed between revisions must
be represented on its own side. Each inventory must match its particular
snapshot and any embedded declaration subset by file path, resource,
size and digest. This is a comparison of two saved pieces of evidence:
it does not open any source roots or establish present-day freshness.

The same report now includes the optional `inventoryEvidence` section with
exact per-module inventory IDs/file counts. The source status counts cover
all common reviewed resources rather than only indexed files. Known matched
file content/location changes are counted as before. A changed reviewed file
selection is deliberately **not** counted as a known byte change; the separate
`selectionReviewRoots` flags those resources for review, and the two prior
reviewed graphs conservatively propagate their impact. An unchanged bundle ID
can still have meaningful non-indexed file changes. No paths, raw source
fingerprints, or source text are emitted. The SDK accepts the same optional
`{beforeInventories, afterInventories}` lists of moduleId/inventory pairs.
The existing MCP revision briefing compares the portable bundle's embedded
selection by default. The guarded session can explicitly opt into the complete
comparison below.


### Guarded MCP: opt in to full revision evidence

The same complete comparison can be exposed as bounded agent context, without
adding a new tool or allowing filesystem access. Generate the startup preview:

```sh
simcontext --guarded-workspace-bundle-host-config after/workspace.bundle.json --baseline before/workspace.bundle.json --baseline-inventory logic before/module-logic.inventory.json --baseline-inventory world before/module-world.inventory.json --task-scope logic /canonical/logic after/module-logic.inventory.json world /canonical/world after/module-world.inventory.json
```

Historical inventory paths are explicit, bounded and must describe **every**
baseline module. Current inventories already belong to the required guard,
which checks all selected current bytes and full reviewed resource coverage
before the preview or actual MCP startup succeeds. Partial coverage and a
baseline-inventory option without a baseline are refused. Historical source
roots are never opened; these artifacts are trusted reviewed evidence, not
signed history. Preview settings are not automatically installed.

On `get_workspace_revision_brief`, the optional `inventoryEvidence` pins the
before/after inventories with exact counts and a selection review root count.
A root with `selectionChanged:true` marks the changed reviewed selection;
it is not proof of an edit. Existing root, impact, and source row budgets
still apply and a source content change in a non-indexed file now contributes
when the full evidence is selected. Fixed inventory pins are output metadata,
not included in the row budget. The view is frozen after startup; the model
cannot change paths, refresh it, or read any project files. The same saved
metadata can be supplied to the SDK `createWorkspaceRevisionBrief`; that
pure SDK comparison alone does not check local current bytes. No model or
host-token savings are claimed.

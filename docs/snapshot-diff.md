# Compare reviewed snapshots

When coding agents coordinate a change, compare two explicit local manifest exports before and after the work. This makes additions, removals, changed dependency edges and the affected downstream resources visible, without reading project source, asking a model to infer the graph, or connecting to a game server.

```sh
node dist/cli/index.js --diff ./before.json ./after.json
```

Each file must be a valid bounded manifest v1 (max 256 KiB) for the same project ID and example status. The command does not write either file or call a network or live server. It writes JSON to stdout; exit 0 means comparison completed with a valid resulting dependency graph, exit 2 means usage error or an invalid resulting graph (a comparison report is still returned for the latter), and exit 1 means invalid/unrelated inputs or failed I/O. This does not validate the entire project configuration; run `--check-manifest` separately.

## Report

- Both validated snapshot IDs (content hashes, not signatures) and a distinction between identity changes and semantic changes. Resource/documentation list ordering, dependency list order, and configuration selection order do not constitute semantic changes themselves; duplicate edges do.
- Added, removed and modified resource IDs, changed field names, and added/removed unique dependency IDs. Duplicate edge changes remain visible in graph diagnostics.
- Documentation IDs/languages and changed field names, project/config/policy fields. Raw descriptions, excerpts, previous configuration values, and file paths are not included.
- Before and after dependency graph validity, newly blocked and recovered still-present resources, and affected dependents across both graphs. Impact roots are added, removed, or changed resources; documentation-only changes are reported separately. Potential impact is a graph estimate, not proof that a runtime is broken.

The TypeScript API provides `compareSnapshots(before, after)` on parsed snapshots. No MCP tool is given a filesystem path; the MCP server remains tied to its startup-selected snapshot. Compare exports of the same reviewed scope: a removed ID in a snapshot means it is absent from that export, not necessarily deleted from the game or disk. This is a static handoff aid, not ongoing synchronization or automatic merge.

Example: removing Harbor's fictional `core` resource causes its dependents to appear in the before-impact list and the after graph to report missing prerequisites. A change confined to the documentation does not claim a runtime impact.

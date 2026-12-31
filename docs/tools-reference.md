# Tool reference (contract v0.4.0)

All tools are read-only. Results include provenance: `source`, `example`, `contractVersion`, `snapshotId`.

| Tool | Input | Notes |
|------|-------|-------|
| get_project_info | {} | Manifest summary, capabilities, resources |
| search_sdk_docs | { query, language?, limit? } | Ranked search over included excerpts only |
| inspect_resource | { resourceId } | Metadata by ID, not a path |
| validate_project_config | { config? } | Policy and prerequisite checks |
| analyze_resource_graph | {} | Missing/duplicate deps, cycles, partial load order |
| get_dev_status | {} | Always static; `live: false` |
| get_diagnostics | { level?, limit? } | Derived static diagnostics |
| analyze_impact | { resourceId } | Direct and transitive dependents if this resource changes |
| search_source_declarations (optional startup artifacts) | { query, resourceIds?, maxResults?, maxBytes?, maxTokens? } | Bounded static TS/JS declaration search; relative reviewed locations, not live or semantic references |
| get_agent_briefing | { query?, method?, handoff? } | Compact static briefing: graph health, risks, suggested resources, highestImpact; optional fresh-only reviewed notes |
| get_adaptive_context | { query, language?, maxResources?, maxDocs?, maxBytes?, method? } | Size-bounded relevant subset. `method`: `keyword-overlap` (default) or `tfidf-lite`. Returns exact `cl100k_base` token counts. |

## get_adaptive_context details

- Selection: `keyword-overlap` (default) or `tfidf-lite` (IDF computed only over the current snapshot) with Unicode NFC words and Han bigrams; query matches precede unrelated items, then known prerequisites take priority as the limits permit. It is lexical, not semantic, and may omit dependencies under a tight budget.
- Limits: `maxResources` (default 8, max 16), `maxDocs` (default 6, max 12), `maxBytes` (default 12000, range 64–32000) is a strict UTF-8 ceiling on the serialized resource/documentation projection, not the entire MCP envelope or model context. Up to 64 distinct query terms are retained.
- Token fields:
  - `exactTokens` / `fullExactTokens` — real `cl100k_base` counts
  - `estimatedTokens` / `fullEstimatedTokens` — ~4 characters per token
  - `tokenMethod`: `"cl100k_base"`
  - `savingsRatio`: based on exact tokens
- Does not perform live search or network access.

## Optional handoff briefing

- For old inputs (no `handoff` object), the briefing output is unchanged. The ten default tool names and required fields remain unchanged.
- Enable the optional projection using an input such as `{"query":"jobs","handoff":{"resourceIds":["hud"],"maxNotes":2,"maxBytes":1024,"maxTokens":250}}`. The optional resource filter accepts 1–8 known manifest IDs, not file paths. Limits: `maxNotes` 1–6 (default 4), `maxBytes` 128–4096 (default 2048), `maxTokens` 32–1024 (default 500).
- The artifact must have been selected explicitly through the local startup flags; requesting the projection without an artifact returns `not-loaded` and no notes. No MCP tool loads a file or re-checks a changed disk artifact.
- Only notes classified fresh by the scoped metadata/revision-marker check are candidates. A resource filter requires intersection with their reviewed root/prerequisite scope. Without a filter, query lexical matches in fresh note text, resource metadata or associated docs determine relevance; without a query or filter, select by stable note ID. Rank resource-root overlap ahead of broader scope overlap, then lexical matches and note ID. No semantic or model relevance claims.
- A candidate must fit both caps in full; over-limit notes are skipped, not truncated. `matchedNotes` is the candidate count, before caps. `handoff.projectedBytes` and `handoff.exactTokens` measure the exact JSON serialization of the selected note array (including array punctuation and field names), not envelope, host context or cost. Literal special-token strings count as ordinary text. The existing briefing `exactTokens` still describes the adaptive resource/doc projection only; do not conflate the two.
- The response reports counts by freshness status and declared revision comparison; `revisionVerified: false`, `notesAreUntrusted: true`. Non-fresh note titles and summaries are never returned. For explicit source-bound handoffs, `evidence` is `reviewed-snapshot-and-source-inventory`, `sourceEvidence` identifies selected precomputed artifacts (never verified live), and returned notes include `sourceResourceIds` for covered selected source. Coverage may be partial; no source paths or text are returned. See [reviewed handoff](handoff.md) for the exact freshness limits and startup instructions.

## Error shape

On failure the tool returns `isError: true` and a JSON object with `error.code` (`not_supported`, `not_available`, `invalid_input`, `timeout`) and a safe message. Raw user input is not logged.

## Optional source declaration search

Only advertised when the complete reviewed source inventory and matching static declaration index are explicitly selected at startup. The default ten-tool list is unchanged. Exact name/class-qualified name, prefix and substring ranking, optional 1–8 known resource IDs. Whole matches fit all requested caps (1–20 results, 128–8192 compact array bytes, 32–2048 tokens). The output measures the array only, includes static binding IDs, and records `verifiedLive:false`. No file path input, raw code, source reads, compiler or runtime connection. See [source navigation](source-navigation.md#optional-mcp-declaration-navigation).

For the separate reviewed workspace server (not the manifest-v1 tool list), see [workspace MCP session](workspace-map.md#separate-workspace-mcp-session) and its optional [declaration federation](workspace-map.md#optional-reviewed-declaration-federation).

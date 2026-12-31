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
| get_agent_briefing | { query?, method? } | Compact static briefing: graph health, risks, suggested resources, highestImpact (top blast radius) |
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

## Error shape

On failure the tool returns `isError: true` and a JSON object with `error.code` (`not_supported`, `not_available`, `invalid_input`, `timeout`) and a safe message. Raw user input is not logged.

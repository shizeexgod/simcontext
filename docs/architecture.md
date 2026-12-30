# Architecture
The 0.2 preview extends the 0.1 demo contract with an explicitly selected local project snapshot. The MCP protocol implementation is the official TypeScript SDK v2; do not supply your own JSON-RPC framing.
- contracts: versioned Zod input/output schemas, ProjectManifest, model-independent tool capabilities.
- project/manifest: bounded UTF-8 export reader, strict schema validation and stable SHA-256 content identity; no path discovery.
- project/graph: deterministic dependency analysis (strongly connected components, missing edges, duplicate edges, partial order).
- adapters/snapshot: reusable read-only adapter for selected metadata and declared policy.
- adapters/demo: built-in example implementing the same snapshot adapter; demo mode distinctly marked.
- mcp/server: capability registration, output schema/provenance assertions, time and result bounds, generic errors.
- cli: explicit demo, manifest, or standalone check. No daemon, network listener, external service, production access or arbitrary command tools.
Test boundary: official MCP client spawns the exact CLI on stdio in both auto and legacy protocol negotiation. The installed archive is exercised separately.

Future real dev integration should export these intentionally selected data rather than install a second control plane. Live status/logs and write actions require explicit separate contracts, scoped authentication, bounded data policies, review and proper isolation. No untrusted in-process plugin loading. The contract is early-stage and breaking changes from 0.1 are documented; pin versions.

# Roadmap

## Done

- 0.2.0 — Public release: manifest, graph, 7 MCP tools, CLI, tests
- 0.3.0 — Adaptive Context Engine, Arena example, basic inspector
- 0.4.0 — Token estimates, Mermaid inspector, benchmark, large example (~78% savings under limits), CONTRIBUTING.md, adapters guide

## Near-term

- Optional real tokenizer (tiktoken or equivalent) behind a flag
- One more concrete exporter example (Godot resource list or Colyseus-style rooms)
- Cross-platform CI (Windows + macOS) and `npm pack` install verification in CI
- Local-only inspector option (no CDN Mermaid)

## Later

- Impact analysis
- Optional write path with preview / confirmation / rollback
- Community adapters

All shipped features have tests. Savings figures are measured and reproducible via `npm run benchmark`.

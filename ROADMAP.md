# Roadmap

## Done

- 0.2.0 — Public release: manifest, graph, MCP tools, CLI, tests
- 0.3.0 — Adaptive Context, Arena example, basic inspector
- 0.4.0 — Token estimates, benchmark, large example (~78% savings), adapters guide
- 0.5.0 — Fully local SVG inspector (no CDN), CI matrix (ubuntu/windows/macos × Node 20/22)

## Near-term

- Optional real tokenizer (tiktoken or equivalent) behind a flag for more accurate counts
- One concrete exporter example (Godot resource list or simple Node multiplayer rooms)
- Package install verification in CI (`npm pack` + install + test)

## Later

- Impact analysis
- Optional write path with preview / confirmation / rollback
- Community adapters

All shipped features have tests. Savings figures are measured via `npm run benchmark`.

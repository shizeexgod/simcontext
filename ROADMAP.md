# Roadmap

## Done

- 0.2.0 — Public release: manifest, graph, MCP tools, CLI, tests
- 0.3.0 — Adaptive Context, Arena example, basic inspector
- 0.4.0 — Approximate token estimates, benchmark, large example, adapters guide
- 0.5.0 — Fully local SVG inspector, CI matrix + package smoke test
- 0.6.0 — Real cl100k_base token counting (js-tiktoken), concrete node-multiplayer exporter example, 26 tests

## Near-term

- More exporter examples (Godot resource list, Colyseus-style rooms)
- Optional write-path design notes (preview / confirmation / rollback) — design only until security review
- Stronger adaptive ranking (beyond keyword overlap) with measured comparison

## Later

- Impact analysis
- Optional write operations after review
- Community adapters

All shipped features have tests. Token savings are measured with the real tokenizer via `npm run benchmark`.

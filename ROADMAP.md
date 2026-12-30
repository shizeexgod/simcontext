# Roadmap

## Done

- 0.2.0 — Public release
- 0.3.0 — Adaptive Context, Arena example
- 0.4.0 — Benchmark, large example, adapters guide
- 0.5.0 — Local SVG inspector, CI matrix
- 0.6.0 — Real cl100k_base tokenizer, node-multiplayer exporter
- 0.7.0 — Docs review and fixes, Godot-style exporter, public exports of adaptive helpers

## Near-term

- Stronger adaptive ranking (e.g. TF-IDF or simple embedding-free scoring) with side-by-side measurements against keyword overlap
- One more exporter pattern (Colyseus-style rooms or Unity ScriptableObject list)
- Optional write-path design document (no implementation until security review)

## Later

- Impact analysis
- Optional write operations after review
- Community adapters

Token savings are measured with the real tokenizer (`npm run benchmark`).

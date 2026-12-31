# Roadmap

## Done

- 0.2.0 — Public release
- 0.3.0 — Adaptive Context, Arena example
- 0.4.0 — Benchmark, large example, adapters guide
- 0.5.0 — Local SVG inspector, CI matrix
- 0.6.0 — Real cl100k_base tokenizer, node-multiplayer exporter
- 0.7.0 — Docs review, Godot-style exporter
- 0.7.1 — CI fixes (Windows paths, package job, portable tests)
- 0.8.0 — Dual ranking methods (keyword-overlap / tfidf-lite) with measured comparison
- 0.8.1 — Package file list includes ranking module

## Near-term

- One more exporter pattern (Colyseus-style rooms or Unity ScriptableObject list)
- Optional write-path design document (no implementation until security review)
- Make package file list less brittle (generate expected set or document the rule)

## Later

- Impact analysis
- Optional write operations after review
- Community adapters

Token savings are measured with the real tokenizer (`npm run benchmark`).

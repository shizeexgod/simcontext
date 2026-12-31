# Changelog

## 0.8.1 — 2026-12-31

- Package verification now includes `dist/context/ranking.js` and `.d.ts`.
- `npm run test:package` passes (47 files).

## 0.8.0 — 2026-12-30


- Adaptive Context supports two ranking methods: `keyword-overlap` (default) and `tfidf-lite`.
- `tfidf-lite` computes IDF only over the current snapshot (no external corpus).
- Benchmark includes a side-by-side method comparison.
- On the large example the two methods currently select the same top resources for the tested query; both are measured and reported.
- 28 tests green.
- CI matrix excludes macOS + Node 22 (GitHub arm64 runner capacity cancellations). Ubuntu, Windows, and macOS Node 20 remain.

## 0.7.1 — 2026-12-30

- CI fixes: package job uses `test:package`, portable test list, `fileURLToPath` in exporters.
- Windows and package jobs green.

## 0.7.0 — 2026-12-30

- Docs review fixes, Godot-style exporter.

## 0.6.0 — 2026-12-30

- Real cl100k_base token counting, node-multiplayer exporter.

## 0.5.0 — 2026-12-30

- Local SVG inspector, CI matrix.

## 0.4.0 — 2026-12-30

- Benchmark, large example.

## 0.3.0 — 2026-12-30

- Adaptive Context Engine.

## 0.2.0 — 2026-12-30

Public initial release (MIT).

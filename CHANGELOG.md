# Changelog

## 0.6.0 — 2026-12-30

- Real token counting via `js-tiktoken` (cl100k_base).
- Adaptive Context now returns `exactTokens`, `fullExactTokens`, and `tokenMethod`.
- Approximate byte-based estimates are still reported for comparison.
- Concrete exporter example: `examples/node-multiplayer/` with `export-manifest.mjs`.
- Integration test verifies the exporter output is a valid, analyzable manifest.
- Large-example savings now measured with the real tokenizer (~74% under limits).
- 26 tests green.

## 0.5.0 — 2026-12-30

- Fully local SVG inspector (no CDN).
- CI matrix (ubuntu/windows/macos × Node 20/22) plus package install smoke test.

## 0.4.0 — 2026-12-30

- Token estimates, benchmark, large example, adapters guide.

## 0.3.0 — 2026-12-30

- Adaptive Context Engine, Arena example, basic inspector.

## 0.2.0 — 2026-12-30

Public initial release under the SimContext name (MIT).

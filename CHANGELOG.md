# Changelog

## 0.7.1 — 2026-12-30

### CI fixes
- Package job now runs `npm run test:package` (builds dist, verifies exact file list, installs tarball, runs smoke tests as ESM).
- Updated `scripts/check-package.mjs` expected file list to match current package contents (45 files).
- Test script no longer uses a shell glob; tests are listed explicitly so Windows finds them.
- Exporter tests use `fileURLToPath` instead of `URL.pathname` (fixes `D:\D:\...` paths on Windows).

## 0.7.0 — 2026-12-30


### Fixes and review
- Rewrote `docs/tools-reference.md` for contract v0.3.0; documented `get_adaptive_context` and token fields.
- Rewrote `docs/architecture.md` to include Adaptive Context, Inspector, and current component diagram.
- Removed conflicting approximate-savings paragraph from README (exact tokenizer numbers remain).
- Exported `selectAdaptiveContext`, `countTokens`, and related types from the package entrypoint.

### Additions
- Godot-style explicit exporter: `examples/godot-style/` with `export-manifest.mjs` and README.
- Integration test covers graph order, adaptive selection, and snapshot adapter on the Godot example.
- 27 tests green.

## 0.6.0 — 2026-12-30

- Real cl100k_base token counting (js-tiktoken).
- Node multiplayer exporter example.
- 26 tests.

## 0.5.0 — 2026-12-30

- Fully local SVG inspector.
- CI matrix + package smoke test.

## 0.4.0 — 2026-12-30

- Approximate estimates, benchmark, large example.

## 0.3.0 — 2026-12-30

- Adaptive Context Engine, Arena example.

## 0.2.0 — 2026-12-30

Public initial release (MIT).

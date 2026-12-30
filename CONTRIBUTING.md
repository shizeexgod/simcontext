# Contributing to SimContext

Thanks for considering a contribution. This project is early and values correctness, honesty, and small, tested changes.

## Development

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
```

Node.js 20+ is required.

## Guidelines

- Keep the public surface read-only by default. Write operations require an explicit security review.
- Every new tool or adapter must have tests (unit + MCP stdio where applicable).
- Do not claim token savings or completeness without measurable, reproducible numbers.
- Manifests and snapshots must stay explicit. No recursive scanning or shell access.
- Update `CHANGELOG.md` and relevant docs for user-visible changes.
- Prefer small, focused pull requests.

## Areas that help

- Additional example manifests and adapters (Godot, simple Node multiplayer, etc.).
- Better adaptive selection strategies with measured results.
- Inspector improvements (local-only, no required network).
- Cross-platform CI and packaging verification.
- Documentation and translations.

## License

By contributing you agree that your contributions are licensed under the MIT License.

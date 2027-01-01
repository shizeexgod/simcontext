# Verified development package

A successful **main** push CI run retains the exact `simcontext.tgz` that
passed the package installation and smoke tests, plus `verification.json`.
Pull requests do not upload this artifact. It expires after 14 days, and
GitHub requires sign-in to download Actions artifacts. It is not an npm
registry release, signed attestation, or proof of compatibility with a live
game or a particular AI client.

1. Open a successful main [CI run](https://github.com/shizeexgod/simcontext/actions/workflows/ci.yml).
2. Download and unpack the artifact named `simcontext-verified-<commit>`.
3. Match `sourceCommit` in `verification.json` with that run's main SHA.
   Compare the SHA-256 digest of the archive with the manifest (macOS/Linux:
   `shasum -a 256 simcontext.tgz`; Windows PowerShell:
   `Get-FileHash simcontext.tgz -Algorithm SHA256`).
4. With Node.js 20+ and npm, in a new empty test directory:

   ```sh
   npm init -y
   npm install --ignore-scripts /absolute/path/to/simcontext.tgz
   npm exec --offline -- simcontext --version
   npm exec --offline -- simcontext --help
   npm exec --offline -- simcontext --doctor
   npm exec --offline -- simcontext --check-manifest node_modules/simcontext/examples/harbor-project.json
   ```

   Installation may need npm access for pinned/dependent packages. The check
   uses the bundled synthetic Harbor example, not a game installation.

   The doctor shows which optional parsers are available. Portable import and
   existing metadata lookup require none of them. For source capture, install
   only the needed pinned peer in this same test directory:

   - TS/JS syntax capture: `npm install --ignore-scripts typescript@5.9.3`
   - C# capture / Unity context preparation: `npm install --ignore-scripts @vscode/tree-sitter-wasm@0.3.1`
   - Unity text capture / local asset revision / guarded startup: `npm install --ignore-scripts yaml@2.8.3`

   Run `npm exec --offline -- simcontext --doctor --require unity-context` (or
   another feature from the report) before capture. The diagnostic tests
   synthetic parser inputs, not your project or a connected AI client.

## Maintainer workflow

Use an isolated clean Git checkout without a pre-existing `dist/` directory
and an existing parent for the new destination outside that checkout:

```sh
npm ci --ignore-scripts
npm run test:package -- --retain-tested-package ../simcontext-verified
```

The checker retains the same bytes only after all its normal assertions pass.
It rejects existing destination paths, dirty revisions, changed source
identity, and package size/integrity mismatches. The normal invocation without
the flag continues to remove the temporary archive. Native Godot tests require
the separate native gate; a package manifest is not a claim about that gate.

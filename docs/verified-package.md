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
   npm exec --offline -- simcontext --check-manifest node_modules/simcontext/examples/harbor-project.json
   ```

   Installation may need npm access for pinned/dependent packages. The check
   uses the bundled synthetic Harbor example, not a game installation.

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

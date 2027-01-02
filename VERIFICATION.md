# Verification scope

SimContext is an independent MIT development project. The package
version denotes a development build; it does not establish registry
publication or a desktop application release.

## Reproduce an installable development build

```sh
npm ci --ignore-scripts
npm run typecheck
npm run schema:check
npm test
npm run test:package
```

The package check builds and packs the archive, compares its file list,
installs it into an empty consumer and runs actual installed CLI and
official MCP stdio checks. Optional source parsers are absent from the
base install and are tested explicitly. On successful main pushes, CI
retains the exact tested tarball with Git SHA/tree, package version,
SHA-256 and npm integrity. See [verified package](docs/verified-package.md).
A checksum is consistency evidence, not a signature.

The Node matrix runs on Linux, Windows and macOS; a separate Linux native
Godot job pins and verifies the official Godot 4.8 binary and requires
actual source/installed native integration tests. The optional local
Chromium smoke scripts verify responsive offline Studio task/revision
views. This does not establish native Godot on Windows/macOS.

## Real proofs and limits

- [Native Godot reviewed artifacts](examples/godot-native/README.md),
  and independent [Bomber](docs/godot-bomber-review.md) scoped metadata.
- Real C# syntax parsing of original Unity-format fixture and independent
  [Godot Multiplayer Pong C#](docs/godot-pong-csharp-review.md) selected
  source files. No code execution, compilation or Unity Editor run.
- Unity text-only capture reproduces 5/5 authored reviewed edges and three actual pinned Mirror prefab references (two unselected remain missing); invalid YAML, aliases, misleading strings, changed paths, and existing outputs tested. No native Unity Editor run.
- Unity preparation derives the exact reviewed C# paths/GUIDs, fingerprints and indexes them before writing a new artifact directory. The independent Mirror Player source yielded 19 declarations; installed parser-free CLI and actual official MCP stdio lookup resolve OnStartClient lines 124–139 while absent asset references remain missing.
- Reviewed portable bundles, before/after comparisons, task scope and
  declaration search exercised through actual official MCP clients.
  These are protocol tests, not interaction with Claude Code, Codex or
  other model-backed hosts.
- Workspace Obsidian vault export is structurally tested with a real reviewed C# slice, cross-module dependency links, duplicated reserved-name IDs, existing/symlink/invalid destination refusal. No actual Obsidian UI or live synchronization is asserted.
- Portable task brief source and installed package tests enforce actual whole-file byte/token limits, exact counts and identities, static C# selection, invalid graph/budget rejection and non-overwrite.
- Four pinned Pong/Harbor task-brief cases exercise required graph/declaration metadata and negative span/budget regressions in the source and parser-free installed package.
- Local known-answer evaluation reports measured projection bytes and
  `cl100k_base` tokens, not actual host usage, model answer quality,
  independent adoption, financial savings or live game performance.

The static examples use authored or explicitly reviewed public metadata.
No commercial FloV:MP code, game distribution or proprietary source is
included. A real production integration and independent adoption need
separate evidence.

Historical 0.2.0 verification related to the earlier private prototype;
the current public repository is MIT. Historical test counts and license
status are not current release assertions.

- Installation doctor checks actual synthetic TS/JS, C# and YAML parser readiness. Fresh minimal package tests show optional peers absent; explicit peers pass, and intentionally altered YAML metadata/C# grammar in an isolated disposable consumer yield mismatch/failure while portable functions remain available. No host/Editor readiness claim.

- Unity guarded kit refresh tests the same reviewed project, GUID-preserving move, changed/unchanged script index rows, full rebuild parity, stale old startup, fresh official MCP query, and metadata-only/partial graph behavior; no native Editor or real host token claim.
- The Unity scene acceptance post-capture loop is tested on an authored fixture: matching moved asset/.meta bytes, local MCP known consumer, refusal of a fresh stale startup, stable running session and exact byte restoration. The opt-in native runner invokes the same loop before disposable cleanup; no actual Unity Editor launch is asserted.
- The Unity local UPM package has a single Editor-only bridge source, an Editor-restricted assembly definition, stable unique asset metadata, no package dependencies, and is copied intact by the opt-in acceptance fixtures. Static package validation is not Unity import or compilation.
- Unity Editor bridge C# syntax parses with the pinned grammar; portable declared capture envelope rejects invalid/oversized inputs and preserves direct/missing references through the official MCP stdio client. No Editor compilation, launch, or actual imported-path capture is asserted.
- Unity revision checks hash selected binary/text assets and adjacent meta GUIDs using the bounded local reader. The independently pinned Mirror slice was fresh; a byte-only script change identified its prefab downstream without changing metadata identity and preserved missing GUIDs. Guarded startup rejected the changed copy and actual local official MCP resolved the pinned Player.OnStartClient span on intact bytes.
- Paired host benchmark validates exact prompts, artifact pins, source revision, independent objective answers, controlled setup and explicit usage/source-read observations using synthetic receipts. No real LLM output, host usage, or subscription savings have been demonstrated.

- Unity authored native fixture runner is packaged and its strict portable oracle, project preparation, invalid input cases, C# syntax and official MCP partial graph are tested. Actual Unity Editor execution is still pending.
- Engine-neutral guarded startup checks exact selected bytes, default complete resource mapping, explicit partial coverage, optional static index binding and immutable MCP. Native Godot 4.8 preparation/guard was exercised on the authored project and independently pinned Bomber slice; byte-only drift rejects startup, and actual engine metadata and official MCP graph were checked. No actual model or gameplay run.


- Incremental source indexes hash each selected current input and reuse validated rows only for exact unchanged bindings and digests. A 48-file authored test reparsed one and reused 47, with the same whole index as full recapture. The independent pinned MIT Godot Multiplayer Pong C# four-file slice was refreshed after a disposable comment edit: three reused, one parsed, all 54 declarations equal to a full recapture. No engine/model execution or elapsed-time/token saving is asserted by this proof.
- Opt-in guarded task handoff checks complete explicit module inventories before portable export, preserves exact inventory IDs and counts within whole-output caps, and refuses partial, stale, invalid or oversized mandatory evidence without writing; ordinary unguarded task brief remains unchanged. Source and parser-free installed tests exercise the CLI and SDK with selected fixture files.

- Offline freshness inspector binds its displayed data to the actual explicit local preflight, preserves exact coverage and qualified changed-file/impact rows, withholds invalid-graph impact, checks CSP script/style hashes, does not overwrite and omits local root paths. Source and installed tests execute the new panel event handlers against a minimal DOM contract. Native browser rendering of this new panel is a separate optional verification.

- Actual non-Mono Godot 4.8 worker enumerated a pinned independent C# Pong Lobby scene-to-script reference; the one-step prepared snapshot covered four exact reviewed byte inputs including the script UID and config, optional C# syntax index contained 19 declarations, and the official MCP client resolved Lobby._Ready at lines 17–33. A changed UID sidecar refused startup; restored bytes passed. Authored source/native-package tests cover C# metadata, optional parser behavior and guarded launch; base package needs no C# parser. No C# compilation or real host/model result claimed.

- Additional optional Unity scene/prefab/move fixture candidate uses the existing reviewed collector. Pinned C# syntax, synthetic required-ref/omission/identity/move-diff oracle, prepared new project and actual installed CLI/MCP round-trip tests pass. Actual Unity Editor compilation and native execution remain pending, so no native scene proof is claimed.

- Workspace handoff captures reviewed notes against a complete selected-byte preflight and qualified prerequisite closure. Tests prove dependent notes become stale on cross-module changes while independent notes remain available, missing roots and rewired graphs are recognized, stale prose is withheld, tampered identities and incomplete/stale inputs refuse, and CLI outputs are exclusive. These are local reviewed data checks, not model memory or whole-project truth.


## Preview.8 workflow evidence and remaining gates

The new [one-command Arena quickstart](examples/arena-quickstart/README.md)
is a small authored, reviewed Godot scene and TypeScript policy example,
not a live integration. Source and installed package workflows check
seven explicit files covering six resources. The optional declaration
index selects three TS files; the parser-free mode still provides the
reviewed graph, memory, task export, Studio and Obsidian. The local
known-answer memory test expects only the two task-relevant notes.

The following checks are reproducible in the source and independently
installed-package suites; no actual model or app run is inferred:

- One-step guarded preparation, complete resource mapping, incremental
  declaration row reuse only for exact matching selected bytes, and an
  independent full-capture equality oracle.
- Task-qualified shared notes, explicit selective replacements/removals
  pinned to the previous handoff; untouched stale/missing note bindings
  are not silently refreshed and their prose is withheld from agents.
- Portable complete before/after inventories detect non-indexed resources
  even if the bundle identity is unchanged. Guarded MCP can expose that
  comparison after a complete current byte preflight; sessions remain
  static and no source file content is served.
- Metadata-only offline memory inspector and standalone Obsidian vault,
  optional fresh prose with escaping, strict output directory behavior,
  qualified note links and Canvas referential integrity. The Obsidian
  application was not run. The recent inspector event-handler tests use
  a minimal DOM contract, not native visual proof for every new panel.
- Optional Unreal Python collector only uses the explicitly selected
  package metadata contract; its injected-registry tests and portable
  importer tests are not actual Unreal Editor execution.

| Capability | Evidence boundary |
| --- | --- |
| Node SDK/CLI and MCP | source and clean installed-package tests; actual local official MCP client, not a model-backed host |
| Godot | pinned native 4.8 Linux exporter and independent reviewed slices; no gameplay or C# runtime proof |
| Unity | reviewed text/metadata, syntax navigation and prepared native fixture candidate; actual Editor compilation/run pending |
| Unreal | reviewed importer, source collector and mocked registry contract tests; actual Editor run pending |
| Studio/Obsidian | local HTML/Markdown/Canvas artifacts and structural/interaction checks; no native desktop or live synchronization claim |
| Context efficiency | deterministic local projection/token and known-answer evidence; actual model usage and quality comparison pending |

A successful CI run for a particular Git revision and retained archive
is the source for that build's exact verification status. Do not
interpret this document or the version as registry publication.
To establish real developer value, use the [independent pilot protocol](docs/pilot.md).

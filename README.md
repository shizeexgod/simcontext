# SimContext SDK

**Give AI coding agents the project context they actually need — without handing them a filesystem, shell, or live server.**

SimContext is a provider-neutral, local-first development context toolkit for simulation, game server, and multiplayer projects. It exposes a standard MCP interface intended for compatible clients, including Claude Code and Codex. No proprietary engine, no paid cloud, no LLM of its own.

**Current development candidate: 0.16.0-preview.8.** Install the verified CI archive when available; this is not a claim of npm registry publication.

The current source provides:
- Versioned **Project Context Manifests**, deterministic graphs, local adaptive context and reviewed known-answer quality gates.
- **Read-only MCP**: ten default single-manifest tools; separate optional modular-workspace tools with qualified IDs, up to 8 modules and 128 resources.
- Reviewed **source fingerprints and static declarations** for TypeScript/JavaScript and C#, with optional capture parsers and parser-free search. No source bodies, semantic call graph or filesystem commands exposed through MCP.
- **Portable workspace bundles**, complete reviewed before/after file evidence, task scopes, incremental preparation, scoped and freshness-aware shared memory, selective note maintenance and bounded task briefs.
- Offline **Studio HTML inspector** with dependency graph, declaration search, revision review, task scopes and reviewed note-status panels; no desktop release yet.
- **Godot 4** native reviewed metadata exporter and independent lobby slice; optional **Unity serialized-text** candidate capture plus one-step C# context preparation. Independent Mirror prefab/script proof, not a verified Unity Editor integration.
- Module-qualified **Obsidian** vault/Canvas export including guarded memory states, local parser diagnostics, installed-package and official MCP stdio tests, and pinned Linux native Godot CI.
- Experimental **Unreal** reviewed package importer and optional Editor Python collector source candidate (mocked registry tests only; actual Editor execution pending).

See [verification scope and reproduction](VERIFICATION.md), [roadmap](ROADMAP.md), and [independent pilot guide](docs/pilot.md) for what is actually supported versus planned.

## Quickstart

**Try a verified development build:** From a successful main-branch [CI run](https://github.com/shizeexgod/simcontext/actions/workflows/ci.yml), signed-in GitHub users can download the `simcontext-verified-<commit>` artifact when available. It contains the exact tested npm archive and its verification manifest. [Installation and integrity check](docs/verified-package.md). These short-lived CI artifacts are not npm releases.

**Try the complete Arena workflow:** after installation of the verified archive
(or `npm run build` in a source checkout):

```sh
npx --no-install simcontext --quickstart-arena arena-demo
# Source checkout:
node dist/cli/index.js --quickstart-arena arena-demo
```

One command generates a reviewed project map, scoped memory, offline Studio,
standalone Obsidian vault, bounded task context and local MCP preview from
an authored Godot + TypeScript fixture. No engine or model required.
[Quickstart guide](examples/arena-quickstart/README.md).

**Build from source:**

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
node dist/cli/index.js --doctor
node dist/cli/index.js --check-manifest examples/harbor-project.json
```

The Harbor example is a synthetic multiplayer project (core → inventory → jobs → HUD). The check command returns a JSON report with validity, config issues, and topological load order.

### MCP (stdio)

```sh
node dist/cli/index.js --demo
# or
node dist/cli/index.js --manifest examples/harbor-project.json
```

For a copyable configuration preview using absolute paths (no host settings changed):

```sh
node dist/cli/index.js --host-config examples/harbor-project.json
```

Review the manifest and preview before adding the entry to your MCP host. See [docs/host-setup.md](docs/host-setup.md).

### Your own project

Start with one small reviewed, developer-owned project slice. See the [pilot guide](docs/pilot.md) for how to validate source coverage, memory freshness, and comparable agent outcomes without sending private files or assuming token savings.

Create an explicit JSON export that matches [docs/manifest.md](docs/manifest.md) and [schemas/project-manifest.v1.json](schemas/project-manifest.v1.json). Only include metadata you explicitly allow. No recursive scanning, no shell, no live server connection.

| Tool | Purpose |
|------|---------|
| `get_project_info` | Manifest summary, capabilities, resources |
| `search_sdk_docs` | Ranked multilingual search over included excerpts |
| `inspect_resource` | Resource metadata by ID |
| `validate_project_config` | Policy and prerequisite checks |
| `analyze_resource_graph` | Missing/duplicate deps, cycles, partial order |
| `get_dev_status` | Explicitly static snapshot status |
| `get_diagnostics` | Derived static diagnostics |
| `get_adaptive_context` | Query-focused resource and documentation context |
| `analyze_impact` | Direct and transitive dependents |
| `get_agent_briefing` | Static briefing, graph health and highest-impact resources |

Every result includes provenance (`source`, `example`, `contractVersion`, `snapshotId`). Outputs are bounded.


## Measured context reduction

Token counts use the real `cl100k_base` tokenizer (`js-tiktoken`). On the large synthetic example, adaptive selection under limits of 5 resources / 3 docs reduces exact tokens by approximately 74% versus the full resource/documentation projection (`npm run benchmark`). These are synthetic size measurements, not a measurement of host tokens, costs, or answer quality. Smaller examples show lower ratios. The four pinned task-brief cases retain 11/11 required graph/declaration elements while the compact JSON projection takes 1,522 versus 3,545 cl100k_base tokens for the bounded report serialization. This is local metadata recall and size evidence only, not actual host usage or model quality. Both exact and approximate counts are returned.

## Exporter example

`examples/node-multiplayer/` contains a small explicit exporter. Run it, then point the CLI or MCP server at the generated JSON. See [docs/adapters.md](docs/adapters.md).

### Unreal reviewed package metadata (experimental)

[The synthetic reviewed export and adapter contract](docs/unreal-reviewed.md) distinguish hard and soft package references, keep omitted hard /Game dependencies visible and exclude external mount references from the selected graph. The importer works without Unreal Editor; actual native capture, Blueprint and C++ semantics remain unverified.

### Unity reviewed metadata import

Turn an explicitly reviewed Unity GUID/path/direct-reference export into a SimContext manifest using `--import-unity`. The [original Unity-format fixture and contract](examples/unity-reviewed/README.md) show how scenes, prefabs and linked scripts can be navigated without exposing source files. The optional text collector reads selected Unity serialized scenes/prefabs and adjacent metas, then the prepare command captures a static C# index from reviewed metadata. This is not a verified Unity Editor integration; a native editor collector and actual Unity import tests are pending.

## Reviewed local source fingerprints

Use `--capture-source` and `--check-source` with a chosen canonical project root and explicit reviewed file-to-resource map. These compare exact selected file hashes without returning source text, discovering files, invoking Git or exposing filesystem access through MCP. [Source inventory](docs/source-inventory.md) can also provide selected-file evidence for [reviewed handoffs](docs/handoff.md#optional-source-aware-review).

## Known-answer context evaluation

Use `--evaluate-context <manifest> <reviewed-cases.json>` as a local CI gate for resource, prerequisite and documentation recall, excluded decoys and exact projection byte/token budgets. The included [Godot and Unity reviewed cases](docs/context-evaluation.md) use the same adaptive selector as MCP, not an LLM or simulated host. Failed cases emit a report and exit 2. Compare two explicitly selected manifest revisions under the same suite with `--compare-context`; an unchanged failing candidate still fails.

**Native Godot onboarding:** [export approved text scenes/resources from a trusted local project](examples/godot-native/README.md#export-from-your-own-reviewed-project-no-script-edits) without modifying the exporter.

**Independent project walkthroughs:** [Godot Foundation Multiplayer Bomber](docs/godot-bomber-review.md), native scoped dependency export and known-answer regression controls; [Multiplayer Pong C# source slice](docs/godot-pong-csharp-review.md), real static syntax index with a portable parser-free proof; [Mirror Basic Unity prefab/script slice](examples/unity-reviewed/README.md#real-independent-mirror-basic-prefab-slice), actual serialized references and static C# lookup via official MCP stdio.

## Reviewed modular workspace map

Compose explicitly selected v1 module manifests into a bounded workspace graph (up to 8 modules and 128 resources) using reviewed cross-module links and stable module/resource IDs. Check and navigate cross-module impact via CLI/SDK or the explicit workspace MCP session with three default graph tools and optional reviewed cross-module declaration search without expanding the existing manifest-v1 limit. [Workspace guide](docs/workspace-map.md). Generate a self-contained visual overview with `--inspect-workspace`; see the [local Workspace Inspector](docs/workspace-inspector.md), including optional reviewed declaration search.

**Portable workspace:** [export one reviewed JSON bundle](docs/workspace-bundle.md) and reuse it for local MCP startup, validation, and the Workspace Inspector without repeating module arguments. Keep bundles private by default.

## Reviewed source navigation

`--index-source` and `--search-source` locate named TypeScript/JavaScript or C# declarations and line spans against explicitly reviewed source fingerprints. Install optional TypeScript 5.9.3 or the pinned C# WASM parser only for index capture; existing SDK/MCP operation does not require the parser. Select the complete inventory and index explicitly at startup to enable the optional `search_source_declarations` MCP tool. No live source reads or semantic call graph. [Source navigation guide](docs/source-navigation.md).

## Reviewed handoffs

Bind reviewed decisions/handoffs to a selected project snapshot and its resource prerequisites, or explicitly pin a declared commit marker. `--capture-handoff` emits a local artifact; `--check-handoff` reports changed/missing resources and suppresses stale summaries. Optional complete source inventory artifacts can catch selected code-only edits even when the metadata snapshot is unchanged. With an explicitly selected startup artifact, `get_agent_briefing` can opt into a relevant fresh-only note projection under strict byte/token limits. It does not read Git, inspect code bodies, or edit settings. See [reviewed handoff freshness](docs/handoff.md).

## Obsidian

```sh
node dist/cli/index.js --obsidian examples/harbor-project.json ./vault
```

Use a new or empty directory (do not point this command at your personal vault). Open `./vault` as an Obsidian vault. You get:

- Graph view (wikilinks + color groups by kind)
- `Resource Graph.canvas` with dependency edges
- Mermaid diagrams on the index and each resource
- Dataview-ready frontmatter and query notes

See [docs/obsidian.md](docs/obsidian.md).

## Agent briefing

MCP tool `get_agent_briefing` returns a compact static summary (graph health, risks, suggested resources). `analyze_impact` shows what a change would affect. Both are read-only.

## Status

This is an early public project based on a previously private prototype. Automated Windows/Linux and macOS CI is distinct from interactive Claude Code / Codex host verification and live project adapters, which remain pending. The native Godot 4 example resolves dependencies with an installed engine and exports a static snapshot, not a live adapter. Npm registry publication is not established by CI. The Harbor example and demo adapter are tested.

See [ROADMAP.md](ROADMAP.md), [docs/architecture.md](docs/architecture.md), [docs/security-model.md](docs/security-model.md), and [CHANGELOG.md](CHANGELOG.md).

Russian: [README.ru.md](README.ru.md).

## License

MIT. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md).

### Portable task handoffs

Export a bounded task-specific Markdown/JSON note without an MCP session: see [workspace task briefs](docs/workspace-bundle.md#export-a-compact-handoff-without-an-mcp-session). The complete file is measured with UTF-8 bytes and cl100k_base, not provider billing. Opt in to [guarded task handoff](docs/workspace-bundle.md#require-current-selected-bytes-before-portable-handoff) to require complete selected file bytes to match the reviewed module inventories before export.

Export a [reviewed workspace vault and Canvas](docs/workspace-bundle.md#export-the-reviewed-workspace-to-obsidian) with module-qualified resource links and static declaration metadata. No live sync.

For offline Unity setup see [prepare C# navigation](examples/unity-reviewed/README.md#prepare-c-navigation-in-one-step) from an explicitly reviewed asset selection. Native Editor integration remains a separate gate.

Run `simcontext --doctor` for [local parser readiness](docs/host-setup.md#check-local-installation-readiness-first) before selecting a workflow. Portable tools do not need optional parsers.

### Unity Editor workflow

Optional [local Editor-only UPM package candidate](examples/unity-editor/README.md) (install via Add package from disk; no extra copy of the bridge) provides reviewed selected-asset preview, direct imported dependency capture, validation and comparison with serialized text evidence. C# syntax and portable contract are tested, not an Editor build/run.

[Unity asset revision checks](docs/unity-asset-revision.md) track reviewed local asset/.meta byte drift separately from dependency metadata; an independent real Mirror slice verified declared impact. Opt-in [guarded Unity MCP startup](docs/unity-asset-revision.md#guarded-mcp-startup-reject-stale-agent-inputs) rejects stale asset revisions or incompatible C# indexes. A running MCP stays immutable.

### Paired external host evaluation

[Prepare identical task prompts, verify exact artifact identities, and score operator-supplied observations](docs/host-evaluation.md). Includes independent Godot C# navigation and source-verification tasks. Reports correct answers separately from availability/use of SimContext and whole-session counters; actual host experiments are pending. No model invocation or payment.

[Guarded manifest startup and one-step native Godot preparation](docs/guarded-manifest.md) bind an explicitly reviewed dependency snapshot to selected local file fingerprints; stale bytes refuse a new session. An already running session remains static.

[Offline Studio freshness inspector](docs/workspace-inspector.md#inspect-selected-file-freshness-before-handing-off-a-task) shows explicit byte-check coverage, blockers and the prior graph review queue without an MCP session.

[Godot native C# context](docs/godot-pong-csharp-review.md#native-lobby-scene-and-c-syntax-in-one-step) combines selected scene metadata, script UID fingerprints and optional static declaration navigation; no Mono or gameplay run required.

[Unity scene/prefab move acceptance candidate](examples/unity-editor/README.md#additional-native-sceneprefab-and-guid-move-acceptance-candidate): optional native fixture and portable oracle; actual Editor run still pending.

[Guarded workspace memory](docs/workspace-handoff.md) keeps reviewed decisions tied to qualified prerequisites and selected file fingerprints across modules, releasing only still-matching notes after recheck.

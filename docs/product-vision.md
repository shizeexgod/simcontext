# Product vision and roadmap toward 1.0

Status: proposed direction, 2026-12-31. This is a roadmap, not a release announcement.

SimContext is an independent, local-first, open-source context layer for developers and their AI coding agents. A useful project is one that developers can install, understand, and trust without a paid cloud or a proprietary model.

## One core, several surfaces

- **SDK / CLI / MCP**: versioned, reviewed project context; graph, search, impact, snapshot comparisons, diagnostics and bounded retrieval. MCP stays provider-neutral and read-only by default.
- **SimContext Studio** (planned): cross-platform desktop interface for context snapshots, dependency graphs, reviewable decisions and handoffs, freshness checks, and host setup. It should reuse the same SDK instead of another analysis core. No desktop download is claimed.
- **Adapters**: engine-specific (Godot, Unity, Node/Colyseus) and general code navigation. Actual asset references and semantic code references must be distinguished. Users choose and review what is shared. A native Unity Editor collector still needs implementation and actual editor verification; see [reviewed Unity export](../examples/unity-reviewed/README.md).
- **Downstream products** may integrate the SDK; for example a future FloV Assistant Editor integration could use its own reviewed exporter and the SDK's context view. Such integration is not required to use SimContext and does not broaden the permission boundary. A possible FloV family name is a branding decision; no change of repository, interface names, or license is made by this document.

## Differentiators to validate

1. **Cross-project and cross-agent continuity**: scoped, reviewable decisions and handoffs with provenance (project, commit or snapshot, last verification); surface stale notes and allow human correction. No untrusted notes treated as executable instructions. The initial local [handoff freshness workflow](handoff.md) captures reviewed metadata and caller-declared revision markers. The opt-in MCP briefing selects relevant fresh notes from an explicitly chosen artifact; reviewed source fingerprints can now be linked to scoped notes so a selected method-only edit can invalidate an affected note without changing the metadata graph. Richer shared storage and Studio remain planned.
2. **Code-to-asset impact**: links between selected code, scenes, prefabs, resources, docs and tests; explain direct versus transitive and known versus missing edges.
3. **Context budgets**: retrieve only relevant evidence with byte/token bounds and honest omissions. Test accuracy, dependency recall, failure recovery and context size together.
4. **Freshness and history**: incremental refresh of explicitly allowed data, reproducible snapshots, visual before/after impact, and CI reports.
5. **Studio**: local graph/inspector, history and workspace views for people, as well as compact MCP connection preview. No separate hosted model or required subscription.

These are hypotheses for product value, not assertions that no other toolkit offers similar functions.

## Milestones

1. **Time to first value**: build/install an approved package, import a scoped example, inspect a graph and connect using an explicit preview. Verify on Windows/macOS/Linux; protocol tests are not interactive host certification.
2. **Real integrations**: native engine APIs, reproducible small projects, Unity asset GUID and scene/prefab links, C# semantic navigation where supported, Godot resource paths and versioned references. Preserve the source boundary. The current Manifest v1 size limits are suited to scoped examples; a larger graph requires a documented versioned contract, bounded queries and migration, not silent truncation.
3. **Measure developer outcomes**: same task, snapshot, host/model/settings and permissions with and without SimContext; exact dependency recall, incorrect answers, tests, corrections, wall time and host token usage when observable. Projection token counts must not be represented as host bill or answer improvement.
4. **Independent pilots**: invite interested developers with their consent, track actual completed onboarding, repeated use and reproducible bug reports rather than star or download targets. Publish a useful quickstart, demo, and contribution guide.
5. **Distribution**: verified artifacts and package integrity, then a public registry entry when ready and authorized, plus OSS community documentation. No registry publishing or public promotion is performed by this document.
6. **Studio and wider adoption**: interactive graph and review workflow, local project history, integrations with CI and workspace tools. Keep standalone CLI/MCP usable on its own and avoid duplicate SDKs.

## Open source

Keep the existing [MIT license](../LICENSE) as declared today. No account, FloV:MP purchase, or paid model provider is required to run local tools and tests. Users provide their own entitled external MCP clients as appropriate. A separate brand and trademarks can be managed separately from software permissions; changes to the code license require rights/contributor review, compatibility checks and explicit approval. A license allowing inspection but prohibiting distribution or modification is not an open-source license under the [Open Source Definition](https://opensource.org/osd).

The [reviewed context-quality gate](context-evaluation.md) now checks local known-answer recall, bounded projection metrics, and paired baseline/candidate regressions; independent interactive host quality and token studies remain future work.

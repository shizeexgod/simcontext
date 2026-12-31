# Local Workspace Inspector

The Workspace Inspector is an initial local visual surface for reviewing selected module snapshots. It is an ordinary self-contained HTML file, not a hosted product or a downloadable SimContext Studio desktop application. It uses the same explicit reviewed workspace plan and exact pinned module manifests as [the workspace CLI/SDK](workspace-map.md).

## Generate and open

After building the SDK, from the repository root:

```sh
node dist/cli/index.js --inspect-workspace examples/workspace-map/workspace.json workspace-inspector.html core examples/workspace-map/core.json services examples/workspace-map/services.json client examples/workspace-map/client.json
```

Open the new `workspace-inspector.html` file in your browser. Use a new writable `.html` filename; the command creates it exclusively and refuses to overwrite an existing file (including an existing symlink). Missing/rejected inputs cause no output creation. The installed package supports the same command via its local `simcontext` executable. Explicit plan and module artifact filenames are startup inputs; the browser cannot choose or read additional filesystem paths.

The authored Harbor fixture contains **3 reviewed modules and 46 qualified resources**. In the resource search, enter `core/storage`: the neighborhood map and detail lists show its direct prerequisite `core/state`, direct dependent `services/inventory` and six transitive dependents, including `client/inventory`. Module and resource IDs remain separate even when local identifiers overlap.

SDK: `generateWorkspaceInspectorHtml(plan, [{moduleId,snapshot},...])` returns the complete HTML string in memory. It does not write a file, open a browser, change the selected snapshots or start a service.

## What the visual report shows

- Compact workspace summary: selected module/resource counts, declared cross-module links, graph health and blocked count. Module cards filter the resource list and show project and abbreviated snapshot pins (full pin available in the tooltip/accessibility label; full plan identity in footer).
- Search qualified IDs or resource kinds, optionally within one selected module. Select by click or keyboard. Clearing resets the filter; an empty search shows no resource selected. Selecting a neighbor outside the active filter keeps the filter and clearly labels the inspected resource as outside that filter.
- Direct dependency neighborhood diagram with arrows in the declared **consumer → prerequisite** direction. In the diagram only the first eight sorted direct neighbors on each side are drawn to keep it readable; full direct lists appear below and omitted diagram counts are disclosed. Keyboard-accessible nodes and detail buttons navigate to the selected resource. On narrow screens scroll the diagram horizontally; the other panels fit a single column.
- Direct prerequisites/dependents and disjoint transitive prerequisite/dependent lists, only within a valid selected graph. Invalid reviewed graph still shows declared direct links and exact diagnostic totals/samples but explicitly withholds transitive impact. Loadability is a property of the selected declared graph, not proof that a running project builds or starts.
- Light/dark theme switch with system preference initially, visible keyboard focus, text status and responsive panels. No external fonts, libraries or remote assets.

The report is static. It does not refresh or certify on-disk source, live server, semantic calls, actual runtime dependencies, repository completeness or Git authenticity. The graph is limited to explicitly reviewed modules (workspace bounds: 2–8 nonempty manifests, 128 resources, 128 reviewed cross-module links). Resource descriptions, config, docs, source bodies, relative/absolute source paths and handoff notes are not embedded. Qualified resource IDs and module/project/snapshot pins are still project metadata; review the report before sharing.

## Local safety and checks

The generated HTML is limited to 512 KiB. The fixed embedded script reads an escaped JSON data element, renders with DOM text/element APIs and computes navigation over the bounded selected graph. No dynamic evaluation, remote scripts or browser-origin network calls. A restrictive document CSP allows only the hashes of the fixed script and stylesheet and blocks connections, external resources and form submission. A generated HTML document is still a local artifact, not a signed or tamper-proof file; do not run an untrusted modified copy.

Portable Node/installed-package tests check exact graph evidence, deterministic generation, fixed script/style hashes, script compilation, exclusion of arbitrary manifest text/invalid identities, invalid graph diagnostics and CLI no-overwrite behavior. The optional browser smoke in the source checkout also tests real DOM interaction, keyboard selection, themes, mobile overflow, correct cross-module impact, invalid graph warnings, no page errors and no network requests:

```sh
npm run build
python scripts/smoke-workspace-inspector.py
```

Requires Python Playwright and an already installed local Chromium executable; set `SIMCONTEXT_CHROMIUM_EXECUTABLE` if needed. It does not install browsers or publish anything. Optionally pass `--screenshots <new-directory>` to save local desktop dark/light and mobile screenshots. The source checkout's browser test is separate from the portable default Node suite. The workspace inspector was actually exercised in local headless Chromium at desktop 1440×1000 and mobile 390×844; this is not a formal external accessibility or cross-browser certification.

The existing single-manifest `--inspect` output and separate MCP tools remain unchanged. Shared source-index visualization, live editor embedding and a polished desktop Studio application are separate future milestones.

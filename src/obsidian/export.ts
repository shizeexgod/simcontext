import { lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ProjectManifest, ProjectResource } from '../contracts/index.js';
import { analyzeGraph } from '../project/graph.js';
import { analyzeImpact } from '../project/impact.js';

const KIND_COLORS: Record<string, string> = {
  'server-script': '1',
  'client-ui': '2',
  shared: '3',
  service: '4',
  configuration: '5',
  asset: '6',
};

function noteName(id: string): string {
  return id.replace(/[^a-z0-9_-]/gi, '-');
}

function yamlList(items: string[]): string {
  if (!items.length) return ' []';
  return '\n' + items.map(i => `  - ${i}`).join('\n');
}

function mermaidFor(resources: readonly ProjectResource[], highlight?: string): string {
  const lines = ['```mermaid', 'graph TD'];
  for (const r of resources) {
    const label = `${r.id}<br/>${r.kind}`;
    lines.push(`  ${noteName(r.id)}["${label}"]`);
  }
  for (const r of resources) {
    for (const dep of r.dependencies) {
      lines.push(`  ${noteName(dep)} --> ${noteName(r.id)}`);
    }
  }
  if (highlight) lines.push(`  style ${noteName(highlight)} fill:#3d2a1f,stroke:#f0883e`);
  lines.push('```');
  return lines.join('\n');
}

function resourceNote(r: ProjectResource, manifest: ProjectManifest): string {
  const impact = analyzeImpact(manifest.resources, r.id);
  const deps = r.dependencies;
  const docs = manifest.documentation.filter(d => d.id === r.id);
  const docBlock = docs.length
    ? docs.map(d => `### ${d.title} (${d.language})\n\n${d.excerpt}`).join('\n\n')
    : '_No documentation excerpts in this snapshot._';
  const related = manifest.resources.filter(x => x.id !== r.id && (x.dependencies.includes(r.id) || r.dependencies.includes(x.id)));
  return `---
id: ${r.id}
kind: ${r.kind}
version: "${r.version}"
depends_on:${yamlList(deps)}
affects:${yamlList(impact.allAffected)}
tags:
  - simcontext
  - resource
  - kind/${r.kind}
cssclasses:
  - simcontext-resource
---

# ${r.id}

${r.description}

> [!info] Kind
> \`${r.kind}\` · version \`${r.version}\`

## Depends on

${deps.length ? deps.map(d => `- [[resources/${noteName(d)}|${d}]]`).join('\n') : '_None. This is a root resource._'}

## Affects if changed

${impact.allAffected.length ? impact.allAffected.map(id => `- [[resources/${noteName(id)}|${id}]]`).join('\n') : '_No downstream resources._'}

## Local graph

${mermaidFor(manifest.resources.filter(x => x.id === r.id || deps.includes(x.id) || impact.directlyAffected.includes(x.id) || x.dependencies.includes(r.id)), r.id)}

## Documentation

${docBlock}

## Related

${related.length ? related.map(x => `- [[resources/${noteName(x.id)}|${x.id}]]`).join('\n') : '_None._'}
`;
}

function layersOf(manifest: ProjectManifest): { layers: string[][]; blocked: string[] } {
  const graph = analyzeGraph(manifest.resources);
  const remaining = new Set(graph.loadOrder);
  const deps = new Map(manifest.resources.map(r => [r.id, r.dependencies.filter(d => remaining.has(d) || graph.loadOrder.includes(d))]));
  const layers: string[][] = [];
  const placed = new Set<string>();
  while (placed.size < graph.loadOrder.length) {
    const layer = graph.loadOrder.filter(id => !placed.has(id) && deps.get(id)!.every(d => placed.has(d) || !graph.loadOrder.includes(d)));
    if (!layer.length) break;
    layers.push(layer);
    for (const id of layer) placed.add(id);
  }
  return { layers, blocked: graph.blocked };
}

function fileNode(id: string, x: number, y: number, kind: string): object {
  return {
    id: `n-${id}`,
    type: 'file',
    file: `resources/${noteName(id)}.md`,
    x, y, width: 240, height: 120,
    color: KIND_COLORS[kind] ?? '0',
  };
}

function canvas(manifest: ProjectManifest): string {
  const byId = new Map(manifest.resources.map(r => [r.id, r]));
  const { layers, blocked } = layersOf(manifest);
  const nodes: object[] = [];
  const edges: object[] = [];
  const pos = new Map<string, { x: number; y: number }>();

  nodes.push({
    id: 'title',
    type: 'text',
    text: `# ${manifest.project.name}\n\nLoad-order layers. Edge = depends on (top → bottom).`,
    x: 0, y: -140, width: 520, height: 90, color: '0',
  });

  layers.forEach((layer, li) => {
    const y = li * 220;
    const width = Math.max(280, layer.length * 270);
    nodes.push({
      id: `layer-${li}`,
      type: 'group',
      x: -20,
      y: y - 30,
      width,
      height: 180,
      label: `Layer ${li}${li === 0 ? ' · roots' : ''}`,
    });
    layer.forEach((id, i) => {
      const x = i * 270;
      pos.set(id, { x, y });
      nodes.push(fileNode(id, x, y, byId.get(id)?.kind ?? 'shared'));
    });
  });

  if (blocked.length) {
    const y = layers.length * 220;
    nodes.push({
      id: 'blocked-group',
      type: 'group',
      x: -20, y: y - 30,
      width: Math.max(280, blocked.length * 270),
      height: 180,
      label: 'Blocked (cycle or missing dep)',
      color: '1',
    });
    blocked.forEach((id, i) => {
      const x = i * 270;
      pos.set(id, { x, y });
      nodes.push(fileNode(id, x, y, byId.get(id)?.kind ?? 'shared'));
    });
  }

  let ei = 0;
  for (const r of manifest.resources) {
    for (const dep of r.dependencies) {
      if (!pos.has(dep) || !pos.has(r.id)) continue;
      edges.push({
        id: `e-${ei++}`,
        fromNode: `n-${dep}`,
        fromSide: 'bottom',
        toNode: `n-${r.id}`,
        toSide: 'top',
      });
    }
  }
  return JSON.stringify({ nodes, edges }, null, 2);
}

function impactCanvas(manifest: ProjectManifest): string {
  const byId = new Map(manifest.resources.map(r => [r.id, r]));
  const ranked = manifest.resources
    .map(r => ({ id: r.id, n: analyzeImpact(manifest.resources, r.id).allAffected.length }))
    .sort((a, b) => b.n - a.n || a.id.localeCompare(b.id))
    .slice(0, 6);

  const nodes: object[] = [{
    id: 'title',
    type: 'text',
    text: '# Impact map\n\nTop resources by downstream count. Edges = affects.',
    x: 0, y: -140, width: 480, height: 90, color: '0',
  }];
  const edges: object[] = [];
  let ei = 0;

  ranked.forEach((item, col) => {
    const x = col * 300;
    const impact = analyzeImpact(manifest.resources, item.id);
    nodes.push({
      id: `g-${item.id}`,
      type: 'group',
      x: x - 20,
      y: -20,
      width: 260,
      height: 160 + impact.allAffected.length * 140,
      label: `${item.id} · ${item.n} affected`,
    });
    nodes.push(fileNode(item.id, x, 0, byId.get(item.id)?.kind ?? 'shared'));
    impact.allAffected.forEach((id, i) => {
      const y = 160 + i * 140;
      nodes.push({
        ...fileNode(id, x, y, byId.get(id)?.kind ?? 'shared'),
        id: `n-${item.id}-${id}`,
      });
      edges.push({
        id: `e-${ei++}`,
        fromNode: `n-${item.id}`,
        fromSide: 'bottom',
        toNode: `n-${item.id}-${id}`,
        toSide: 'top',
        label: 'affects',
      });
    });
  });
  return JSON.stringify({ nodes, edges }, null, 2);
}

function graphSettings(): string {
  return JSON.stringify({
    collapseFilter: false,
    search: '',
    showTags: true,
    showAttachments: false,
    hideUnresolved: false,
    showOrphans: true,
    collapseColorGroups: false,
    colorGroups: [
      { query: 'tag:#kind/server-script', color: { a: 1, rgb: 5767168 } },
      { query: 'tag:#kind/client-ui', color: { a: 1, rgb: 2201331 } },
      { query: 'tag:#kind/shared', color: { a: 1, rgb: 16761856 } },
      { query: 'tag:#kind/service', color: { a: 1, rgb: 11206570 } },
      { query: 'tag:#kind/configuration', color: { a: 1, rgb: 8421504 } },
      { query: 'tag:#kind/asset', color: { a: 1, rgb: 16744448 } },
    ],
    collapseDisplay: false,
    showArrow: true,
    textFadeMultiplier: 0,
    nodeSizeMultiplier: 1.2,
    lineSizeMultiplier: 1,
    collapseForces: true,
    centerStrength: 0.5,
    repelStrength: 12,
    linkStrength: 1,
    linkDistance: 180,
    scale: 1,
  }, null, 2);
}

export interface ObsidianExportResult {
  files: number;
  index: string;
  canvas: string;
  impactCanvas: string;
  vaultDir: string;
}

export class ObsidianDestinationError extends Error {
  constructor() {
    super('Obsidian snapshot destination must be a new or empty directory, not an existing vault, file or symbolic link.');
    this.name = 'ObsidianDestinationError';
  }
}

function prepareVaultDirectory(outDir: string): void {
  // Reject an existing vault before creating any of its children.
  // lstat, rather than stat, also rejects symlink/junction destinations.
  const existing = lstatSync(outDir, { throwIfNoEntry: false });
  if (existing && (!existing.isDirectory() || existing.isSymbolicLink())) throw new ObsidianDestinationError();
  if (existing && readdirSync(outDir).length > 0) throw new ObsidianDestinationError();
  if (!existing) mkdirSync(outDir, { recursive: true });
  // Do not adopt pre-existing child directories. Exclusive file creation below
  // also prevents accidental overwrites even if a file appears during export.
  mkdirSync(join(outDir, 'resources'));
  mkdirSync(join(outDir, 'kinds'));
  mkdirSync(join(outDir, '.obsidian'));
  mkdirSync(join(outDir, '.obsidian/snippets'));
}

function writeNewFile(path: string, content: string): void {
  writeFileSync(path, content, { encoding: 'utf8', flag: 'wx' });
}

export function exportObsidianVault(manifest: ProjectManifest, outDir: string): ObsidianExportResult {
  outDir = resolve(outDir);
  prepareVaultDirectory(outDir);

  const graph = analyzeGraph(manifest.resources);
  let files = 0;

  for (const r of manifest.resources) {
    writeNewFile(join(outDir, 'resources', `${noteName(r.id)}.md`), resourceNote(r, manifest));
    files++;
  }

  const kinds = [...new Set(manifest.resources.map(r => r.kind))].sort();
  for (const kind of kinds) {
    const members = manifest.resources.filter(r => r.kind === kind);
    const body = `---
tags:
  - simcontext
  - kind-index
kind: ${kind}
---

# ${kind}

${members.map(r => `- [[resources/${noteName(r.id)}|${r.id}]] — ${r.description}`).join('\n')}

## Graph

${mermaidFor(members)}
`;
    writeNewFile(join(outDir, 'kinds', `${kind}.md`), body);
    files++;
  }

  const order = graph.loadOrder.map(id => `[[resources/${noteName(id)}|${id}]]`).join(' → ') || '_(none)_';
  const links = manifest.resources.map(r => `- [[resources/${noteName(r.id)}|${r.id}]] (\`${r.kind}\`)`).join('\n');
  const index = `---
tags:
  - simcontext
  - index
project: "${manifest.project.name.replace(/"/g, '')}"
cssclasses:
  - simcontext-index
---

# ${manifest.project.name}

Static SimContext snapshot for Obsidian. Not a live server.

| | |
|---|---|
| Resources | ${manifest.resources.length} |
| Graph valid | ${graph.valid} |
| Cycles | ${graph.cycles.length} |
| Missing deps | ${graph.missing.length} |
| Docs | ${manifest.documentation.length} |

## Open the graph

- **Graph view:** \`[[SimContext]]\` is linked to every resource. Open Graph view (Ctrl/Cmd+G).
- **Canvas:** [[Resource Graph.canvas]] — load-order layers.\n- **Impact:** [[Impact Map.canvas]] — top resources by downstream count.\n- **Agents:** [[Agent Guide]] — how to combine this vault with MCP tools.
- **By kind:** ${kinds.map(k => `[[kinds/${k}|${k}]]`).join(' · ')}

## Load order

${order}

## Full graph

${mermaidFor(manifest.resources)}

## Resources

${links}

## Dataview

If the Dataview plugin is installed:

\`\`\`dataview
TABLE kind, version, length(depends_on) AS deps
FROM #resource
SORT kind, id
\`\`\`

\`\`\`dataview
TABLE affects
FROM #resource
WHERE length(affects) > 0
\`\`\`
`;
  writeNewFile(join(outDir, 'SimContext.md'), index);
  files++;

  const canvasPath = join(outDir, 'Resource Graph.canvas');
  writeNewFile(canvasPath, canvas(manifest));
  files++;
  const impactPath = join(outDir, 'Impact Map.canvas');
  writeNewFile(impactPath, impactCanvas(manifest));
  files++;

  writeNewFile(join(outDir, '.obsidian', 'graph.json'), graphSettings());
  writeNewFile(join(outDir, '.obsidian', 'app.json'), JSON.stringify({
    defaultViewMode: 'source',
    livePreview: true,
    showLineNumber: false,
    readableLineLength: true,
  }, null, 2));
  writeNewFile(join(outDir, '.obsidian', 'appearance.json'), JSON.stringify({
    enabledCssSnippets: ['simcontext'],
    baseFontSize: 16,
  }, null, 2));
  writeNewFile(join(outDir, '.obsidian/snippets', 'simcontext.css'), `
.simcontext-resource h1 { border-bottom: 1px solid var(--background-modifier-border); padding-bottom: 0.3em; }
.simcontext-index table { font-size: 0.95em; }
.callout[data-callout="info"] { --callout-color: 88, 166, 255; }
`.trim() + '\n');
  files += 4;

  const queries = `---
tags:
  - simcontext
  - queries
---

# Queries

Useful starting points. Dataview blocks need the Dataview community plugin.

## Roots (no dependencies)

\`\`\`dataview
LIST
FROM #resource
WHERE !depends_on OR length(depends_on) = 0
\`\`\`

## Most connected

\`\`\`dataview
TABLE length(affects) AS downstream, kind
FROM #resource
SORT length(affects) DESC
LIMIT 10
\`\`\`
`;
  writeNewFile(join(outDir, 'Queries.md'), queries);
  files++;
  const guide = `---
tags:
  - simcontext
  - agent-guide
---

# Agent guide

How an AI coding agent should use this vault together with the SimContext MCP tools.

## Before editing

1. Call \`get_agent_briefing\` (optionally with the task query).
2. Note \`highestImpact\` — resources with the largest downstream count.
3. If you will change one of them, call \`analyze_impact\` with that id.
4. Use \`get_adaptive_context\` to pull only the relevant notes, not the whole project.

## In Obsidian

- [[Resource Graph.canvas]] — load-order layers. Change a lower layer only after checking who depends on it.
- [[Impact Map.canvas]] — visual blast radius.
- Resource notes list **Depends on** and **Affects if changed**.

## Rules

- This vault is a static snapshot. It is not a live server.
- Do not invent resources that are not in the index.
- Prefer the MCP tools for machine-readable answers; use the vault to inspect structure.
`;
  writeNewFile(join(outDir, 'Agent Guide.md'), guide);
  files++;


  return { files, index: join(outDir, 'SimContext.md'), canvas: canvasPath, impactCanvas: impactPath, vaultDir: outDir };
}

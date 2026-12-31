import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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

function canvas(manifest: ProjectManifest): string {
  const resources = manifest.resources;
  const nodes: object[] = [];
  const edges: object[] = [];
  const pos = new Map<string, { x: number; y: number }>();
  resources.forEach((r, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    pos.set(r.id, { x: col * 320, y: row * 200 });
  });
  for (const r of resources) {
    const p = pos.get(r.id)!;
    nodes.push({
      id: `n-${r.id}`,
      type: 'file',
      file: `resources/${noteName(r.id)}.md`,
      x: p.x,
      y: p.y,
      width: 260,
      height: 140,
      color: KIND_COLORS[r.kind] ?? '0',
    });
  }
  let ei = 0;
  for (const r of resources) {
    for (const dep of r.dependencies) {
      if (!pos.has(dep)) continue;
      edges.push({
        id: `e-${ei++}`,
        fromNode: `n-${dep}`,
        fromSide: 'bottom',
        toNode: `n-${r.id}`,
        toSide: 'top',
        label: 'depends',
      });
    }
  }
  nodes.unshift({
    id: 'title',
    type: 'text',
    text: `# ${manifest.project.name}\n\nSimContext resource graph. Edges mean "depends on".`,
    x: -40,
    y: -160,
    width: 480,
    height: 100,
    color: '0',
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
  vaultDir: string;
}

export function exportObsidianVault(manifest: ProjectManifest, outDir: string): ObsidianExportResult {
  mkdirSync(join(outDir, 'resources'), { recursive: true });
  mkdirSync(join(outDir, 'kinds'), { recursive: true });
  mkdirSync(join(outDir, '.obsidian'), { recursive: true });
  mkdirSync(join(outDir, '.obsidian/snippets'), { recursive: true });

  const graph = analyzeGraph(manifest.resources);
  let files = 0;

  for (const r of manifest.resources) {
    writeFileSync(join(outDir, 'resources', `${noteName(r.id)}.md`), resourceNote(r, manifest), 'utf8');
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
    writeFileSync(join(outDir, 'kinds', `${kind}.md`), body, 'utf8');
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
- **Canvas:** [[Resource Graph.canvas]] — laid-out nodes and dependency edges.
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
  writeFileSync(join(outDir, 'SimContext.md'), index, 'utf8');
  files++;

  const canvasPath = join(outDir, 'Resource Graph.canvas');
  writeFileSync(canvasPath, canvas(manifest), 'utf8');
  files++;

  writeFileSync(join(outDir, '.obsidian', 'graph.json'), graphSettings(), 'utf8');
  writeFileSync(join(outDir, '.obsidian', 'app.json'), JSON.stringify({
    defaultViewMode: 'source',
    livePreview: true,
    showLineNumber: false,
    readableLineLength: true,
  }, null, 2), 'utf8');
  writeFileSync(join(outDir, '.obsidian', 'appearance.json'), JSON.stringify({
    enabledCssSnippets: ['simcontext'],
    baseFontSize: 16,
  }, null, 2), 'utf8');
  writeFileSync(join(outDir, '.obsidian/snippets', 'simcontext.css'), `
.simcontext-resource h1 { border-bottom: 1px solid var(--background-modifier-border); padding-bottom: 0.3em; }
.simcontext-index table { font-size: 0.95em; }
.callout[data-callout="info"] { --callout-color: 88, 166, 255; }
`.trim() + '\n', 'utf8');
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
  writeFileSync(join(outDir, 'Queries.md'), queries, 'utf8');
  files++;

  return { files, index: join(outDir, 'SimContext.md'), canvas: canvasPath, vaultDir: outDir };
}

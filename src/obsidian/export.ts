import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ProjectManifest, ProjectResource } from '../contracts/index.js';
import { analyzeGraph } from '../project/graph.js';
import { analyzeImpact } from '../project/impact.js';

function noteName(id: string): string {
  return id.replace(/[^a-z0-9_-]/gi, '-');
}

function resourceNote(r: ProjectResource, manifest: ProjectManifest): string {
  const deps = r.dependencies.map(d => `[[${noteName(d)}]]`).join(', ') || '_(none)_';
  const impact = analyzeImpact(manifest.resources, r.id);
  const affected = impact.allAffected.map(id => `[[${noteName(id)}]]`).join(', ') || '_(none)_';
  const docs = manifest.documentation.filter(d => d.id === r.id);
  const docBlock = docs.length
    ? docs.map(d => `### ${d.title} (${d.language})\n\n${d.excerpt}`).join('\n\n')
    : '_No documentation excerpts in this snapshot._';
  return `---
id: ${r.id}
kind: ${r.kind}
version: ${r.version}
tags:
  - simcontext
  - resource
  - ${r.kind}
---

# ${r.id}

${r.description}

## Depends on

${deps}

## Affects if changed

${affected}

## Documentation

${docBlock}
`;
}

export function exportObsidianVault(manifest: ProjectManifest, outDir: string): { files: number; index: string } {
  mkdirSync(outDir, { recursive: true });
  mkdirSync(join(outDir, 'resources'), { recursive: true });

  const graph = analyzeGraph(manifest.resources);
  let files = 0;

  for (const r of manifest.resources) {
    const path = join(outDir, 'resources', `${noteName(r.id)}.md`);
    writeFileSync(path, resourceNote(r, manifest), 'utf8');
    files++;
  }

  const links = manifest.resources.map(r => `- [[resources/${noteName(r.id)}|${r.id}]] (${r.kind})`).join('\n');
  const order = graph.loadOrder.map(id => `[[resources/${noteName(id)}|${id}]]`).join(' → ') || '_(none)_';
  const index = `---
tags:
  - simcontext
  - index
project: ${manifest.project.name}
---

# ${manifest.project.name}

SimContext snapshot. Static export for Obsidian. Not a live server.

- Resources: ${manifest.resources.length}
- Graph valid: ${graph.valid}
- Cycles: ${graph.cycles.length}
- Missing: ${graph.missing.length}

## Load order

${order}

## Resources

${links}

## How to use

Open this folder as an Obsidian vault (or drop it into an existing one). Dependency links are wikilinks. Graph view will show the resource network.
`;
  writeFileSync(join(outDir, 'SimContext.md'), index, 'utf8');
  files++;
  return { files, index: join(outDir, 'SimContext.md') };
}

import type { ResourceGraph, ProjectResource } from '../contracts/index.js';

export function generateInspectorHtml(
  graph: ResourceGraph,
  resources: readonly ProjectResource[] = [],
  title = 'SimContext Inspector'
): string {
  const resourceMap = new Map(resources.map(r => [r.id, r]));
  const allIds = [...new Set([...graph.loadOrder, ...graph.blocked, ...resources.map(r => r.id)])].sort();

  const mermaidLines: string[] = ['graph TD'];
  for (const id of allIds) {
    const r = resourceMap.get(id);
    const label = r ? `${id}<br/><small>${r.kind}</small>` : id;
    const style = graph.blocked.includes(id) ? ':::blocked' : ':::ok';
    mermaidLines.push(`  ${id}["${label}"]${style}`);
  }
  for (const r of resources) {
    for (const dep of r.dependencies) {
      if (allIds.includes(dep)) mermaidLines.push(`  ${dep} --> ${r.id}`);
    }
  }
  const mermaid = mermaidLines.join('\n');

  const sequence = graph.loadOrder.length ? graph.loadOrder.join(' → ') : '(none)';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"></script>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0f1117; color: #e6edf3; padding: 24px; margin: 0; }
  h1 { font-size: 22px; font-weight: 600; }
  .meta { color: #8b949e; font-size: 14px; margin: 8px 0 20px; }
  .mermaid { background: #161b22; border-radius: 12px; padding: 16px; }
  .blocked { stroke: #f85149 !important; }
  .ok { stroke: #3fb950 !important; }
</style>
</head>
<body>
<h1>${title}</h1>
<p class="meta">Valid: <strong>${graph.valid}</strong> · Resources: ${graph.resourceCount} · Load order: ${sequence}</p>
<div class="mermaid">
${mermaid}
</div>
${graph.cycles.length ? `<p class="meta">Cycles: ${graph.cycles.map(c => c.join(' → ')).join('; ')}</p>` : ''}
${graph.missing.length ? `<p class="meta">Missing dependencies: ${graph.missing.map(m => `${m.resourceId} → ${m.dependencyId}`).join(', ')}</p>` : ''}
<p class="meta">Static snapshot only. No live server. Graph shows declared dependencies.</p>
<script>
  mermaid.initialize({ startOnLoad: true, theme: 'dark', securityLevel: 'loose' });
</script>
</body>
</html>`;
}

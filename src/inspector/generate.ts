import type { ResourceGraph } from '../contracts/index.js';

export function generateInspectorHtml(graph: ResourceGraph, title = 'SimContext Inspector'): string {
  const nodes = [...new Set([...graph.loadOrder, ...graph.blocked])].map(id => ({
    id,
    status: graph.blocked.includes(id) ? 'blocked' : 'ok',
  }));
  const edges: Array<{from: string; to: string}> = [];
  // Simple edge reconstruction is not stored; show load order as a sequence for now.
  const sequence = graph.loadOrder.map((id, i) => i === 0 ? id : `→ ${id}`).join(' ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>
  body { font-family: system-ui, sans-serif; background: #0f1117; color: #e6edf3; padding: 24px; }
  .node { display: inline-block; margin: 6px; padding: 8px 14px; border-radius: 8px; background: #21262d; border: 1px solid #30363d; }
  .blocked { border-color: #f85149; color: #ffa198; }
  .ok { border-color: #3fb950; }
  .meta { color: #8b949e; font-size: 14px; margin-top: 16px; }
  h1 { font-size: 20px; }
</style>
</head>
<body>
<h1>${title}</h1>
<p class="meta">Valid: ${graph.valid} · Resources: ${graph.resourceCount} · Load order: ${sequence || '(none)'}</p>
<div>
${nodes.map(n => `<span class="node ${n.status}">${n.id}</span>`).join('')}
</div>
${graph.cycles.length ? `<p class="meta">Cycles: ${graph.cycles.map(c => c.join(' → ')).join('; ')}</p>` : ''}
${graph.missing.length ? `<p class="meta">Missing: ${graph.missing.map(m => m.resourceId + '→' + m.dependencyId).join(', ')}</p>` : ''}
<p class="meta">Static snapshot only. No live server.</p>
</body>
</html>`;
}

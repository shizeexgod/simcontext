import type { ResourceGraph, ProjectResource } from '../contracts/index.js';

export function generateInspectorHtml(
  graph: ResourceGraph,
  resources: readonly ProjectResource[] = [],
  title = 'SimContext Inspector'
): string {
  const resourceMap = new Map(resources.map(r => [r.id, r]));
  const allIds = [...new Set([...graph.loadOrder, ...graph.blocked, ...resources.map(r => r.id)])].sort();

  // Build simple adjacency for layout
  const edges: Array<{ from: string; to: string }> = [];
  for (const r of resources) {
    for (const dep of r.dependencies) {
      if (allIds.includes(dep) && allIds.includes(r.id)) edges.push({ from: dep, to: r.id });
    }
  }

  // Deterministic layered layout by load order / blocked
  const order = [...graph.loadOrder, ...graph.blocked.filter(id => !graph.loadOrder.includes(id))];
  const pos = new Map<string, { x: number; y: number }>();
  order.forEach((id, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    pos.set(id, { x: 80 + col * 180, y: 60 + row * 100 });
  });
  // Fallback for any missing
  allIds.forEach((id, i) => {
    if (!pos.has(id)) pos.set(id, { x: 80 + (i % 4) * 180, y: 60 + Math.floor(i / 4) * 100 });
  });

  const width = 800;
  const height = Math.max(300, 80 + Math.ceil(allIds.length / 4) * 100);

  const edgeSvg = edges.map(e => {
    const a = pos.get(e.from)!;
    const b = pos.get(e.to)!;
    return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#484f58" stroke-width="1.5" marker-end="url(#arrow)"/>`;
  }).join('\n');

  const nodeSvg = allIds.map(id => {
    const p = pos.get(id)!;
    const r = resourceMap.get(id);
    const blocked = graph.blocked.includes(id);
    const fill = blocked ? '#3d1f1f' : '#1c2d1c';
    const stroke = blocked ? '#f85149' : '#3fb950';
    const kind = r?.kind ?? '';
    return `
      <g>
        <rect x="${p.x - 60}" y="${p.y - 22}" width="120" height="44" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <text x="${p.x}" y="${p.y - 2}" text-anchor="middle" fill="#e6edf3" font-size="12" font-family="system-ui,sans-serif">${id}</text>
        <text x="${p.x}" y="${p.y + 14}" text-anchor="middle" fill="#8b949e" font-size="10" font-family="system-ui,sans-serif">${kind}</text>
      </g>`;
  }).join('\n');

  const sequence = graph.loadOrder.length ? graph.loadOrder.join(' → ') : '(none)';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0f1117; color: #e6edf3; padding: 24px; margin: 0; }
  h1 { font-size: 22px; font-weight: 600; }
  .meta { color: #8b949e; font-size: 14px; margin: 8px 0 16px; }
  svg { background: #161b22; border-radius: 12px; display: block; max-width: 100%; }
</style>
</head>
<body>
<h1>${title}</h1>
<p class="meta">Valid: <strong>${graph.valid}</strong> · Resources: ${graph.resourceCount} · Load order: ${sequence}</p>
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
      <path d="M0,0 L0,6 L8,3 z" fill="#484f58"/>
    </marker>
  </defs>
  ${edgeSvg}
  ${nodeSvg}
</svg>
${graph.cycles.length ? `<p class="meta">Cycles: ${graph.cycles.map(c => c.join(' → ')).join('; ')}</p>` : ''}
${graph.missing.length ? `<p class="meta">Missing dependencies: ${graph.missing.map(m => `${m.resourceId} → ${m.dependencyId}`).join(', ')}</p>` : ''}
<p class="meta">Static snapshot only. No live server. Fully local — no external scripts or CDN.</p>
</body>
</html>`;
}

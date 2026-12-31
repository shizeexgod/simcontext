import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseManifest } from '../dist/project/manifest.js';
import { SnapshotAdapter } from '../dist/adapters/snapshot.js';
import { exportObsidianVault } from '../dist/obsidian/export.js';

test('agent briefing and impact tools work on harbor', async () => {
  const snap = parseManifest(readFileSync(new URL('../examples/harbor-project.json', import.meta.url)));
  const adapter = new SnapshotAdapter(snap);
  const impact = await adapter.invoke('analyze_impact', { resourceId: 'core' }, new AbortController().signal);
  assert.ok(impact.data.allAffected.includes('hud'));
  const brief = await adapter.invoke('get_agent_briefing', { query: 'inventory' }, new AbortController().signal);
  assert.equal(brief.data.graphValid, true);
  assert.ok(brief.data.suggestedResources.length > 0);
  assert.ok(brief.data.exactTokens > 0);
  assert.ok(brief.data.highestImpact.length > 0);
  assert.equal(brief.data.highestImpact[0].resourceId, 'core');
  assert.ok(brief.data.highestImpact[0].affectedCount >= 3);
  assert.match(brief.data.note, /analyze_impact/);
});

test('obsidian vault has notes, canvas, mermaid, dataview, graph settings', () => {
  const snap = parseManifest(readFileSync(new URL('../examples/harbor-project.json', import.meta.url)));
  const dir = mkdtempSync(join(tmpdir(), 'simcontext-obsidian-'));
  const result = exportObsidianVault(snap.manifest, dir);

  assert.ok(result.files >= 10);
  assert.ok(existsSync(join(dir, 'SimContext.md')));
  assert.ok(existsSync(join(dir, 'Resource Graph.canvas')));
  assert.ok(existsSync(join(dir, 'Impact Map.canvas')));
  assert.ok(existsSync(join(dir, 'Queries.md')));
  assert.ok(existsSync(join(dir, 'Agent Guide.md')));
  assert.ok(existsSync(join(dir, 'resources', 'core.md')));
  assert.ok(existsSync(join(dir, 'kinds', 'shared.md')));
  assert.ok(existsSync(join(dir, '.obsidian', 'graph.json')));
  assert.ok(existsSync(join(dir, '.obsidian/snippets', 'simcontext.css')));

  const index = readFileSync(join(dir, 'SimContext.md'), 'utf8');
  assert.match(index, /```mermaid/);
  assert.match(index, /dataview/);
  assert.match(index, /Resource Graph\.canvas/);

  const inventory = readFileSync(join(dir, 'resources', 'inventory.md'), 'utf8');
  assert.match(inventory, /depends_on:/);
  assert.match(inventory, /\[\[resources\/core\|core\]\]/);
  assert.match(inventory, /```mermaid/);
  assert.match(inventory, /kind\/server-script/);

  const canvas = JSON.parse(readFileSync(join(dir, 'Resource Graph.canvas'), 'utf8'));
  assert.ok(Array.isArray(canvas.nodes) && canvas.nodes.length >= 4);
  assert.ok(Array.isArray(canvas.edges) && canvas.edges.length >= 3);
  assert.ok(canvas.nodes.some(n => n.type === 'file' && n.file === 'resources/core.md'));
  assert.ok(canvas.nodes.some(n => n.type === 'group' && String(n.label).includes('Layer')));
  assert.ok(canvas.edges.some(e => e.fromNode && e.toNode));

  const impact = JSON.parse(readFileSync(join(dir, 'Impact Map.canvas'), 'utf8'));
  assert.ok(impact.nodes.some(n => n.type === 'group' && String(n.label).includes('affected')));
  assert.ok(impact.edges.some(e => e.label === 'affects'));

  const graph = JSON.parse(readFileSync(join(dir, '.obsidian', 'graph.json'), 'utf8'));
  assert.equal(graph.showArrow, true);
  assert.ok(graph.colorGroups.length >= 4);

  rmSync(dir, { recursive: true, force: true });
});

test('obsidian export on large example produces kind indexes', () => {
  const snap = parseManifest(readFileSync(new URL('../examples/large-project.json', import.meta.url)));
  const dir = mkdtempSync(join(tmpdir(), 'simcontext-obsidian-large-'));
  const result = exportObsidianVault(snap.manifest, dir);
  assert.ok(result.files > 15);
  assert.ok(existsSync(join(dir, 'kinds')));
  const canvas = JSON.parse(readFileSync(result.canvas, 'utf8'));
  assert.ok(canvas.nodes.filter(n => n.type === 'file').length === snap.manifest.resources.length);
  rmSync(dir, { recursive: true, force: true });
});

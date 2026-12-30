import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseManifest } from '../dist/project/manifest.js';
import { analyzeGraph } from '../dist/project/graph.js';
import { selectAdaptiveContext } from '../dist/context/adaptive.js';
import { SnapshotAdapter } from '../dist/adapters/snapshot.js';

test('godot-style exporter produces valid manifest with correct order', () => {
  const dir = mkdtempSync(join(tmpdir(), 'simcontext-godot-'));
  const out = join(dir, 'context.json');
  const script = fileURLToPath(new URL('../examples/godot-style/export-manifest.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, out], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Godot-style/);

  const snap = parseManifest(readFileSync(out));
  assert.equal(snap.manifest.project.id, 'godot-rooms');
  assert.equal(snap.manifest.resources.length, 5);
  assert.equal(snap.manifest.documentation.length, 3);

  const graph = analyzeGraph(snap.manifest.resources);
  assert.equal(graph.valid, true);
  const order = graph.loadOrder;
  assert.ok(order.indexOf('core') < order.indexOf('inventory'));
  assert.ok(order.indexOf('inventory') < order.indexOf('quests'));
  assert.ok(order.indexOf('player') < order.indexOf('hud'));
  assert.ok(order.indexOf('quests') < order.indexOf('hud'));

  const adaptive = selectAdaptiveContext(snap.manifest, { query: 'inventory quests', maxResources: 3, maxDocs: 2 });
  assert.ok(adaptive.selectedResources.includes('inventory') || adaptive.selectedResources.includes('quests'));
  assert.equal(adaptive.tokenMethod, 'cl100k_base');
  assert.ok(adaptive.exactTokens > 0);
  assert.ok(adaptive.fullExactTokens >= adaptive.exactTokens);

  const adapter = new SnapshotAdapter(snap);
  assert.equal(adapter.descriptor.mode, 'local-manifest');
  assert.ok(adapter.capabilities.includes('get_adaptive_context'));

  rmSync(dir, { recursive: true, force: true });
});

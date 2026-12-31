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

test('unity-style exporter produces valid asset graph', () => {
  const dir = mkdtempSync(join(tmpdir(), 'simcontext-unity-'));
  const out = join(dir, 'context.json');
  const script = fileURLToPath(new URL('../examples/unity-style/export-manifest.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, out], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Unity-style/);

  const snap = parseManifest(readFileSync(out));
  assert.equal(snap.manifest.project.id, 'unity-sample');
  assert.equal(snap.manifest.resources.length, 5);

  const graph = analyzeGraph(snap.manifest.resources);
  assert.equal(graph.valid, true);
  const order = graph.loadOrder;
  assert.ok(order.indexOf('game-config') < order.indexOf('player-prefab'));
  assert.ok(order.indexOf('game-config') < order.indexOf('inventory-so'));
  assert.ok(order.indexOf('inventory-so') < order.indexOf('quest-system'));
  assert.ok(order.indexOf('quest-system') < order.indexOf('hud'));
  assert.ok(order.indexOf('player-prefab') < order.indexOf('hud'));

  const adaptive = selectAdaptiveContext(snap.manifest, {
    query: 'quest inventory',
    maxResources: 3,
    method: 'keyword-overlap',
  });
  assert.ok(adaptive.selectedResources.includes('quest-system') || adaptive.selectedResources.includes('inventory-so'));
  assert.equal(adaptive.tokenMethod, 'cl100k_base');

  const adapter = new SnapshotAdapter(snap);
  assert.equal(adapter.descriptor.example, true);

  rmSync(dir, { recursive: true, force: true });
});

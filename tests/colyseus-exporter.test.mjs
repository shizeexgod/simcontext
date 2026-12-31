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

test('colyseus-style exporter produces valid room graph', () => {
  const dir = mkdtempSync(join(tmpdir(), 'simcontext-colyseus-'));
  const out = join(dir, 'context.json');
  const script = fileURLToPath(new URL('../examples/colyseus-style/export-manifest.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, out], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Colyseus-style/);

  const snap = parseManifest(readFileSync(out));
  assert.equal(snap.manifest.project.id, 'colyseus-rooms');
  assert.equal(snap.manifest.resources.length, 5);

  const graph = analyzeGraph(snap.manifest.resources);
  assert.equal(graph.valid, true);
  const order = graph.loadOrder;
  assert.ok(order.indexOf('lobby') < order.indexOf('game'));
  assert.ok(order.indexOf('auth') < order.indexOf('game'));
  assert.ok(order.indexOf('game') < order.indexOf('state'));
  assert.ok(order.indexOf('state') < order.indexOf('client'));

  const adaptive = selectAdaptiveContext(snap.manifest, {
    query: 'game room state',
    maxResources: 3,
    method: 'tfidf-lite',
  });
  assert.ok(adaptive.selectedResources.length > 0);
  assert.equal(adaptive.tokenMethod, 'cl100k_base');
  assert.equal(adaptive.provenance.method, 'tfidf-lite+priority');

  const adapter = new SnapshotAdapter(snap);
  assert.ok(adapter.capabilities.includes('get_adaptive_context'));

  rmSync(dir, { recursive: true, force: true });
});

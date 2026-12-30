import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseManifest } from '../dist/project/manifest.js';
import { analyzeGraph } from '../dist/project/graph.js';
import { SnapshotAdapter } from '../dist/adapters/snapshot.js';

test('node-multiplayer exporter produces a valid manifest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'simcontext-export-'));
  const out = join(dir, 'context.json');
  const script = fileURLToPath(new URL('../examples/node-multiplayer/export-manifest.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, out], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Wrote/);

  const raw = readFileSync(out);
  const snap = parseManifest(raw);
  assert.equal(snap.manifest.project.id, 'node-rooms');
  assert.equal(snap.manifest.resources.length, 5);

  const graph = analyzeGraph(snap.manifest.resources);
  assert.equal(graph.valid, true);
  assert.ok(graph.loadOrder.indexOf('core') < graph.loadOrder.indexOf('rooms'));
  assert.ok(graph.loadOrder.indexOf('rooms') < graph.loadOrder.indexOf('state'));

  const adapter = new SnapshotAdapter(snap);
  assert.equal(adapter.descriptor.example, true);
  assert.ok(adapter.descriptor.snapshotId.startsWith('sha256:'));

  rmSync(dir, { recursive: true, force: true });
});

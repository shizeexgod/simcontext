import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseManifest } from '../dist/project/manifest.js';
import { analyzeImpact } from '../dist/project/impact.js';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('impact on harbor: changing core affects downstream', () => {
  const snap = parseManifest(readFileSync(new URL('../examples/harbor-project.json', import.meta.url)));
  const impact = analyzeImpact(snap.manifest.resources, 'core');
  assert.ok(impact.directlyAffected.includes('inventory'));
  assert.ok(impact.directlyAffected.includes('jobs'));
  assert.ok(impact.allAffected.includes('jobs'));
  assert.ok(impact.allAffected.includes('hud'));
  assert.equal(impact.allAffected.includes('core'), false);
});

test('impact on unity-style export: inventory-so affects quest-system and hud', () => {
  const dir = mkdtempSync(join(tmpdir(), 'simcontext-impact-'));
  const out = join(dir, 'context.json');
  const script = fileURLToPath(new URL('../examples/unity-style/export-manifest.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script, out], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  const snap = parseManifest(readFileSync(out));
  const impact = analyzeImpact(snap.manifest.resources, 'inventory-so');
  assert.ok(impact.directlyAffected.includes('quest-system'));
  assert.ok(impact.allAffected.includes('hud'));
  assert.equal(impact.allAffected.includes('game-config'), false);
  rmSync(dir, { recursive: true, force: true });
});

test('unknown id returns empty impact', () => {
  const snap = parseManifest(readFileSync(new URL('../examples/harbor-project.json', import.meta.url)));
  const impact = analyzeImpact(snap.manifest.resources, 'does-not-exist');
  assert.deepEqual(impact.allAffected, []);
});

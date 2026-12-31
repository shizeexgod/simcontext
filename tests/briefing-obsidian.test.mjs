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
  assert.match(brief.data.note, /Static snapshot/);
});

test('obsidian export writes vault with wikilinks', () => {
  const snap = parseManifest(readFileSync(new URL('../examples/harbor-project.json', import.meta.url)));
  const dir = mkdtempSync(join(tmpdir(), 'simcontext-obsidian-'));
  const result = exportObsidianVault(snap.manifest, dir);
  assert.ok(result.files >= 5);
  assert.ok(existsSync(join(dir, 'SimContext.md')));
  assert.ok(existsSync(join(dir, 'resources', 'core.md')));
  const core = readFileSync(join(dir, 'resources', 'inventory.md'), 'utf8');
  assert.match(core, /\[\[core\]\]/);
  assert.match(core, /simcontext/);
  rmSync(dir, { recursive: true, force: true });
});

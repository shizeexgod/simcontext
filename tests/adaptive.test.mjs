import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectAdaptiveContext } from '../dist/context/adaptive.js';
import { parseManifest } from '../dist/project/manifest.js';
import { readFileSync } from 'node:fs';

const harbor = parseManifest(readFileSync(new URL('../examples/harbor-project.json', import.meta.url)));
const arena = parseManifest(readFileSync(new URL('../examples/arena-project.json', import.meta.url)));

test('adaptive context selects relevant subset and reports savings', () => {
  const result = selectAdaptiveContext(harbor.manifest, { query: 'inventory jobs dependency' });
  assert.ok(result.selectedResources.length > 0);
  assert.ok(result.selectedResources.includes('inventory') || result.selectedResources.includes('jobs'));
  assert.ok(result.savingsRatio >= 0);
  assert.equal(result.provenance.method, 'keyword-overlap+priority');
  assert.ok(result.estimatedBytes > 0);
  assert.ok(result.exactTokens > 0);
  assert.equal(result.tokenMethod, 'cl100k_base');
  assert.ok(result.fullExactTokens >= result.exactTokens);
});

test('adaptive context respects max limits', () => {
  const result = selectAdaptiveContext(arena.manifest, { query: 'match combat hud', maxResources: 2, maxDocs: 1 });
  assert.ok(result.selectedResources.length <= 2);
  assert.ok(result.selectedDocs.length <= 1);
});

test('arena example graph is valid', async () => {
  const { analyzeGraph } = await import('../dist/project/graph.js');
  const graph = analyzeGraph(arena.manifest.resources);
  assert.equal(graph.valid, true);
  assert.ok(graph.loadOrder.includes('lobby'));
  assert.ok(graph.loadOrder.indexOf('lobby') < graph.loadOrder.indexOf('match'));
});

test('large example shows substantial savings under limits', () => {
  const large = parseManifest(readFileSync(new URL('../examples/large-project.json', import.meta.url)));
  const result = selectAdaptiveContext(large.manifest, { query: 'inventory economy', maxResources: 5, maxDocs: 3 });
  assert.ok(result.savingsRatio > 0.6);
  assert.ok(result.selectedResources.length <= 5);
  assert.ok(result.exactTokens < result.fullExactTokens);
  assert.equal(result.tokenMethod, 'cl100k_base');
});

test('tfidf-lite method is accepted and returns provenance', () => {
  const large = parseManifest(readFileSync(new URL('../examples/large-project.json', import.meta.url)));
  const kw = selectAdaptiveContext(large.manifest, { query: 'inventory economy', maxResources: 4, method: 'keyword-overlap' });
  const tf = selectAdaptiveContext(large.manifest, { query: 'inventory economy', maxResources: 4, method: 'tfidf-lite' });
  assert.equal(kw.provenance.method, 'keyword-overlap+priority');
  assert.equal(tf.provenance.method, 'tfidf-lite+priority');
  assert.ok(tf.selectedResources.length > 0);
  assert.equal(tf.tokenMethod, 'cl100k_base');
  assert.ok(tf.exactTokens > 0);
});

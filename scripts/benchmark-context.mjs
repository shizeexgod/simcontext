#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseManifest } from '../dist/project/manifest.js';
import { selectAdaptiveContext } from '../dist/context/adaptive.js';

const files = [
  ['Harbor', new URL('../examples/harbor-project.json', import.meta.url)],
  ['Arena', new URL('../examples/arena-project.json', import.meta.url)],
  ['Large', new URL('../examples/large-project.json', import.meta.url)],
];

const queries = ['inventory jobs', 'match combat hud', 'lobby voice'];

console.log('SimContext adaptive context benchmark (cl100k_base exact tokens)\n');

for (const [name, url] of files) {
  const snap = parseManifest(readFileSync(url));
  console.log(`## ${name} (${snap.manifest.resources.length} resources, ${snap.manifest.documentation.length} docs)`);
  for (const q of queries) {
    const r = selectAdaptiveContext(snap.manifest, { query: q, maxResources: 5, maxDocs: 3 });
    console.log(
      `  "${q}" (max 5/3): ${r.selectedResources.length}/${r.totalResources} res, ${r.selectedDocs.length} docs, ` +
      `exact ${r.exactTokens} tok (full ${r.fullExactTokens}), est ${r.estimatedTokens}/${r.fullEstimatedTokens}, savings ${(r.savingsRatio * 100).toFixed(1)}% [${r.tokenMethod}]`
    );
  }
  console.log('');
}

console.log('## Method comparison on Large (query: inventory economy)');
const largeSnap = parseManifest(readFileSync(new URL('../examples/large-project.json', import.meta.url)));
for (const method of ['keyword-overlap', 'tfidf-lite']) {
  const r = selectAdaptiveContext(largeSnap.manifest, { query: 'inventory economy', maxResources: 5, maxDocs: 3, method });
  console.log(`  ${method}: ${r.selectedResources.join(', ')} | exact ${r.exactTokens}/${r.fullExactTokens} (${(r.savingsRatio*100).toFixed(1)}%)`);
}

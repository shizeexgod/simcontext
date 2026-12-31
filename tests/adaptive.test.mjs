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

function multilingualFixture() {
  const m = structuredClone(harbor.manifest);
  const resource = (id, description, dependencies = []) => ({id, description, kind:'shared', version:'1', dependencies});
  m.resources = [
    resource('a-decoy','Weather forecast'),
    resource('b-noise','Voice settings'),
    resource('z-core','Storage service'),
    resource('z-warehouse','Warehouse 仓库 Tiếng Việt',['z-core']),
  ];
  // Configured but irrelevant entries should not beat a lexical match.
  m.config.resources = ['a-decoy','b-noise'];
  m.documentation = [
    {id:'a-decoy', language:'en', title:'Weather', excerpt:'Forecast'},
    {id:'z-warehouse', language:'en', title:'Warehouse', excerpt:'Storage rules'},
    {id:'z-warehouse', language:'vi', title:'Tiếng Việt', excerpt:'Kho hàng'},
    {id:'z-warehouse', language:'zh-Hans', title:'仓库配置', excerpt:'仓库规则'},
  ];
  return parseManifest(Buffer.from(JSON.stringify(m))).manifest;
}

test('known-answer multilingual queries keep the matching resource and its prerequisite', () => {
  const m = multilingualFixture();
  for (const method of ['keyword-overlap','tfidf-lite']) {
    for (const [query,language] of [['warehouse','en'],['Tiếng Việt','vi'],['Tiếng Việt'.normalize('NFD'),'vi'],['仓库','zh-Hans']]) {
      const result=selectAdaptiveContext(m,{query,language,maxResources:2,maxDocs:1,method});
      assert.deepEqual(result.selectedResources,['z-warehouse','z-core'],method+' '+query);
      assert.equal(result.selectedDocs[0]?.id,'z-warehouse');
      assert.equal(result.selectedDocs[0]?.language,language);
      assert.ok(result.provenance.queryTokens.length>0);
    }
  }
});

test('strict UTF-8 projection budget: multilingual bytes, JSON overhead, and dependency IDs all count', () => {
  const m = multilingualFixture();
  m.documentation = [{id:'z-warehouse',language:'zh-Hans',title:'仓库',excerpt:'汉'.repeat(800)}];
  for(const maxBytes of [64, 200, 400, 1000, 4000]) {
    const r=selectAdaptiveContext(m,{query:'仓库',maxResources:2,maxDocs:1,maxBytes});
    const projection=JSON.stringify({
      resources:r.selectedResources.map(id=>m.resources.find(x=>x.id===id))
        .map(x=>({id:x.id,kind:x.kind,description:x.description,dependencies:x.dependencies})),
      documentation:r.selectedDocs,
    });
    assert.equal(r.estimatedBytes,Buffer.byteLength(projection,'utf8'));
    assert.ok(r.estimatedBytes<=maxBytes);
    if(maxBytes===1000) assert.equal(r.selectedDocs.length,0);
    if(maxBytes===4000) assert.equal(r.selectedDocs.length,1);
  }
  assert.throws(()=>selectAdaptiveContext(m,{query:'仓库',maxBytes:63}),/maxBytes/);
});

test('query provenance stays within its contract for long Han queries', () => {
  const query=Array.from({length:100},(_,i)=>String.fromCodePoint(0x4e00+i)).join('');
  const r=selectAdaptiveContext(multilingualFixture(),{query});
  assert.equal(r.provenance.queryTokens.length,64);
});

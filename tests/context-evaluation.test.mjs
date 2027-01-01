import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,parseUnityExport,evaluateContext,formatContextEvaluation,parseContextEvaluationJson,selectAdaptiveContext,compareContextEvaluations,searchSourceNavigation} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const evaluations=fileURLToPath(new URL('../examples/context-evaluation/',import.meta.url));
const unityExport=fileURLToPath(new URL('../examples/unity-reviewed/reviewed-export.json',import.meta.url));
const godot=parseManifest(readFileSync(join(evaluations,'godot-native-context.json')));
const unity=parseManifest(Buffer.from(JSON.stringify(parseUnityExport(readFileSync(unityExport)))));
const readCases=name=>JSON.parse(readFileSync(join(evaluations,name),'utf8'));
const godotCases=readCases('godot-cases.json'), unityCases=readCases('unity-cases.json');
const snapshot=m=>parseManifest(Buffer.from(JSON.stringify(m)));
const copy=structuredClone;

test('known-answer cases use the actual adaptive selector and report exact same-shape projection counts',()=>{
  for(const [snap,suite] of [[godot,godotCases],[unity,unityCases]]){
    const report=evaluateContext(snap,suite);
    assert.equal(report.allPassed,true,JSON.stringify(report.cases.map(c=>({id:c.id,issues:c.issues}))));
    assert.equal(report.passedCases,suite.cases.length);
    assert.equal(report.evidence,'reviewed-metadata-known-answers-only');
    assert.equal(report.snapshotId,snap.snapshotId);
    assert.match(report.suiteDigest,/^sha256:[a-f0-9]{64}$/);
    assert.deepEqual(evaluateContext(snap,suite),report);
    for(const c of report.cases){
      const request=suite.cases.find(x=>x.id===c.id).request;
      const direct=selectAdaptiveContext(snap.manifest,request);
      assert.deepEqual(c.selected.resourceIds,direct.selectedResources);
      assert.deepEqual(c.selected.documentation,direct.selectedDocs.map(({id,language})=>({id,language})));
      assert.equal(c.projection.bytes,direct.estimatedBytes);
      assert.equal(c.projection.exactTokens,direct.exactTokens);
      assert.equal(c.projection.fullBytes,direct.fullEstimatedBytes);
      assert.equal(c.projection.fullExactTokens,direct.fullExactTokens);
      assert.ok(c.projection.withinBudget);
      assert.ok(!JSON.stringify(c).includes(request.query));
      assert.ok(!Object.hasOwn(c.selected,'excerpts'));
    }
  }
  const godotCase=evaluateContext(godot,godotCases).cases[0];
  assert.deepEqual(godotCase.recall.resources,{required:['arena'],found:1,missing:[],recall:1});
  assert.deepEqual(godotCase.recall.prerequisites.required,['spawn-rules']);
  assert.deepEqual(godotCase.recall.documentation.required,['en:arena']);
  assert.ok(!godotCase.selected.resourceIds.includes('decor'));
  const movement=evaluateContext(unity,unityCases).cases.find(c=>c.id==='movement-navigation');
  assert.equal(movement.recall.prerequisites.recall,null);
  assert.ok(movement.selected.resourceIds[0].startsWith('unity-4a'));
});

test('failing gates expose prerequisite recall, forbidden hits, token ceiling and missing expectations',()=>{
  const tight=copy(godotCases);tight.cases=[tight.cases[0]];tight.cases[0].request.maxResources=1;
  const missed=evaluateContext(godot,tight).cases[0];
  assert.equal(missed.passed,false);
  assert.ok(missed.issues.includes('prerequisite-recall'));
  assert.deepEqual(missed.recall.prerequisites.missing,['spawn-rules']);
  const wrong=copy(tight);wrong.cases[0].request.query='Unrelated decorative palette';
  const excluded=evaluateContext(godot,wrong).cases[0];
  assert.ok(excluded.issues.includes('excluded-selection'));
  assert.deepEqual(excluded.excludedSelected.resources,['decor']);
  const forbiddenDoc=copy(godotCases);forbiddenDoc.cases=[forbiddenDoc.cases[0]];
  forbiddenDoc.cases[0].expected.documentation=[];
  forbiddenDoc.cases[0].expected.excludedDocumentation=[{id:'arena',language:'en'}];
  const docExcluded=evaluateContext(godot,forbiddenDoc).cases[0];
  assert.deepEqual(docExcluded.issues,['excluded-selection']);
  assert.deepEqual(docExcluded.excludedSelected.documentation,['en:arena']);
  const docOnly=copy(godotCases);docOnly.cases=[docOnly.cases[0]];
  docOnly.cases[0].expected.resources=[];docOnly.cases[0].expected.prerequisites=[];
  const onlyDoc=evaluateContext(godot,docOnly).cases[0];
  assert.equal(onlyDoc.passed,true);
  assert.equal(onlyDoc.recall.resources.recall,null);
  assert.equal(onlyDoc.recall.documentation.recall,1);
  const budget=copy(godotCases);budget.cases=[budget.cases[0]];budget.cases[0].maxProjectionTokens=1;
  const over=evaluateContext(godot,budget).cases[0];
  assert.deepEqual(over.issues,['projection-budget']);
  assert.equal(over.projection.withinBudget,false);
  assert.ok(over.projection.bytes<=over.request.maxBytes);
  const docs=copy(godotCases);docs.cases=[docs.cases[0]];docs.cases[0].request.language='ru';
  const missingDoc=evaluateContext(godot,docs).cases[0];
  assert.ok(missingDoc.issues.includes('documentation-recall'));
  assert.deepEqual(missingDoc.recall.documentation.missing,['en:arena']);
  const missing=copy(godotCases);missing.cases=[missing.cases[0]];
  missing.cases[0].expected={resources:['absent-root'],prerequisites:[],documentation:[]};
  const allMissing=evaluateContext(godot,missing);
  assert.equal(allMissing.allPassed,false);
  assert.deepEqual(allMissing.cases[0].recall.resources.missing,['absent-root']);
  assert.ok(allMissing.cases[0].issues.includes('invalid-required-scope'));
});

test('independent prerequisite ground truth catches removed edges even if every required item is still retrieved',()=>{
  const modified=copy(unity.manifest);
  const scene=modified.resources.find(r=>r.id.startsWith('unity-1a'));
  scene.dependencies=scene.dependencies.filter(id=>!id.startsWith('unity-2a'));
  const report=evaluateContext(snapshot(modified),unityCases);
  const c=report.cases.find(c=>c.id==='arena-prerequisites');
  assert.equal(c.passed,false);
  assert.equal(c.recall.resources.recall,1);
  assert.equal(c.recall.prerequisites.recall,1);
  assert.deepEqual(c.issues,['prerequisite-ground-truth']);
  assert.ok(c.scope.removedPrerequisites.some(id=>id.startsWith('unity-2a')));
  assert.ok(c.scope.removedPrerequisites.some(id=>id.startsWith('unity-4a')));
  const incomplete=copy(godot.manifest);incomplete.resources=incomplete.resources.filter(r=>r.id!=='spawn-rules');
  const failed=evaluateContext(snapshot(incomplete),godotCases).cases[0];
  assert.equal(failed.scope.valid,false);
  assert.deepEqual(failed.scope.missingResources,['spawn-rules']);
  assert.ok(failed.issues.includes('invalid-required-scope'));
});

test('strict case format, nonvacuous positives, project binding and optional snapshot pin',()=>{
  for(const mutate of [
    s=>s.cases=[],
    s=>s.cases.push(copy(s.cases[0])),
    s=>s.cases[0].expected.resources=[],
    s=>s.cases[0].expected={resources:[],prerequisites:[],documentation:[]},
    s=>s.cases[0].expected.prerequisites=['arena'],
    s=>s.cases[0].expected.excludedResources=['arena'],
    s=>s.cases[0].expected.excludedDocumentation=[{id:'arena',language:'en'}],
    s=>s.cases[0].request.path='not-an-input',
    s=>s.cases[0].request.maxBytes=32001,
    s=>s.cases[0].maxProjectionTokens=0,
    s=>s.project.example=false,
    s=>s.project.id='other',
    s=>s.snapshotId='sha256:'+'0'.repeat(64),
    s=>s.cases=Array.from({length:25},(_,i)=>({...s.cases[0],id:'case-'+i})),
  ]){
    const bad=copy(godotCases);mutate(bad);assert.throws(()=>evaluateContext(godot,bad));
  }
  assert.equal(evaluateContext(godot,{...godotCases,snapshotId:godot.snapshotId}).allPassed,true);
  assert.throws(()=>evaluateContext({...godot,snapshotId:'sha256:'+'0'.repeat(64)},godotCases));
  assert.throws(()=>parseContextEvaluationJson(new Uint8Array([0xff])));
  assert.throws(()=>parseContextEvaluationJson(new Uint8Array(256*1024+1)));
});

test('CLI JSON/text gates work on selected native Godot evidence and reviewed Unity import, without writing files',()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-evaluation-'));
  const run=args=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:15000});
  try{
    const imported=run(['--import-unity',unityExport]);assert.equal(imported.status,0,imported.stderr);
    const manifest=join(dir,'unity-context.json');writeFileSync(manifest,imported.stdout);
    const cases=join(evaluations,'unity-cases.json');
    const before=readFileSync(manifest),beforeCases=readFileSync(cases);
    const json=run(['--evaluate-context',manifest,cases]);
    assert.equal(json.status,0,json.stderr);
    assert.deepEqual(JSON.parse(json.stdout),evaluateContext(unity,unityCases));
    const text=run(['--evaluate-context',manifest,cases,'--text']);
    assert.equal(text.status,0,text.stderr);
    assert.equal(text.stdout.trim(),formatContextEvaluation(evaluateContext(unity,unityCases)));
    assert.match(text.stdout,/6\/6 cases passed/);
    const native=run(['--evaluate-context',join(evaluations,'godot-native-context.json'),join(evaluations,'godot-cases.json')]);
    assert.equal(native.status,0,native.stderr);
    assert.deepEqual(JSON.parse(native.stdout),evaluateContext(godot,godotCases));
    const bad=copy(unityCases);bad.cases=[bad.cases[0]];bad.cases[0].maxProjectionTokens=1;
    const badFile=join(dir,'cases.json');writeFileSync(badFile,JSON.stringify(bad));
    const negative=run(['--evaluate-context',manifest,badFile]);
    assert.equal(negative.status,2,negative.stderr);
    assert.equal(JSON.parse(negative.stdout).allPassed,false);
    assert.match(run(['--evaluate-context',manifest,badFile,'--text']).stdout,/FAIL/);
    const unrelated=run(['--evaluate-context',manifest,join(evaluations,'godot-cases.json')]);
    assert.equal(unrelated.status,1);assert.equal(unrelated.stdout,'');
    assert.deepEqual(readFileSync(manifest),before);assert.deepEqual(readFileSync(cases),beforeCases);
    assert.deepEqual(readdirSync(dir).sort(),['cases.json','unity-context.json']);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('pinned independent Bomber lobby slice preserves native and reviewed provenance and rejects a removed prerequisite',()=>{
  const snap=parseManifest(readFileSync(join(evaluations,'bomber-context.json')));
  const suite=readCases('bomber-cases.json');
  const provenance=readCases('bomber-provenance.json');
  assert.equal(snap.snapshotId,'sha256:70b82fd0284c2d3bd5c47c290fb51cd129aa3f7264af1ad1d06c050d6cf677aa');
  assert.equal(provenance.snapshotId,snap.snapshotId);
  assert.equal(provenance.verifiedLive,false);
  assert.deepEqual(provenance.rows,[
    {resourceId:'game-state',evidence:'owner-declared-script-dependencies',dependencies:[]},
    {resourceId:'lobby',evidence:'engine-external-dependency-metadata',dependencies:['lobby-script']},
    {resourceId:'lobby-script',evidence:'owner-declared-script-dependencies',dependencies:['game-state']},
  ]);
  const before=evaluateContext(snap,suite);
  assert.equal(before.passedCases,3);
  const changed=copy(snap.manifest);changed.resources.find(r=>r.id==='lobby').dependencies=[];
  const after=snapshot(changed);
  assert.equal(after.snapshotId,'sha256:d26d199589acd8d55e0d5d19594fac1bbf899318e58fc2bbf3aaed7347b60b09');
  const failed=evaluateContext(after,suite);
  assert.equal(failed.passedCases,1);
  for(const id of ['lobby-keywords','lobby-tfidf'])assert.ok(failed.cases.find(c=>c.id===id).issues.includes('prerequisite-ground-truth'));
  const compare=compareContextEvaluations(snap,after,suite);
  assert.equal(compare.cases.filter(c=>c.transition==='regressed').length,2);
});


test('portable native Pong Lobby metadata and C# declaration subset retain exact reviewed pins without engines or parsers',()=>{
  const root=join(evaluations,'..','csharp-pong-review','native-lobby');
  const read=name=>JSON.parse(readFileSync(join(root,name),'utf8'));
  const snap=parseManifest(readFileSync(join(root,'manifest.json'))),preparation=read('preparation.json'),inv=read('inventory.json'),nav=read('navigation-inventory.json'),index=read('navigation-index.json');
  assert.equal(snap.snapshotId,'sha256:c711f77e11ba2cb3a9646bf5efe9e25ec24e36fa8be28f61fcc75d760dcad0f7');
  assert.equal(inv.inventoryId,preparation.inventoryId);assert.equal(preparation.selectedFiles,4);assert.equal(preparation.scriptUidSidecars,1);
  assert.equal(preparation.engineVersion.hash,'6b1d9928daae3867beddb1110a99468b4b09cf34');
  assert.deepEqual(snap.manifest.resources.map(r=>[r.id,r.dependencies]),[['lobby-code',[]],['lobby-scene',['lobby-code']]]);
  assert.equal(preparation.nativeMetadata.engineEnumeratedResources,1);assert.equal(preparation.nativeMetadata.ownerDeclaredScriptResources,1);
  assert.equal(preparation.sourceNavigation.indexedDeclarations,19);
  assert.equal(nav.inventoryId,preparation.sourceNavigation.inventoryId);assert.equal(index.indexId,preparation.sourceNavigation.indexId);
  assert.deepEqual(nav.files.map(f=>f.path),['logic/Lobby.cs']);
  assert.ok(inv.files.some(f=>f.path==='logic/Lobby.cs.uid'));
  const selected=searchSourceNavigation(snap,nav,index,'Lobby._Ready');
  assert.deepEqual(selected.matches.map(r=>[r.path,r.name,r.startLine,r.endLine]),[['logic/Lobby.cs','_Ready',17,33]]);
  const cliResult=spawnSync(process.execPath,[cli,'--search-source',join(root,'manifest.json'),join(root,'navigation-inventory.json'),join(root,'navigation-index.json'),'Lobby._Ready'],{encoding:'utf8',timeout:10000});
  assert.equal(cliResult.status,0,cliResult.stderr);assert.deepEqual(JSON.parse(cliResult.stdout),selected);
});

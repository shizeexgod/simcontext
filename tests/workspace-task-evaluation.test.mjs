import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,serializeWorkspaceBundle,parseWorkspaceBundle,evaluateWorkspaceTaskBrief} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const example=new URL('../examples/',import.meta.url),read=p=>readFileSync(new URL(p,example)),json=p=>JSON.parse(read(p));
const plan=json('csharp-pong-review/task-plan.json'),suite=json('csharp-pong-review/task-cases.json');
const selections=[{moduleId:'game',snapshot:parseManifest(read('csharp-pong-review/manifest.json'))},{moduleId:'core',snapshot:parseManifest(read('workspace-map/core.json'))}];
const navigation=[{moduleId:'game',inventory:json('csharp-pong-review/inventory.json'),index:json('csharp-pong-review/index.json')}];
const bytes=Buffer.from(serializeWorkspaceBundle(plan,selections,navigation));

test('reviewed independent C# slices and authored workspace graph retain all known-answer rows in bounded notes',()=>{
  const report=evaluateWorkspaceTaskBrief(bytes,suite);
  assert.equal(report.bundleId,suite.bundleId);assert.equal(report.verifiedLive,false);
  assert.equal(report.allPassed,true);assert.equal(report.passedCases,4);
  assert.equal(report.baselineKind,'bounded-api-report-serialization');
  assert.equal(report.cases.reduce((n,c)=>n+c.requiredFound,0),11);
  for(const c of report.cases){
    assert.ok(c.brief.bytes<=4096&&c.brief.tokens<=1000);assert.equal(c.requiredFound,c.requiredTotal);
    assert.ok(c.brief.tokens<c.baseline.tokens);
  }
  assert.ok(!JSON.stringify(report).includes('Ball.ResetBall'));
  const damaged=structuredClone(suite);damaged.cases[0].expected.declarations[0].startLine=91;
  const regression=evaluateWorkspaceTaskBrief(bytes,damaged);
  assert.equal(regression.passedCases,3);assert.equal(regression.allPassed,false);
  assert.deepEqual(regression.cases[0].issues,['declaration-recall']);
  const tooSmall=structuredClone(suite);tooSmall.cases[0].maxBytes=512;tooSmall.cases[0].maxTokens=128;
  assert.deepEqual(evaluateWorkspaceTaskBrief(bytes,tooSmall).cases[0].issues,['brief-unavailable']);
  const missing=Buffer.from(serializeWorkspaceBundle(plan,selections));
  assert.throws(()=>evaluateWorkspaceTaskBrief(missing,suite));
  const pinned={...suite,bundleId:parseWorkspaceBundle(missing).bundleId};
  const unavailable=evaluateWorkspaceTaskBrief(missing,pinned);
  assert.equal(unavailable.passedCases,1);assert.ok(unavailable.cases[0].issues.includes('declaration-count'));
  for(const alter of [
    s=>s.cases.push(s.cases[0]),
    s=>s.cases[0].expected.excludedRelated=['core/core'],
    s=>s.cases[0].expected.relatedTotal=0,
    s=>{s.cases[0].expected.related=[];s.cases[0].expected.declarations=[];},
    s=>{delete s.cases[0].declaration;},
  ]){const invalid=structuredClone(suite);alter(invalid);assert.throws(()=>evaluateWorkspaceTaskBrief(bytes,invalid));}
});
test('standalone evaluation CLI reports known-answer failures with status 2 and invalid pins with status 1',{timeout:30000},()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-task-eval-')),bundle=join(dir,'bundle.json'),cases=join(dir,'cases.json');
  const run=()=>spawnSync(process.execPath,[cli,'--evaluate-workspace-task-brief',bundle,cases],{cwd:dir,encoding:'utf8',timeout:10000});
  try{
    writeFileSync(bundle,bytes);writeFileSync(cases,JSON.stringify(suite));
    const pass=run();assert.equal(pass.status,0,pass.stderr);assert.deepEqual(JSON.parse(pass.stdout),evaluateWorkspaceTaskBrief(bytes,suite));
    const modified=structuredClone(suite);modified.cases[0].expected.declarationMatches=2;
    writeFileSync(cases,JSON.stringify(modified));const fail=run();assert.equal(fail.status,2,fail.stderr);assert.ok(JSON.parse(fail.stdout).cases[0].issues.includes('declaration-count'));
    modified.bundleId='sha256:'+'0'.repeat(64);writeFileSync(cases,JSON.stringify(modified));const bad=run();assert.equal(bad.status,1);assert.equal(bad.stdout,'');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

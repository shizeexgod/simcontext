import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,serializeWorkspaceBundle,createWorkspaceTaskBrief,countTokens,parseWorkspaceBundle} from '../dist/index.js';

const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const example=new URL('../examples/',import.meta.url);
const read=p=>readFileSync(new URL(p,example));
const selections=[
  {moduleId:'game',snapshot:parseManifest(read('csharp-pong-review/manifest.json'))},
  {moduleId:'core',snapshot:parseManifest(read('workspace-map/core.json'))},
];
const navigation=[{moduleId:'game',inventory:JSON.parse(read('csharp-pong-review/inventory.json')),index:JSON.parse(read('csharp-pong-review/index.json'))}];
const plan={workspaceVersion:1,workspace:{id:'pong-context',example:true},modules:selections.map(({moduleId,snapshot})=>({id:moduleId,projectId:snapshot.manifest.project.id,snapshotId:snapshot.snapshotId})),
  links:[{consumer:{moduleId:'game',resourceId:'pong'},prerequisite:{moduleId:'core',resourceId:'core'}}]};
const bytes=Buffer.from(serializeWorkspaceBundle(plan,selections,navigation));
const roots=['game/pong','game/ball'];
const opts={rootIds:roots,declaration:{category:'all',query:'Ball.ResetBall'}};
const check=(result,maxBytes,maxTokens)=>{
  assert.equal(result.bytes,Buffer.byteLength(result.text));assert.equal(result.tokens,countTokens(result.text));
  assert.ok(result.bytes<=maxBytes&&result.tokens<=maxTokens);assert.equal(result.tokenMethod,'cl100k_base');
};
test('combined whole-file cap preserves exact scope, C# declaration and identity without source reads',()=>{
  const report=createWorkspaceTaskBrief(bytes,{...opts,maxBytes:4096,maxTokens:1000});
  check(report,4096,1000);
  const data=JSON.parse(report.text),bundle=parseWorkspaceBundle(bytes);
  assert.equal(data.bundleId,bundle.bundleId);
  assert.equal(data.verifiedLive,false);
  assert.deepEqual(data.roots.map(r=>r.qualifiedId),['game/ball','game/pong']);
  assert.deepEqual(data.totals,bundle.view.taskScope({rootIds:roots}).scope.totals);
  assert.equal(data.declarations.status,'reviewed-static-syntax');
  assert.deepEqual(data.declarations.rows.map(r=>[r.qualifiedResourceId,r.name,r.startLine,r.endLine]),[['game/ball','ResetBall',90,96]]);
  assert.equal(data.declarations.unindexed,1);
  assert.ok(!report.text.includes('Authored example')&&!report.text.includes('illustrative-only')&&!report.text.includes('Ball.ResetBall'));
  assert.deepEqual(createWorkspaceTaskBrief(bytes,{...opts,rootIds:[...roots].reverse()}),report);
  for(const format of ['json','markdown']){
    const limited=createWorkspaceTaskBrief(bytes,{...opts,format,maxBytes:1300,maxTokens:400});
    check(limited,1300,400);
    const value=JSON.parse(format==='markdown'?limited.text.split('\n').find(l=>l.startsWith('{')):limited.text);
    assert.deepEqual(value.totals,data.totals);assert.equal(value.declarations.matched,1);
    assert.ok(value.related.truncated||value.declarations.truncated);
    assert.deepEqual(value.roots,data.roots);
  }
  const absent=createWorkspaceTaskBrief(Buffer.from(serializeWorkspaceBundle(plan,selections)),opts);
  assert.deepEqual(JSON.parse(absent.text).declarations,{status:'no-reviewed-indexes',category:'all',scopeResources:4,indexed:0,unindexed:4});
  const unmatched=JSON.parse(createWorkspaceTaskBrief(bytes,{...opts,declaration:{query:'privateUnmatchedQueryMarker',category:'all'}}).text);
  assert.equal(unmatched.declarations.matched,0);assert.equal(unmatched.declarations.status,'reviewed-static-syntax');
  for(const bad of [{...opts,maxBytes:512,maxTokens:128},{...opts,rootIds:['game/missing']},{...opts,rootIds:['game/ball','game/ball']},{...opts,maxBytes:8193},{...opts,path:'/tmp/no'}])assert.throws(()=>createWorkspaceTaskBrief(bytes,bad));
  const cyclic=structuredClone(plan);cyclic.links.push({consumer:{moduleId:'core',resourceId:'core'},prerequisite:{moduleId:'game',resourceId:'pong'}});
  assert.throws(()=>createWorkspaceTaskBrief(Buffer.from(serializeWorkspaceBundle(cyclic,selections,navigation)),opts));
});
test('standalone CLI writes only a new portable Markdown/JSON handoff with verified exact budgets',{timeout:30000},()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-brief-')),bundle=join(dir,'bundle.json'),out=join(dir,'brief.md');
  const run=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',cwd:dir,timeout:10000});
  try{
    writeFileSync(bundle,bytes);
    const args=['--export-workspace-task-brief',bundle,out,...roots,'--declarations','all','Ball.ResetBall','--max-bytes','4096','--max-tokens','1000'];
    const made=run(args);assert.equal(made.status,0,made.stderr);
    const result=createWorkspaceTaskBrief(bytes,{...opts,format:'markdown'});
    const saved=readFileSync(out,'utf8');assert.equal(saved,result.text);
    assert.deepEqual(JSON.parse(made.stdout),{bytes:result.bytes,tokens:result.tokens,tokenMethod:'cl100k_base',verifiedLive:false});
    assert.equal(run(args).status,1);assert.equal(readFileSync(out,'utf8'),saved);
    const wrong=join(dir,'bad.json');
    for(const tail of [['--max-bytes','512','--max-tokens','128'],['--max-bytes','1000','--max-bytes','2000'],['--declarations','bogus','query'],['--unknown']]){
      const failure=run(['--export-workspace-task-brief',bundle,wrong,...roots,...tail]);
      assert.equal(failure.status,1);assert.equal(failure.stdout,'');assert.equal(existsSync(wrong),false);
    }
    const json=run(['--export-workspace-task-brief',bundle,wrong,...roots]);assert.equal(json.status,0,json.stderr);
    assert.equal(JSON.parse(readFileSync(wrong,'utf8')).declarations.status,'not-requested');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

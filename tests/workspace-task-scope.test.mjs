import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,serializeWorkspaceBundle,createWorkspaceView,WorkspaceOutputs,WORKSPACE_TOOL_NAMES,countTokens} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const res=(id,dependencies=[])=>({id,kind:'shared',description:'Private example text that must not be projected',version:'1',dependencies});
function manifest(id,resources){
  return parseManifest(Buffer.from(JSON.stringify({manifestVersion:1,project:{id,name:id,sdkVersion:'1',example:true},resources,
    documentation:[],config:{name:id,tickRate:20,maxPlayers:8,resources:resources.map(r=>r.id)},policy:{tickRate:{min:10,max:60},maxPlayers:{min:1,max:32}}})));
}
const selections=[
  {moduleId:'core',snapshot:manifest('task-core',[res('foundation'),res('base',['foundation']),res('bridge',['base']),res('decoy')])},
  {moduleId:'client',snapshot:manifest('task-client',[res('root'),res('downstream',['root']),res('decoy')])},
];
const plan={workspaceVersion:1,workspace:{id:'task-review',example:true},modules:selections.map(({moduleId,snapshot})=>({id:moduleId,projectId:snapshot.manifest.project.id,snapshotId:snapshot.snapshotId})),
  links:[{consumer:{moduleId:'client',resourceId:'root'},prerequisite:{moduleId:'core',resourceId:'bridge'}}]};
const roots=['core/base','client/root'];
const full={rootIds:roots,maxRows:32,maxBytes:8192,maxTokens:2048};
const expected={prerequisiteOnly:1,dependentOnly:1,both:1,directPrerequisites:2,directDependents:2,uniqueRelated:3,includingRoots:5,indexedIncludingRoots:0};
test('distinct roots deduplicate shared prerequisite/dependent roles; exact totals survive projection budget',()=>{
  const view=createWorkspaceView(plan,selections);
  const result=view.taskScope(full);
  assert.equal(result.graphValid,true);
  assert.equal(result.verifiedLive,false);assert.deepEqual(result.indexBindings,[]);
  assert.deepEqual(result.roots.map(r=>r.qualifiedId),['client/root','core/base']);
  assert.deepEqual(result.scope.totals,expected);
  assert.deepEqual(result.scope.rows.map(r=>[r.qualifiedId,r.relation,r.directPrerequisite,r.directDependent]),[
    ['core/bridge','both',true,true],['client/downstream','dependent',false,true],['core/foundation','prerequisite',true,false],
  ]);
  assert.equal(result.scope.rows.every(r=>!r.indexed),true);
  assert.ok(!JSON.stringify(result).includes('Private example text'));
  assert.deepEqual(view.taskScope({...full,rootIds:[...roots].reverse()}),result);
  const limited=view.taskScope({...full,maxRows:1});
  assert.deepEqual(limited.scope.totals,expected);
  assert.equal(limited.scope.matchedRows,3);assert.equal(limited.scope.returnedRows,1);assert.equal(limited.scope.truncated,true);
  const tight=view.taskScope({...full,maxBytes:128,maxTokens:32});
  assert.deepEqual(tight.scope.totals,expected);
  assert.equal(tight.scope.projectedBytes,Buffer.byteLength(JSON.stringify(tight.scope.rows),'utf8'));
  assert.equal(tight.scope.exactTokens,countTokens(JSON.stringify(tight.scope.rows)));
  assert.ok(tight.scope.projectedBytes<=128&&tight.scope.exactTokens<=32);
  for(const input of [{rootIds:[]},{rootIds:['core/base','core/base']},{rootIds:['core/missing']},{rootIds:['base']},{rootIds:roots,path:'/tmp/not-allowed'}])assert.throws(()=>view.taskScope(input));
  const invalid=structuredClone(plan);invalid.links.push({consumer:{moduleId:'core',resourceId:'base'},prerequisite:{moduleId:'client',resourceId:'root'}});
  const bad=createWorkspaceView(invalid,selections).taskScope(full);
  assert.equal(bad.graphValid,false);assert.equal(bad.scope,null);assert.equal(bad.roots.length,2);
});
test('actual bundle CLI and opt-in MCP task scope agree; default tools and invalid flags preserved',{timeout:30000},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-task-scope-')),bundle=join(dir,'bundle.json');
  const run=(args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:10000});
  const invoke=async(args,fn)=>{
    const client=new Client({name:'task-scope-test',version:'1'});
    try{await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,...args],cwd:dir}));await fn(client);}
    finally{await client.close();}
  };
  try{
    writeFileSync(bundle,serializeWorkspaceBundle(plan,selections));
    const command=run(['--workspace-task-scope',bundle,...roots]);
    assert.equal(command.status,0,command.stderr);
    const expected=WorkspaceOutputs.get_workspace_task_scope.parse(JSON.parse(command.stdout));
    assert.deepEqual(expected,createWorkspaceView(plan,selections).taskScope({rootIds:roots}));
    await invoke(['--workspace-bundle',bundle],async client=>assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES].sort()));
    const preview=run(['--workspace-bundle-host-config',bundle,'--task-scope','--baseline',bundle]);
    assert.equal(preview.status,0,preview.stderr);
    const entry=JSON.parse(preview.stdout).mcpServers['simcontext-workspace'];
    assert.deepEqual(entry.args,[cli,'--workspace-bundle',bundle,'--baseline',bundle,'--task-scope']);
    for(const args of [['--workspace-bundle-host-config',bundle,'--task-scope','--task-scope'],['--check-workspace-bundle',bundle,'--task-scope'],['--workspace-task-scope',bundle,'core/missing']]){
      const bad=run(args);assert.equal(bad.status,1);assert.equal(bad.stdout,'');
    }
    await invoke(entry.args.slice(1),async client=>{
      const list=(await client.listTools()).tools;
      assert.deepEqual(list.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES,'get_workspace_revision_brief','get_workspace_task_scope'].sort());
      const task=list.find(t=>t.name==='get_workspace_task_scope');assert.equal(task.annotations.readOnlyHint,true);assert.equal(task.annotations.openWorldHint,false);
      const call=async()=>WorkspaceOutputs.get_workspace_task_scope.parse((await client.callTool({name:'get_workspace_task_scope',arguments:{rootIds:roots}})).structuredContent);
      assert.deepEqual(await call(),expected);
      const bad=await client.callTool({name:'get_workspace_task_scope',arguments:{rootIds:['core/decoy','path/not-known']}});assert.equal(bad.isError,true);
      rmSync(bundle);assert.deepEqual(await call(),expected);
    });
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('128-resource graph retains exact union counts when only a few rows fit',()=>{
  const layers=Array.from({length:4},(_,i)=>({moduleId:'m'+i,snapshot:manifest('large-'+i,
    Array.from({length:32},(_,j)=>res('r'+j,j?['r'+(j-1)]:[])))}));
  const links=Array.from({length:3},(_,i)=>({consumer:{moduleId:'m'+(i+1),resourceId:'r0'},prerequisite:{moduleId:'m'+i,resourceId:'r31'}}));
  const large={workspaceVersion:1,workspace:{id:'large-task',example:true},
    modules:layers.map(({moduleId,snapshot})=>({id:moduleId,projectId:snapshot.manifest.project.id,snapshotId:snapshot.snapshotId})),links};
  const report=createWorkspaceView(large,layers).taskScope({rootIds:['m0/r0','m3/r31'],maxRows:2,maxBytes:8192,maxTokens:2048});
  assert.equal(report.graphValid,true);
  assert.deepEqual(report.scope.totals,{prerequisiteOnly:0,dependentOnly:0,both:126,directPrerequisites:1,directDependents:1,uniqueRelated:126,includingRoots:128,indexedIncludingRoots:0});
  assert.equal(report.scope.matchedRows,126);assert.equal(report.scope.returnedRows,2);assert.equal(report.scope.truncated,true);
  assert.ok(report.scope.rows.every(r=>r.relation==='both'));
});

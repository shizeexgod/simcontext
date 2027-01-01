import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,parseWorkspacePlanJson,serializeWorkspaceBundle,checkWorkspacePlan,createWorkspaceView,captureSourceInventory,captureSourceNavigation,searchSourceNavigation,WorkspaceOutputs,WORKSPACE_TOOL_NAMES,OPTIONAL_WORKSPACE_TOOL_NAMES,TOOL_NAMES,countTokens} from '../dist/index.js';
const fixture=fileURLToPath(new URL('../examples/workspace-map/',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const plan=parseWorkspacePlanJson(readFileSync(join(fixture,'workspace.json')));
const selections=['core','services','client'].map(moduleId=>({moduleId,snapshot:parseManifest(readFileSync(join(fixture,moduleId+'.json')))}));
const planId=checkWorkspacePlan(plan,selections).workspacePlanId;
const bytes=v=>Buffer.from(JSON.stringify(v));
const tool='search_workspace_declarations';
const run=(f,args)=>spawnSync(process.execPath,[cli,...args],{cwd:f.dir,encoding:'utf8',timeout:10000});
const clone=structuredClone;
function stage(){
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-workspace-navigation-')));
  const planPath=join(dir,'reviewed plan Việt.json');writeFileSync(planPath,bytes(plan));
  const pairs=selections.flatMap(({moduleId,snapshot})=>{
    const path=join(dir,moduleId+' reviewed.json');writeFileSync(path,bytes(snapshot.manifest));return [moduleId,path];
  });
  const indexed=['services','client'].map(moduleId=>{
    const original=join(dir,moduleId+' source Việt');mkdirSync(original);
    const root=realpathSync.native(original);
    const reviewed=JSON.parse(readFileSync(join(fixture,'navigation',moduleId,'source-files.json'),'utf8'));
    for(const file of reviewed.files){const dest=join(root,file.path);mkdirSync(dirname(dest),{recursive:true});copyFileSync(join(fixture,'navigation',moduleId,file.path),dest);}
    return {moduleId,root,reviewed,inventoryPath:join(dir,moduleId+' inventory.json'),indexPath:join(dir,moduleId+' index.json')};
  });
  return {dir,planPath,pairs,indexed,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
async function prepare(f){
  return Promise.all(f.indexed.map(async item=>{
    const snapshot=selections.find(s=>s.moduleId===item.moduleId).snapshot;
    const inventory=await captureSourceInventory(snapshot,item.root,item.reviewed),index=await captureSourceNavigation(snapshot,item.root,inventory);
    writeFileSync(item.inventoryPath,bytes(inventory));writeFileSync(item.indexPath,bytes(index));
    return {moduleId:item.moduleId,inventory,index};
  }));
}
const baseArgs=f=>['--workspace',f.planPath,...f.pairs];
const navArgs=f=>f.indexed.flatMap(n=>['--module-source',n.moduleId,n.inventoryPath,n.indexPath]);
async function session(f,args,fn){
  const client=new Client({name:'workspace-declaration-navigation-test',version:'1.0.0'});
  try{await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,...args],cwd:f.dir}));await fn(client);}
  finally{await client.close();}
}
async function query(client,args){
  const r=await client.callTool({name:tool,arguments:args});
  assert.equal(r.isError??false,false,r.content[0]?.text);
  const result=WorkspaceOutputs.search_workspace_declarations.parse(r.structuredContent);
  assert.deepEqual(JSON.parse(r.content[0].text),result);
  assert.equal(result.workspacePlanId,planId);assert.equal(result.verifiedLive,false);
  assert.equal(result.evidence,'reviewed-static-syntax-indexes');
  return result;
}
function budget(r,maxRows,maxBytes,maxTokens){
  const payload=JSON.stringify(r.rows);
  assert.equal(r.projectedBytes,Buffer.byteLength(payload,'utf8'));
  assert.equal(r.exactTokens,countTokens(payload));
  assert.equal(r.returnedRows,r.rows.length);
  assert.equal(r.truncated,r.returnedRows<r.matchedRows);
  assert.ok(r.rows.length<=maxRows&&r.projectedBytes<=maxBytes&&r.exactTokens<=maxTokens);
}

test('workspace declaration search is conditional; default three workspace and ten v1 tools preserved',{timeout:30000},async()=>{
  const f=stage();
  try{
    assert.deepEqual(OPTIONAL_WORKSPACE_TOOL_NAMES,[tool,'get_workspace_revision_brief','get_workspace_task_scope','search_workspace_task_declarations','get_workspace_task_memory']);
    const view=createWorkspaceView(plan,selections);assert.deepEqual(view.capabilities,WORKSPACE_TOOL_NAMES);
    assert.throws(()=>view.declarations({query:'reserveItem'}));
    await session(f,baseArgs(f),async client=>{
      assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES].sort());
    });
    await session(f,['--manifest',f.pairs[1]],async client=>{
      assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...TOOL_NAMES].sort());
    });
  }finally{f.cleanup();}
});

test('actual stdio locates same reviewed symbol across distinct module namespaces and preserves coverage/line provenance',{timeout:30000},async()=>{
  const f=stage();
  try{
    const data=await prepare(f);
    const task=createWorkspaceView(plan,selections,data).taskScope({rootIds:['core/storage','client/inventory'],maxRows:32,maxBytes:8192,maxTokens:2048});
    assert.equal(task.scope.totals.indexedIncludingRoots,2);
    assert.deepEqual(task.indexBindings.map(b=>b.indexId),[...data].sort((a,b)=>a.moduleId.localeCompare(b.moduleId)).map(b=>b.index.indexId));
    assert.equal(task.roots.find(r=>r.qualifiedId==='client/inventory').indexed,true);
    assert.equal(task.roots.find(r=>r.qualifiedId==='core/storage').indexed,false);
    assert.equal(task.scope.rows.find(r=>r.qualifiedId==='services/inventory').indexed,true);
    assert.equal(task.scope.rows.find(r=>r.qualifiedId==='services/inventory').relation,'both');
    // Independent known-answer walk of the shipped 46-resource graph.
    // core/events is an ancestor of services/inventory, so two non-root
    // intermediate resources belong to both prerequisite and dependent sets.
    const harborView=createWorkspaceView(plan,selections,data);
    const pair={rootIds:['core/events','services/inventory'],maxRows:32,maxBytes:8192,maxTokens:2048};
    const harbor=harborView.taskScope(pair);
    assert.deepEqual(harbor.scope.totals,{prerequisiteOnly:7,dependentOnly:9,both:2,directPrerequisites:3,directDependents:6,uniqueRelated:18,includingRoots:20,indexedIncludingRoots:2});
    assert.deepEqual(harbor.scope.rows.filter(r=>r.relation==='both').map(r=>r.qualifiedId),['core/state','core/storage']);
    assert.equal(harbor.scope.rows.filter(r=>r.qualifiedId==='client/inventory').length,1);
    assert.equal(harbor.scope.rows.find(r=>r.qualifiedId==='client/inventory').directDependent,true);
    assert.deepEqual(harborView.taskScope({...pair,rootIds:[...pair.rootIds].reverse()}),harbor);
    assert.deepEqual(harborView.taskScope({...pair,maxRows:1}).scope.totals,harbor.scope.totals);
    const preview=run(f,['--workspace-host-config',...baseArgs(f).slice(1),...navArgs(f)]);
    assert.equal(preview.status,0,preview.stderr);
    const entry=JSON.parse(preview.stdout).mcpServers['simcontext-workspace'];
    assert.deepEqual(entry,{command:process.execPath,args:[cli,...baseArgs(f),...navArgs(f)]});
    await session(f,entry.args.slice(1),async client=>{
      const listing=(await client.listTools()).tools;
      assert.deepEqual(listing.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES,tool].sort());
      assert.ok(listing.find(t=>t.name===tool).annotations.readOnlyHint);
      const found=await query(client,{query:'DockInventory.reserveItem'});
      assert.equal(found.selectedModules,3);assert.equal(found.selectedResources,46);
      assert.equal(found.indexedModules,2);assert.equal(found.indexedResources,2);assert.equal(found.indexedFiles,2);assert.equal(found.indexedDeclarations,6);
      assert.deepEqual(found.searchedModuleIds,['client','services']);assert.equal(found.searchedIndexedResources,2);
      assert.deepEqual(found.rows.map(r=>[r.moduleId,r.qualifiedResourceId,r.fileId,r.path,r.startLine,r.endLine]),
        [['client','client/inventory','inventory-code','src/inventory.ts',6,8],['services','services/inventory','inventory-code','src/inventory.ts',4,8]]);
      for(const row of found.bindings){
        const expected=data.find(n=>n.moduleId===row.moduleId);
        assert.equal(row.snapshotId,expected.index.snapshotId);assert.equal(row.inventoryId,expected.inventory.inventoryId);assert.equal(row.indexId,expected.index.indexId);
      }
      budget(found,12,4096,700);
      const scoped=await query(client,{query:'reserveItem',resourceIds:['services/inventory']});
      assert.deepEqual(scoped.rows.map(r=>r.qualifiedResourceId),['services/inventory']);
      assert.deepEqual(scoped.searchedModuleIds,['services']);assert.equal(scoped.searchedIndexedResources,1);
      const module=await query(client,{query:'reserveItem',moduleIds:['client']});
      assert.deepEqual(module.rows.map(r=>r.qualifiedResourceId),['client/inventory']);
      const noModuleIndex=await query(client,{query:'reserveItem',moduleIds:['core']});
      assert.equal(noModuleIndex.matchedRows,0);assert.deepEqual(noModuleIndex.searchedModuleIds,[]);assert.equal(noModuleIndex.searchedIndexedResources,0);
      const noResourceIndex=await query(client,{query:'reserveItem',resourceIds:['services/jobs']});
      assert.equal(noResourceIndex.matchedRows,0);assert.deepEqual(noResourceIndex.unindexedRequestedResourceIds,['services/jobs']);
      assert.equal(noResourceIndex.searchedIndexedResources,0);
      const noMatch=await query(client,{query:'unmatched',resourceIds:['services/inventory']});
      assert.equal(noMatch.matchedRows,0);assert.deepEqual(noMatch.unindexedRequestedResourceIds,[]);assert.equal(noMatch.searchedIndexedResources,1);
      const summary=WorkspaceOutputs.get_workspace_summary.parse((await client.callTool({name:'get_workspace_summary',arguments:{}})).structuredContent);
      assert.equal(summary.selectedResources,46);
      const raw=JSON.stringify(found);assert.ok(!raw.includes(f.dir));assert.ok(!raw.includes('service-ready'));assert.ok(!raw.includes('client-ready'));assert.ok(!raw.includes('this.reserved'));
      for(const payload of [{query:'reserveItem',moduleIds:['unknown']},{query:'reserveItem',resourceIds:['services/unknown']},{query:'reserveItem',resourceIds:['inventory']},{query:'reserveItem',path:f.indexed[0].inventoryPath},{query:'reserveItem',maxRows:33},{query:'reserveItem',maxBytes:8193},{query:'reserveItem',maxTokens:2049}]){
        const invalid=await client.callTool({name:tool,arguments:payload});assert.equal(invalid.isError,true);
        assert.ok(!JSON.stringify(invalid).includes(f.dir));
      }
      // No source, inventory or index re-read while the explicitly reviewed session is running.
      for(const n of f.indexed){rmSync(n.root,{recursive:true,force:true});writeFileSync(n.inventoryPath,'{}');writeFileSync(n.indexPath,'{}');}
      assert.deepEqual(await query(client,{query:'DockInventory.reserveItem'}),found);
    });
    assert.equal(run(f,['--workspace-host-config',...baseArgs(f).slice(1),...navArgs(f)]).status,1);
  }finally{f.cleanup();}
});

test('global ranking collects complete per-module candidates, not each old top-20 projection, under exact independent budgets',{timeout:30000},async()=>{
  const f=stage();
  try{
    const services=f.indexed.find(n=>n.moduleId==='services'),client=f.indexed.find(n=>n.moduleId==='client');
    writeFileSync(join(services.root,'src/inventory.ts'),Array.from({length:45},(_,i)=>'export function reserve'+i+'() {}').join('\n'));
    writeFileSync(join(client.root,'src/inventory.ts'),'export function reserve() {}\n');
    const data=await prepare(f),serviceData=data.find(n=>n.moduleId==='services'),snap=selections.find(n=>n.moduleId==='services').snapshot;
    assert.equal(searchSourceNavigation(snap,serviceData.inventory,serviceData.index,'reserve').returned,20);
    await session(f,[...baseArgs(f),...navArgs(f)],async client=>{
      const wide=await query(client,{query:'reserve',maxRows:32,maxBytes:8192,maxTokens:2048});
      assert.equal(wide.matchedRows,46);assert.equal(wide.rows[0].moduleId,'client');assert.equal(wide.rows[0].name,'reserve');
      assert.ok(wide.rows.filter(r=>r.moduleId==='services').length>20);
      assert.ok(wide.rows.some(r=>r.moduleId==='services'&&r.name==='reserve20'));
      budget(wide,32,8192,2048);assert.equal(wide.truncated,true);
      const count=await query(client,{query:'reserve',maxRows:1,maxBytes:8192,maxTokens:2048});
      assert.equal(count.matchedRows,46);assert.equal(count.returnedRows,1);assert.equal(count.rows[0].moduleId,'client');budget(count,1,8192,2048);
      const byte=await query(client,{query:'reserve',maxRows:32,maxBytes:128,maxTokens:2048});
      assert.equal(byte.matchedRows,46);assert.equal(byte.returnedRows,0);budget(byte,32,128,2048);
      const tokens=await query(client,{query:'reserve',maxRows:32,maxBytes:8192,maxTokens:32});
      assert.equal(tokens.matchedRows,46);assert.equal(tokens.returnedRows,0);budget(tokens,32,8192,32);
    });
    const view=createWorkspaceView(plan,selections,data),reordered=createWorkspaceView(plan,[...selections].reverse(),[...data].reverse());
    assert.deepEqual(view.declarations({query:'reserve'}),reordered.declarations({query:'reserve'}));
    const task=view.taskDeclarations({rootIds:['services/inventory'],query:'reserve',maxRows:32,maxBytes:8192,maxTokens:2048});
    assert.equal(task.search.matchedRows,46);assert.equal(task.search.rows[0].qualifiedResourceId,'client/inventory');
    assert.ok(task.search.rows.filter(r=>r.relation==='root').length>20);budget(task.search,32,8192,2048);

  }finally{f.cleanup();}
});

test('wrong module, incomplete artifact, mismatched exact snapshot, duplicate module and malformed selections refuse startup',{timeout:30000},async()=>{
  const f=stage();
  try{
    const data=await prepare(f),service=f.indexed[0],client=f.indexed[1],serviceData=data[0],clientData=data[1];
    for(const args of [
      ['--module-source','unknown',service.inventoryPath,service.indexPath],
      ['--module-source','core',service.inventoryPath,service.indexPath], // same project as services, different exact snapshot
      ['--module-source','services',service.inventoryPath,client.indexPath],
      [...navArgs(f),'--module-source','services',service.inventoryPath,service.indexPath],
      ['--module-source','services',service.inventoryPath],
    ]){
      for(const command of ['--workspace','--workspace-host-config']){
        const invalid=run(f,[command,...baseArgs(f).slice(1),...args]);assert.equal(invalid.status,1,invalid.stderr);assert.equal(invalid.stdout,'');
      }
    }
    for(const invalidArtifact of [{}, {...serviceData.inventory,complete:false},clientData.inventory]){
      writeFileSync(service.inventoryPath,bytes(invalidArtifact));
      const invalid=run(f,['--workspace-host-config',...baseArgs(f).slice(1),...navArgs(f)]);assert.equal(invalid.status,1);assert.equal(invalid.stdout,'');
    }
    writeFileSync(service.inventoryPath,bytes(serviceData.inventory));
    const stale=clone(serviceData.index);stale.files[0].symbols[0].name='different';
    writeFileSync(service.indexPath,bytes(stale));assert.equal(run(f,['--workspace-host-config',...baseArgs(f).slice(1),...navArgs(f)]).status,1);
    assert.throws(()=>createWorkspaceView(plan,selections,[data[0],data[0]]));
    const view=createWorkspaceView(plan,selections,clone(data)),before=view.declarations({query:'reserveItem'});
    before.rows[0].name='changed';assert.equal(view.declarations({query:'reserveItem'}).rows[0].name,'reserveItem');
  }finally{f.cleanup();}
});

test('eight explicitly indexed modules retain all 2,048 matching declarations before global projection',{timeout:30000},async()=>{
  const f=stage();
  try{
    const p={workspaceVersion:1,workspace:{id:'bounded-navigation-workspace',example:true},modules:[],links:[]},selected=[],navigation=[];
    for(let i=0;i<8;i++){
      const m=clone(selections[0].snapshot.manifest);m.project.id='bounded-project-'+i;m.resources=[{id:'shared',kind:'shared',version:'1',description:'',dependencies:[]}];
      m.config.resources=['shared'];m.documentation=[];
      const snapshot=parseManifest(bytes(m)),moduleId='module-'+i;
      p.modules.push({id:moduleId,projectId:m.project.id,snapshotId:snapshot.snapshotId});selected.push({moduleId,snapshot});
      const path=join(f.dir,moduleId);mkdirSync(path);const root=realpathSync.native(path);
      const files=Array.from({length:4},(_,j)=>({id:'file-'+j,resourceId:'shared',path:'file-'+j+'.ts'}));
      for(const file of files)writeFileSync(join(root,file.path),Array.from({length:64},(_,j)=>'export function find'+j+'() {}').join('\n'));
      const inventory=await captureSourceInventory(snapshot,root,{sourceFilesVersion:1,project:{id:m.project.id,example:true},files});
      const index=await captureSourceNavigation(snapshot,root,inventory);
      navigation.push({moduleId,inventory,index});
    }
    const result=createWorkspaceView(p,selected,navigation).declarations({query:'find',maxRows:32,maxBytes:8192,maxTokens:2048});
    assert.equal(result.indexedModules,8);assert.equal(result.indexedResources,8);assert.equal(result.indexedFiles,32);
    assert.equal(result.indexedDeclarations,2048);assert.equal(result.matchedRows,2048);
    assert.equal(result.truncated,true);budget(result,32,8192,2048);
    assert.ok(result.returnedRows>20);
  }finally{f.cleanup();}
});

test('task-scoped declaration navigation searches full reviewed graph category and exposes coverage without reading source',{timeout:30000},async()=>{
  const f=stage(),bundle=join(f.dir,'task bundle.json'),badBundle=join(f.dir,'invalid bundle.json');
  try{
    const data=await prepare(f),view=createWorkspaceView(plan,selections,data),rootIds=['core/events','services/inventory'];
    const args={rootIds,query:'DockInventory.reserveItem',category:'all'};
    const all=view.taskDeclarations(args);
    assert.equal(all.search.scopeResources,20);assert.equal(all.search.indexedScopeResources,2);assert.equal(all.search.unindexedScopeResources,18);
    assert.deepEqual(all.search.rows.map(r=>[r.qualifiedResourceId,r.relation]),[['client/inventory','dependent'],['services/inventory','root']]);
    assert.deepEqual(view.taskDeclarations({...args,rootIds:[...rootIds].reverse()}),all);
    const roots=view.taskDeclarations({...args,category:'roots'}).search;
    assert.equal(roots.scopeResources,2);assert.equal(roots.indexedScopeResources,1);
    assert.deepEqual(roots.rows.map(r=>r.qualifiedResourceId),['services/inventory']);
    const dependents=view.taskDeclarations({...args,category:'dependents'}).search;
    assert.equal(dependents.scopeResources,11);assert.equal(dependents.indexedScopeResources,1);
    assert.deepEqual(dependents.rows.map(r=>r.qualifiedResourceId),['client/inventory']);
    for(const [category,count] of [['prerequisites',9],['both',2]]){
      const empty=view.taskDeclarations({...args,category}).search;
      assert.equal(empty.scopeResources,count);assert.equal(empty.indexedScopeResources,0);assert.equal(empty.matchedRows,0);
    }
    const sampled=view.taskScope({rootIds,maxRows:1});
    assert.equal(sampled.scope.truncated,true);assert.ok(!sampled.scope.rows.some(r=>r.qualifiedId==='client/inventory'));
    assert.ok(all.search.rows.some(r=>r.qualifiedResourceId==='client/inventory'));
    const limited=view.taskDeclarations({...args,maxRows:1}).search;
    assert.equal(limited.matchedRows,2);assert.equal(limited.scopeResources,20);budget(limited,1,4096,700);
    assert.ok(!JSON.stringify(all).includes(f.dir));assert.ok(!JSON.stringify(all).includes('this.reserved'));
    writeFileSync(bundle,serializeWorkspaceBundle(plan,selections,data));
    const invalid=clone(plan);invalid.links.push(invalid.links[0]);writeFileSync(badBundle,serializeWorkspaceBundle(invalid,selections,data));
    const cmd=run(f,['--workspace-task-declarations',bundle,'all',args.query,...rootIds]);assert.equal(cmd.status,0,cmd.stderr);
    assert.deepEqual(JSON.parse(cmd.stdout),all);
    const noImpact=run(f,['--workspace-task-declarations',badBundle,'all',args.query,...rootIds]);assert.equal(noImpact.status,2);assert.equal(JSON.parse(noImpact.stdout).search,null);
    await session(f,['--workspace-bundle',bundle],async client=>{
      assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES,tool].sort());
    });
    await session(f,['--workspace-bundle',bundle,'--task-scope'],async client=>{
      assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES,tool,'get_workspace_task_scope','search_workspace_task_declarations'].sort());
      async function call(input){const raw=await client.callTool({name:'search_workspace_task_declarations',arguments:input});assert.equal(raw.isError??false,false);return WorkspaceOutputs.search_workspace_task_declarations.parse(raw.structuredContent);}
      assert.deepEqual(await call(args),all);
      for(const invalid of [{...args,rootIds:['services/missing']},{...args,rootIds:['core/events','core/events']},{...args,category:'invalid'},{...args,path:f.dir}]){
        const result=await client.callTool({name:'search_workspace_task_declarations',arguments:invalid});assert.equal(result.isError,true);assert.ok(!JSON.stringify(result).includes(f.dir));
      }
      for(const n of f.indexed){rmSync(n.root,{recursive:true,force:true});rmSync(n.inventoryPath);rmSync(n.indexPath);}
      rmSync(bundle);assert.deepEqual(await call(args),all);
    });
    await session(f,['--workspace-bundle',badBundle,'--task-scope'],async client=>{
      const result=await client.callTool({name:'search_workspace_task_declarations',arguments:args});
      const parsed=WorkspaceOutputs.search_workspace_task_declarations.parse(result.structuredContent);
      assert.equal(parsed.graphValid,false);assert.equal(parsed.search,null);
    });
  }finally{f.cleanup();}
});

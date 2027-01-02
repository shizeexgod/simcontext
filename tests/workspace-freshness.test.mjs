import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Script} from 'node:vm';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,realpathSync,appendFileSync,existsSync,readdirSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,captureSourceInventory,compareWorkspaceBundles,createWorkspaceRevisionBrief,serializeWorkspaceBundle,checkWorkspaceFreshness,createGuardedWorkspaceContext,createGuardedWorkspaceTaskBrief,createGuardedWorkspaceMemoryTaskBrief,createGuardedWorkspaceMemoryContext,prepareWorkspaceContext,evaluateWorkspaceTaskMemory,generateWorkspaceMemoryInspectorHtml,generateWorkspaceFreshnessInspectorHtml,captureWorkspaceHandoff,checkWorkspaceHandoff,updateWorkspaceHandoff,generateWorkspaceInspectorHtml,exportWorkspaceMemoryObsidianVault,createWorkspaceTaskBrief,countTokens,WorkspaceFreshnessError,WORKSPACE_TOOL_NAMES,WorkspaceOutputs} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const pong=new URL('../examples/csharp-pong-review/',import.meta.url);
const encode=v=>Buffer.from(JSON.stringify(v));
const snapshot=(id,resources)=>parseManifest(encode({
  manifestVersion:1,project:{id,name:id,sdkVersion:'fixture-1',example:true},
  resources:resources.map(([id,dependencies])=>({id,kind:'shared',version:'1',description:id,dependencies})),
  documentation:[],config:{name:id,tickRate:20,maxPlayers:4,resources:resources.map(r=>r[0])},
  policy:{tickRate:{min:1,max:60},maxPlayers:{min:1,max:16}}
}));
const stages=[
  {moduleId:'logic',snapshot:snapshot('logic-project',[['shared',[]],['api',['shared']],['decoy',[]]])},
  {moduleId:'world',snapshot:snapshot('world-project',[['shared',[]],['bridge',['shared']],['view',['bridge']],['decoy',[]]])}
];
const plan=(selections,links)=>({workspaceVersion:1,workspace:{id:'review-lab',example:true},
  modules:selections.map(s=>({id:s.moduleId,projectId:s.snapshot.manifest.project.id,snapshotId:s.snapshot.snapshotId})),links});
const cross={consumer:{moduleId:'world',resourceId:'bridge'},prerequisite:{moduleId:'logic',resourceId:'api'}};
const selectionFor=snapshot=>({sourceFilesVersion:1,project:{id:snapshot.manifest.project.id,example:true},snapshotId:snapshot.snapshotId,
  files:snapshot.manifest.resources.map(r=>({id:r.id,resourceId:r.id,path:r.id+'.txt'}))});
async function stage(fn){
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-freshness-')));
  try{
    const modules=[];
    for(const {moduleId,snapshot} of stages){
      const root=join(dir,moduleId);mkdirSync(root);
      const picked=selectionFor(snapshot);
      for(const file of picked.files)writeFileSync(join(root,file.path),moduleId+'/'+file.id+'\n');
      const inventory=await captureSourceInventory(snapshot,root,picked);
      modules.push({moduleId,root,inventory});
    }
    const workspace=plan(stages,[cross]),bundle=Buffer.from(serializeWorkspaceBundle(workspace,stages));
    const bundleFile=join(dir,'workspace.json');writeFileSync(bundleFile,bundle);
    const args=modules.flatMap(m=>{const file=join(dir,m.moduleId+'.json');writeFileSync(file,encode(m.inventory));return [m.moduleId,m.root,file];});
    const run=(...rest)=>spawnSync(process.execPath,[cli,'--check-workspace-freshness',bundleFile,...rest],{cwd:dir,encoding:'utf8',timeout:15000});
    return await fn({dir,modules,bundle,bundleFile,workspace,args,run});
  }finally{rmSync(dir,{recursive:true,force:true});}
}
test('workspace freshness is deterministic, explicitly scoped, and follows qualified cross-module consumers',()=>stage(async({dir,modules,bundle,bundleFile,args,run})=>{
  const clean=await checkWorkspaceFreshness(bundle,modules);
  assert.equal(clean.ready,true);assert.equal(clean.verifiedLive,false);assert.equal(clean.atomicWorkspaceCheck,false);
  assert.deepEqual(clean.coverage,{checkedFiles:7,coveredResources:7,totalResources:7,partialCoverageAllowed:false,unmappedQualifiedIds:[]});
  assert.deepEqual(clean,await checkWorkspaceFreshness(bundle,[...modules].reverse()));
  assert.equal(run(...args).status,0);
  assert.deepEqual(JSON.parse(run(...args).stdout),clean);
  const file=join(modules[0].root,'shared.txt'),original=readFileSync(file);
  appendFileSync(file,'changed\n');
  const result=run(...args);assert.equal(result.status,2,result.stderr);
  const report=JSON.parse(result.stdout);
  assert.deepEqual(report.changedResourceIds,['logic/shared']);
  assert.deepEqual(report.impact,{directlyAffected:['logic/api'],transitivelyAffected:['world/bridge','world/view'],
    allAffected:['logic/api','world/bridge','world/view'],reviewResourceIds:['logic/api','logic/shared','world/bridge','world/view']});
  assert.deepEqual(report.modules[0].changedFiles,[{id:'shared',resourceId:'shared',path:'shared.txt',status:'changed',qualifiedId:'logic/shared'}]);
  assert.deepEqual(report.modules[1].changedFiles,[]);assert.ok(!result.stdout.includes(dir));
  assert.deepEqual(readFileSync(bundleFile),bundle);assert.notDeepEqual(readFileSync(file),original);
  writeFileSync(file,original);assert.equal(run(...args).status,0);
  rmSync(join(modules[1].root,'shared.txt'));const missing=JSON.parse(run(...args).stdout);
  assert.deepEqual(missing.changedResourceIds,['world/shared']);assert.equal(missing.modules[1].changedFiles[0].status,'missing');
}));
test('multiple roots union impact without double counting direct and transitive relationships',()=>stage(async({modules,bundle})=>{
  appendFileSync(join(modules[0].root,'shared.txt'),'a');
  appendFileSync(join(modules[0].root,'api.txt'),'b');
  appendFileSync(join(modules[1].root,'shared.txt'),'c');
  const report=await checkWorkspaceFreshness(bundle,modules);
  assert.deepEqual(report.changedResourceIds,['logic/api','logic/shared','world/shared']);
  assert.deepEqual(report.impact.directlyAffected,['world/bridge']);
  assert.deepEqual(report.impact.transitivelyAffected,['world/view']);
  assert.deepEqual(report.impact.allAffected,['world/bridge','world/view']);
}));
test('module inventories must match pinned identity; partial coverage explicit; invalid graph withholds impact',()=>stage(async({dir,modules,bundle,workspace,args,run})=>{
  await assert.rejects(()=>checkWorkspaceFreshness(bundle,[modules[0]]),/one local root/);
  await assert.rejects(()=>checkWorkspaceFreshness(bundle,[modules[0],modules[0]]),/one local root/);
  await assert.rejects(()=>checkWorkspaceFreshness(bundle,[{...modules[0],moduleId:'unknown'},modules[1]]));
  await assert.rejects(()=>checkWorkspaceFreshness(bundle,[{...modules[0],inventory:modules[1].inventory},modules[1]]));
  assert.equal(run(...args.slice(0,3)).status,1);
  const picked=selectionFor(stages[0].snapshot);picked.files=picked.files.slice(0,2);
  const partial=await captureSourceInventory(stages[0].snapshot,modules[0].root,picked);
  const selections=[{...modules[0],inventory:partial},modules[1]];
  const result=await checkWorkspaceFreshness(bundle,selections);
  assert.equal(result.ready,false);assert.deepEqual(result.coverage.unmappedQualifiedIds,['logic/decoy']);
  assert.ok(result.modules[0].blockers.includes('partial-coverage-not-allowed'));
  assert.equal((await checkWorkspaceFreshness(bundle,selections,{allowPartialCoverage:true})).ready,true);
  const partialFile=join(dir,'partial.json');writeFileSync(partialFile,encode(partial));
  assert.equal(run('--allow-partial-coverage',args[0],args[1],partialFile,...args.slice(3)).status,0);
  assert.equal(run('--allow-partial-coverage','--allow-partial-coverage',...args).status,1);
  appendFileSync(join(modules[0].root,'shared.txt'),'changed');
  assert.equal((await checkWorkspaceFreshness(bundle,selections,{allowPartialCoverage:true})).ready,false);
  const invalid={...workspace,links:[...workspace.links,{consumer:{moduleId:'world',resourceId:'missing'},prerequisite:cross.prerequisite}]};
  const broken=await checkWorkspaceFreshness(Buffer.from(serializeWorkspaceBundle(invalid,stages)),modules);
  assert.equal(broken.ready,false);assert.equal(broken.graphValid,false);assert.equal(broken.impact,null);
}));
test('portable reviewed declaration artifacts must be a byte-matched subset of local guard inventory without needing parser',async()=>{
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-freshness-index-')));
  try{
    const indexed=parseManifest(readFileSync(new URL('manifest.json',pong)));
    const oldInventory=JSON.parse(readFileSync(new URL('inventory.json',pong),'utf8'));
    const index=JSON.parse(readFileSync(new URL('index.json',pong),'utf8'));
    const other=stages[0],root=join(dir,'indexed'),otherRoot=join(dir,'other');mkdirSync(root);mkdirSync(otherRoot);
    const selection={sourceFilesVersion:1,project:oldInventory.project,snapshotId:indexed.snapshotId,
      files:oldInventory.files.map(({id,resourceId,path})=>({id,resourceId,path}))};
    // Authored placeholders, never claim the original upstream bytes.
    for(const file of selection.files){mkdirSync(dirname(join(root,file.path)),{recursive:true});writeFileSync(join(root,file.path),'fixture, not original source\n');}
    const inventory=await captureSourceInventory(indexed,root,selection);
    const picked=selectionFor(other.snapshot);
    for(const file of picked.files)writeFileSync(join(otherRoot,file.path),file.id);
    const otherInventory=await captureSourceInventory(other.snapshot,otherRoot,picked);
    const chosen=[{moduleId:'game',snapshot:indexed},other];
    const bundle=Buffer.from(serializeWorkspaceBundle(plan(chosen,[]),chosen,[{moduleId:'game',inventory:oldInventory,index}]));
    const base=[{moduleId:'game',root,inventory},{moduleId:other.moduleId,root:otherRoot,inventory:otherInventory}];
    const report=await checkWorkspaceFreshness(bundle,base);
    assert.equal(report.ready,false);assert.equal(report.modules[0].navigationMatchesReviewedInventory,false);
    assert.deepEqual(report.modules[0].blockers,['navigation-inventory-mismatch']);
    assert.deepEqual(report.changedResourceIds,[]);
    await assert.rejects(()=>createGuardedWorkspaceContext(bundle,base),WorkspaceFreshnessError);
    const matching=await checkWorkspaceFreshness(bundle,[{...base[0],inventory:oldInventory},base[1]]);
    assert.equal(matching.modules[0].navigationMatchesReviewedInventory,true);assert.equal(matching.ready,false);
    assert.ok(matching.modules[0].blockers.includes('reviewed-files-changed'));
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('guarded workspace host config and actual MCP launch check every explicit module; running session stays static',()=>stage(async({dir,modules,bundle,bundleFile,args})=>{
  const guarded=await createGuardedWorkspaceContext(bundle,modules);
  assert.equal(guarded.report.ready,true);assert.equal(guarded.bundle.verifiedLive,false);
  assert.deepEqual(guarded.bundle.view.capabilities,WORKSPACE_TOOL_NAMES);
  const run=(command,...flags)=>spawnSync(process.execPath,[cli,command,bundleFile,...flags],{cwd:dir,encoding:'utf8',timeout:15000});
  const preview=run('--guarded-workspace-bundle-host-config','--baseline',bundleFile,'--task-scope',...args);
  assert.equal(preview.status,0,preview.stderr);
  const endpoint=JSON.parse(preview.stdout).mcpServers['simcontext-workspace-guarded'];
  assert.deepEqual(endpoint,{command:process.execPath,args:[cli,'--guarded-workspace-bundle',bundleFile,'--baseline',bundleFile,'--task-scope',...args]});
  const client=new Client({name:'guarded-workspace-test',version:'1.0.0'});
  try{
    await client.connect(new StdioClientTransport(endpoint));
    const names=(await client.listTools()).tools.map(t=>t.name);
    assert.ok(names.includes('get_workspace_revision_brief'));assert.ok(names.includes('get_workspace_task_scope'));
    const summary=await client.callTool({name:'get_workspace_summary',arguments:{}});
    assert.equal(WorkspaceOutputs.get_workspace_summary.parse(summary.structuredContent).selectedResources,7);
    appendFileSync(join(modules[0].root,'shared.txt'),'changed');
    const refused=run('--guarded-workspace-bundle',...args);
    assert.equal(refused.status,1);assert.equal(refused.stdout,'');assert.match(refused.stderr,/freshness gate failed/);
    const noPreview=run('--guarded-workspace-bundle-host-config',...args);
    assert.equal(noPreview.status,1);assert.equal(noPreview.stdout,'');
    await assert.rejects(()=>createGuardedWorkspaceContext(bundle,modules),error=>{
      assert.ok(error instanceof WorkspaceFreshnessError);
      assert.deepEqual(error.report.changedResourceIds,['logic/shared']);return true;
    });
    // Removing the source tree and bundle after successful startup does not
    // give the running session a new file read or change its static graph.
    rmSync(modules[0].root,{recursive:true});rmSync(bundleFile);
    const still=await client.callTool({name:'get_workspace_summary',arguments:{}});
    assert.deepEqual(WorkspaceOutputs.get_workspace_summary.parse(still.structuredContent),WorkspaceOutputs.get_workspace_summary.parse(summary.structuredContent));
  }finally{await client.close();}
}));
test('guarded workspace launch rejects partial coverage without explicit opt-in, stale bytes even with opt-in, and malformed flags',()=>stage(async({dir,modules,bundle,bundleFile,args})=>{
  const fileSelection=selectionFor(stages[0].snapshot);fileSelection.files=fileSelection.files.slice(0,2);
  const inventory=await captureSourceInventory(stages[0].snapshot,modules[0].root,fileSelection);
  const selected=[{...modules[0],inventory},modules[1]];
  await assert.rejects(()=>createGuardedWorkspaceContext(bundle,selected),WorkspaceFreshnessError);
  assert.equal((await createGuardedWorkspaceContext(bundle,selected,{allowPartialCoverage:true})).report.ready,true);
  const partial=join(dir,'partial.json');writeFileSync(partial,encode(inventory));
  const partialArgs=[args[0],args[1],partial,...args.slice(3)];
  const preview=(...flags)=>spawnSync(process.execPath,[cli,'--guarded-workspace-bundle-host-config',bundleFile,...flags],{encoding:'utf8',timeout:15000});
  assert.equal(preview(...partialArgs).status,1);
  const allowed=preview('--allow-partial-coverage',...partialArgs);assert.equal(allowed.status,0,allowed.stderr);
  assert.ok(JSON.parse(allowed.stdout).mcpServers['simcontext-workspace-guarded'].args.includes('--allow-partial-coverage'));
  assert.equal(preview('--task-scope','--task-scope',...args).status,1);
  assert.equal(preview('--baseline',...args).status,1);
  appendFileSync(join(modules[0].root,'shared.txt'),'changed');
  assert.equal(preview('--allow-partial-coverage',...partialArgs).status,1);
}));

test('guarded portable task handoff binds reviewed byte coverage, respects budgets and refuses stale or partial input',()=>stage(async({dir,modules,bundle,bundleFile,args})=>{
  const input={rootIds:['logic/shared'],format:'markdown',maxBytes:4096,maxTokens:1000};
  const brief=await createGuardedWorkspaceTaskBrief(bundle,modules,input);
  assert.equal(brief.bytes,Buffer.byteLength(brief.text));assert.equal(brief.tokens,countTokens(brief.text));
  assert.ok(brief.bytes<=input.maxBytes&&brief.tokens<=input.maxTokens);
  const parsed=JSON.parse(brief.text.split('\n').find(x=>x.startsWith('{')));
  assert.equal(parsed.verifiedLive,false);
  assert.deepEqual(parsed.freshness,{evidence:'selected-byte-check-at-export',atomicWorkspaceCheck:false,
    checkedFiles:7,coveredResources:7,totalResources:7,
    modules:modules.map(m=>({moduleId:m.moduleId,inventoryId:m.inventory.inventoryId}))});
  const regular=JSON.parse(createWorkspaceTaskBrief(bundle,{...input,format:'json'}).text);
  const {freshness,...staticFields}=parsed;
  assert.deepEqual(staticFields,regular);
  assert.equal(brief.text.includes(dir),false);
  assert.deepEqual(await createGuardedWorkspaceTaskBrief(bundle,[...modules].reverse(),input),brief);
  const run=(output,...tail)=>spawnSync(process.execPath,[cli,'--export-workspace-task-brief',bundleFile,output,'logic/shared',...tail],{cwd:dir,encoding:'utf8',timeout:15000});
  const output=join(dir,'brief.md');const made=run(output,'--max-bytes','4096','--max-tokens','1000','--guarded-modules',...args);
  assert.equal(made.status,0,made.stderr);assert.equal(readFileSync(output,'utf8'),brief.text);
  assert.equal(run(output,'--guarded-modules',...args).status,1);assert.equal(readFileSync(output,'utf8'),brief.text);
  const absent=join(dir,'refused.json');
  assert.equal(run(absent,'--max-bytes','512','--max-tokens','128','--guarded-modules',...args).status,1);
  assert.equal(run(absent,'--guarded-modules',...args.slice(0,3)).status,1);
  assert.equal(run(absent,'--guarded-modules',...args,'--max-bytes','4096').status,1);
  const selection=selectionFor(stages[0].snapshot);selection.files=selection.files.slice(0,2);
  const partial=await captureSourceInventory(stages[0].snapshot,modules[0].root,selection);
  const partialFile=join(dir,'partial.json');writeFileSync(partialFile,encode(partial));
  assert.equal(run(absent,'--guarded-modules',args[0],args[1],partialFile,...args.slice(3)).status,1);
  await assert.rejects(()=>createGuardedWorkspaceTaskBrief(bundle,[{...modules[0],inventory:partial},modules[1]],input),WorkspaceFreshnessError);
  appendFileSync(join(modules[0].root,'shared.txt'),'changed');
  await assert.rejects(()=>createGuardedWorkspaceTaskBrief(bundle,modules,input),WorkspaceFreshnessError);
  const refused=run(absent,'--guarded-modules',...args);assert.equal(refused.status,1);assert.equal(refused.stdout,'');
  assert.match(refused.stderr,/freshness gate failed/);assert.equal(existsSync(absent),false);
  assert.equal(readFileSync(output,'utf8'),brief.text);
}));

// Execute the new panel's event handlers against a minimal DOM contract.
// This checks state and navigation callbacks without asserting visual rendering.
function runFreshPanel(html){
  const model=JSON.parse(html.match(/<script type="application\/json" id="workspace-data">([\s\S]*?)<\/script>/)[1]);
  const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const start=script.indexOf('const fresh=model.freshness;');assert.ok(start>0);
  const el=(tag,text,cls)=>({tag,textContent:text??'',className:cls??'',children:[],hidden:true,events:{},
    append(...rows){this.children.push(...rows)},addEventListener(event,fn){this.events[event]=fn;},
    classList:{add(value){assert.ok(value);}}});
  const nodes=new Map(),selected=[];
  const $=id=>{if(!nodes.has(id))nodes.set(id,el('div'));return nodes.get(id);};$('fresh-category').value='files';
  new Script(script.slice(start)).runInNewContext({model,el,$,set:(id,text)=>{$(id).textContent=String(text)},replace:(node,...rows)=>{node.children=rows;},choose:(id,focus)=>selected.push([id,focus])});
  return {$,selected,category(value){$('fresh-category').value=value;$('fresh-category').events.change();}};
}

test('offline freshness inspector preserves the exact check report and qualified impact, with safe static rendering',()=>stage(async({dir,modules,bundle,bundleFile,args,workspace})=>{
  const unpack=html=>JSON.parse(html.match(/<script type="application\/json" id="workspace-data">([\s\S]*?)<\/script>/)[1]);
  const verify=({html,report})=>{
    assert.deepEqual(unpack(html).freshness,report);
    assert.ok(html.includes('id="freshness-panel"')&&html.includes("connect-src 'none'"));
    assert.equal(html.includes(dir),false);
    const script=html.match(/<script>([\s\S]*?)<\/script>/)[1],styles=html.match(/<style>([\s\S]*?)<\/style>/)[1];
    new Script(script); // syntax check, not a browser rendering claim
    for(const content of [script,styles])assert.ok(html.includes('sha256-'+createHash('sha256').update(content).digest('base64')));
    assert.ok(Buffer.byteLength(html)<512*1024);
  };
  const intact=await generateWorkspaceFreshnessInspectorHtml(bundle,modules);
  verify(intact);assert.equal(intact.report.ready,true);
  assert.deepEqual(intact.report,await checkWorkspaceFreshness(bundle,modules));
  assert.deepEqual(await generateWorkspaceFreshnessInspectorHtml(bundle,[...modules].reverse()),intact);
  const normal=generateWorkspaceInspectorHtml(workspace,stages);
  assert.equal(Object.hasOwn(unpack(normal),'freshness'),false);assert.equal(normal.includes('id="freshness-panel"'),false);
  const run=(out,...flags)=>spawnSync(process.execPath,[cli,'--inspect-workspace-freshness',bundleFile,out,...flags],{cwd:dir,encoding:'utf8',timeout:15000});
  const out=join(dir,'fresh.html'),blocked=join(dir,'blocked.html'),bad=join(dir,'bad.html');
  assert.equal(run(out,...args).status,0);assert.equal(readFileSync(out,'utf8'),intact.html);
  appendFileSync(join(modules[0].root,'shared.txt'),'changed');
  rmSync(join(modules[1].root,'decoy.txt'));
  const changed=await generateWorkspaceFreshnessInspectorHtml(bundle,modules);verify(changed);
  assert.equal(changed.report.ready,false);
  assert.deepEqual(changed.report.changedResourceIds,['logic/shared','world/decoy']);
  assert.deepEqual(changed.report.impact.directlyAffected,['logic/api']);
  assert.deepEqual(changed.report.impact.transitivelyAffected,['world/bridge','world/view']);
  const panel=runFreshPanel(changed.html);
  assert.equal(panel.$('fresh-state').textContent,'Refresh required');
  assert.equal(panel.$('fresh-list').children.length,2);
  panel.$('fresh-list').children[0].events.click();assert.deepEqual(panel.selected,[['logic/shared',true]]);
  panel.category('direct');assert.equal(panel.$('fresh-list').children[0].children[1].textContent,'logic/api');
  panel.category('transitive');assert.equal(panel.$('fresh-list').children[1].children[1].textContent,'world/view');
  panel.category('unmapped');assert.match(panel.$('fresh-list').children[0].textContent,/No rows/);
  assert.equal(run(blocked,...args).status,2);assert.equal(readFileSync(blocked,'utf8'),changed.html);
  assert.equal(run(out,...args).status,1);assert.equal(readFileSync(out,'utf8'),intact.html);
  assert.equal(run(bad,...args.slice(0,3)).status,1);assert.equal(existsSync(bad),false);
  const invalid={...workspace,links:[...workspace.links,{...workspace.links[0]}]};
  const invalidResult=await generateWorkspaceFreshnessInspectorHtml(Buffer.from(serializeWorkspaceBundle(invalid,stages)),modules);
  assert.equal(invalidResult.report.graphValid,false);assert.equal(invalidResult.report.impact,null);verify(invalidResult);
}));

test('freshness inspector shows explicit partial coverage without falsely certifying all selected resources',()=>stage(async({dir,modules,bundle,bundleFile,args})=>{
  const fileSelection=selectionFor(stages[0].snapshot);fileSelection.files=fileSelection.files.slice(0,2);
  const inventory=await captureSourceInventory(stages[0].snapshot,modules[0].root,fileSelection);
  const chosen=[{...modules[0],inventory},modules[1]];
  const checked=await generateWorkspaceFreshnessInspectorHtml(bundle,chosen,{allowPartialCoverage:true});
  assert.equal(checked.report.ready,true);assert.deepEqual(checked.report.coverage.unmappedQualifiedIds,['logic/decoy']);
  assert.ok(checked.html.includes('Partial coverage was explicitly allowed.'));
  const panel=runFreshPanel(checked.html);assert.equal(panel.$('fresh-state').textContent,'Partial selection matches');
  panel.category('unmapped');assert.equal(panel.$('fresh-list').children[0].children[1].textContent,'logic/decoy');
  panel.$('fresh-list').children[0].events.click();assert.deepEqual(panel.selected,[['logic/decoy',true]]);
  assert.equal((await generateWorkspaceFreshnessInspectorHtml(bundle,chosen)).report.ready,false);
  const partial=join(dir,'partial.json'),out=join(dir,'partial.html');writeFileSync(partial,encode(inventory));
  const result=spawnSync(process.execPath,[cli,'--inspect-workspace-freshness',bundleFile,out,'--allow-partial-coverage',args[0],args[1],partial,...args.slice(3)],{encoding:'utf8',timeout:15000});
  assert.equal(result.status,0,result.stderr);assert.equal(readFileSync(out,'utf8'),checked.html);
}));


const memoryNotes={workspaceNotesVersion:1,workspace:{id:'review-lab',example:true},notes:[
  {id:'world-note',kind:'decision',title:'World integration',summary:'Reviewed world view and shared service prerequisite.',rootIds:['world/view']},
  {id:'logic-note',kind:'handoff',title:'Logic scoped',summary:'Independent logic decision.',rootIds:['logic/shared']},
  {id:'decoy-note',kind:'handoff',title:'Unrelated scope',summary:'Keep the independent world decoy.',rootIds:['world/decoy']},
]};
test('workspace memory binds qualified prerequisite closures and byte evidence; only scoped fresh notes return',()=>stage(async({dir,modules,bundle})=>{
  const saved=await captureWorkspaceHandoff(bundle,modules,memoryNotes);
  const world=saved.notes.find(n=>n.id==='world-note');
  assert.deepEqual(world.references.map(r=>r.qualifiedId),['logic/api','logic/shared','world/bridge','world/shared','world/view']);
  assert.deepEqual(saved,await captureWorkspaceHandoff(bundle,[...modules].reverse(),{...memoryNotes,notes:[...memoryNotes.notes].reverse()}));
  assert.ok(!JSON.stringify(saved).includes(dir));assert.ok(!JSON.stringify(saved).includes('shared.txt'));
  const fresh=await checkWorkspaceHandoff(bundle,modules,saved);
  assert.equal(fresh.allFresh,true);assert.equal(fresh.checkedFiles,7);assert.equal(fresh.verifiedLive,false);
  assert.deepEqual(fresh.freshNotes.map(n=>n.id),['decoy-note','logic-note','world-note']);
  const original=readFileSync(join(modules[0].root,'shared.txt'));appendFileSync(join(modules[0].root,'shared.txt'),'drift');
  await assert.rejects(()=>checkWorkspaceHandoff(bundle,modules,saved),WorkspaceFreshnessError);
  const current=[{...modules[0],inventory:await captureSourceInventory(stages[0].snapshot,modules[0].root,selectionFor(stages[0].snapshot))},modules[1]];
  const changed=await checkWorkspaceHandoff(bundle,current,saved);
  assert.equal(changed.allFresh,false);
  assert.deepEqual(changed.notes.map(n=>[n.id,n.status,n.changedResources]),[
    ['decoy-note','fresh',[]],['logic-note','stale',['logic/shared']],['world-note','stale',['logic/shared']]]);
  assert.deepEqual(changed.freshNotes.map(n=>n.id),['decoy-note']);
  assert.ok(!JSON.stringify(changed).includes('Reviewed world view'));assert.ok(!JSON.stringify(changed).includes('Independent logic decision'));
  writeFileSync(join(modules[0].root,'shared.txt'),original);
  assert.equal((await checkWorkspaceHandoff(bundle,modules,saved)).allFresh,true);
  appendFileSync(join(modules[1].root,'shared.txt'),'world change');
  const w=[modules[0],{...modules[1],inventory:await captureSourceInventory(stages[1].snapshot,modules[1].root,selectionFor(stages[1].snapshot))}];
  const distinct=await checkWorkspaceHandoff(bundle,w,saved);
  assert.deepEqual(distinct.notes.map(n=>[n.id,n.status]),[['decoy-note','fresh'],['logic-note','fresh'],['world-note','stale']]);
  assert.deepEqual(distinct.notes.at(-1).changedResources,['world/shared']);
}));
test('workspace memory notices qualified graph rewiring and missing reviewed roots while refusing tampered artifacts',()=>stage(async({modules,bundle,workspace})=>{
  const saved=await captureWorkspaceHandoff(bundle,modules,memoryNotes);
  const disconnected=Buffer.from(serializeWorkspaceBundle({...workspace,links:[]},stages));
  const changed=await checkWorkspaceHandoff(disconnected,modules,saved);
  assert.equal(changed.notes.at(-1).status,'stale');assert.equal(changed.notes.at(-1).scopeChanged,true);
  assert.deepEqual(changed.notes.at(-1).changedResources,['world/bridge']);
  assert.deepEqual(changed.freshNotes.map(n=>n.id),['decoy-note','logic-note']);
  const modified=structuredClone(stages[1].snapshot.manifest);
  modified.resources=modified.resources.filter(r=>r.id!=='decoy');modified.config.resources=modified.config.resources.filter(id=>id!=='decoy');
  const next={moduleId:'world',snapshot:parseManifest(encode(modified))};
  const chosen=[stages[0],next],revised=Buffer.from(serializeWorkspaceBundle(plan(chosen,[cross]),chosen));
  const selected=[modules[0],{...modules[1],inventory:await captureSourceInventory(next.snapshot,modules[1].root,selectionFor(next.snapshot))}];
  const missing=await checkWorkspaceHandoff(revised,selected,saved);
  assert.deepEqual(missing.notes[0].missingResources,['world/decoy']);assert.equal(missing.notes[0].status,'missing');
  assert.ok(!JSON.stringify(missing).includes('Keep the independent world decoy.'));
  assert.deepEqual(missing.freshNotes.map(n=>n.id),['logic-note']);
  const tampered=structuredClone(saved);tampered.notes[0].summary='tampered';
  await assert.rejects(()=>checkWorkspaceHandoff(bundle,modules,tampered),/identity mismatch/);
  await assert.rejects(()=>captureWorkspaceHandoff(bundle,modules,{...memoryNotes,notes:[memoryNotes.notes[0],memoryNotes.notes[0]]}),/Duplicate/);
  await assert.rejects(()=>captureWorkspaceHandoff(bundle,modules,{...memoryNotes,notes:[{...memoryNotes.notes[0],rootIds:['world/absent']}]}),/missing or invalid/);
  await assert.rejects(()=>captureWorkspaceHandoff(bundle,modules,{...memoryNotes,workspace:{id:'other',example:true}}),/same reviewed workspace/);
  await assert.rejects(()=>captureWorkspaceHandoff(bundle,[modules[0]],memoryNotes),/one local root/);
}));
test('actual workspace handoff CLI is exclusive, byte-gated, and withholds stale prose after explicit inventory refresh',()=>stage(async({dir,modules,bundle,bundleFile,args})=>{
  const input=join(dir,'notes.json'),out=join(dir,'handoff.json');writeFileSync(input,encode(memoryNotes));
  const run=(...flags)=>spawnSync(process.execPath,[cli,...flags],{cwd:dir,encoding:'utf8',timeout:15000});
  const capture=['--capture-workspace-handoff',bundleFile,input,out,...args];
  const made=run(...capture);assert.equal(made.status,0,made.stderr);
  assert.equal(JSON.parse(made.stdout).notes,3);const saved=readFileSync(out);
  assert.deepEqual(JSON.parse(saved),await captureWorkspaceHandoff(bundle,modules,memoryNotes));
  assert.equal(run(...capture).status,1);assert.deepEqual(readFileSync(out),saved);
  const check=run('--check-workspace-handoff',bundleFile,out,...args);assert.equal(check.status,0,check.stderr);
  appendFileSync(join(modules[0].root,'shared.txt'),'drift');
  const refused=run('--check-workspace-handoff',bundleFile,out,...args);assert.equal(refused.status,1);assert.equal(refused.stdout,'');
  const newOutput=join(dir,'new.json');assert.equal(run('--capture-workspace-handoff',bundleFile,input,newOutput,...args).status,1);assert.equal(existsSync(newOutput),false);
  const newInventory=await captureSourceInventory(stages[0].snapshot,modules[0].root,selectionFor(stages[0].snapshot));
  const file=join(dir,'logic-now.json');writeFileSync(file,encode(newInventory));
  const stale=run('--check-workspace-handoff',bundleFile,out,args[0],args[1],file,...args.slice(3));
  assert.equal(stale.status,2,stale.stderr);assert.deepEqual(JSON.parse(stale.stdout).freshNotes.map(n=>n.id),['decoy-note']);
  assert.equal(stale.stdout.includes('Reviewed world view'),false);
}));

test('task memory includes only fresh notes whose entire root scope is a reviewed task prerequisite',()=>stage(async({dir,modules,bundle,bundleFile,args})=>{
  const mixed={...memoryNotes,notes:[...memoryNotes.notes,{id:'mixed',kind:'decision',title:'Mixed scope',summary:'Never expose unrelated mixed scope prose.',rootIds:['world/view','world/decoy']}]};
  const handoff=await captureWorkspaceHandoff(bundle,modules,mixed);
  const opts={rootIds:['world/view'],maxBytes:8192,maxTokens:2048};
  const brief=await createGuardedWorkspaceMemoryTaskBrief(bundle,modules,handoff,opts);
  const value=JSON.parse(brief.text);
  assert.deepEqual(value.memory.rows.map(n=>n.id),['world-note','logic-note']);
  assert.equal(value.memory.relevant,2);assert.equal(value.memory.fresh,2);assert.equal(value.memory.withheldStaleOrMissing,0);
  assert.ok(!brief.text.includes('mixed scope prose')&&!brief.text.includes('Keep the independent'));
  assert.equal(brief.tokens,countTokens(brief.text));assert.equal(brief.bytes,Buffer.byteLength(brief.text));
  assert.deepEqual(brief,await createGuardedWorkspaceMemoryTaskBrief(bundle,[...modules].reverse(),handoff,opts));
  const limited=await createGuardedWorkspaceMemoryTaskBrief(bundle,modules,handoff,{...opts,maxTokens:850,format:'markdown'});
  assert.ok(limited.tokens<=850);assert.ok(limited.bytes<=8192);
  const smaller=await createGuardedWorkspaceMemoryTaskBrief(bundle,modules,handoff,{...opts,maxBytes:2400});
  assert.ok(smaller.bytes<=2400);assert.deepEqual(JSON.parse(smaller.text).memory.rows,value.memory.rows.slice(0,JSON.parse(smaller.text).memory.returned));
  const long=await captureWorkspaceHandoff(bundle,modules,{...memoryNotes,notes:Array.from({length:8},(_,i)=>({
    id:'long-'+i,kind:'decision',title:'Long '+i,summary:('Reviewed evidence <tag> ` fence '+i+' ').repeat(18),rootIds:['world/view']}))});
  const bounded=await createGuardedWorkspaceMemoryTaskBrief(bundle,modules,long,{...opts,maxBytes:3500,maxTokens:2048});
  const projected=JSON.parse(bounded.text).memory;
  assert.equal(projected.fresh,8);assert.equal(projected.truncated,true);assert.ok(projected.returned>0&&projected.returned<8);
  assert.deepEqual(projected.rows.map(n=>n.id),long.notes.slice(0,projected.returned).map(n=>n.id));
  assert.ok(!bounded.text.includes('<tag>')&&!bounded.text.includes('`'));
  assert.ok(bounded.bytes<=3500&&bounded.tokens<=2048);
  const file=join(dir,'memory.json'),out=join(dir,'task.json');writeFileSync(file,encode(handoff));
  const flags=['--export-workspace-task-brief',bundleFile,out,'world/view','--memory',file,'--max-bytes','8192','--max-tokens','2048'];
  const run=(...rest)=>spawnSync(process.execPath,[cli,...rest],{cwd:dir,encoding:'utf8',timeout:15000});
  assert.equal(run(...flags).status,1);assert.equal(existsSync(out),false);
  const r=run(...flags,'--guarded-modules',...args);assert.equal(r.status,0,r.stderr);assert.equal(readFileSync(out,'utf8'),brief.text);
  const unchanged=readFileSync(out);assert.equal(run(...flags,'--guarded-modules',...args).status,1);assert.deepEqual(readFileSync(out),unchanged);
  appendFileSync(join(modules[0].root,'shared.txt'),'drift');
  await assert.rejects(()=>createGuardedWorkspaceMemoryTaskBrief(bundle,modules,handoff,opts),WorkspaceFreshnessError);
  const revised=[{...modules[0],inventory:await captureSourceInventory(stages[0].snapshot,modules[0].root,selectionFor(stages[0].snapshot))},modules[1]];
  const next=await createGuardedWorkspaceMemoryTaskBrief(bundle,revised,handoff,opts);
  const nextValue=JSON.parse(next.text);assert.equal(nextValue.memory.relevant,2);assert.equal(nextValue.memory.withheldStaleOrMissing,2);assert.deepEqual(nextValue.memory.rows,[]);
  assert.ok(!next.text.includes('Reviewed world view')&&!next.text.includes('Independent logic decision'));
  const decoy=await createGuardedWorkspaceMemoryTaskBrief(bundle,revised,handoff,{...opts,rootIds:['world/decoy']});
  assert.deepEqual(JSON.parse(decoy.text).memory.rows.map(n=>n.id),['decoy-note']);
}));

test('guarded MCP memory is opt-in, task-qualified, bounded and frozen until an explicit restart',{timeout:30000},()=>stage(async({dir,modules,bundle,bundleFile,args})=>{
  const saved=await captureWorkspaceHandoff(bundle,modules,memoryNotes);
  const file=join(dir,'memory.json');writeFileSync(file,encode(saved));
  const query={rootIds:['world/view'],maxRows:16,maxBytes:8192,maxTokens:2048};
  const context=await createGuardedWorkspaceMemoryContext(bundle,modules,saved);
  const expected=context.memory(query);
  assert.deepEqual(expected.rows.map(n=>n.id),['world-note','logic-note']);
  assert.equal(expected.evidence,'reviewed-memory-selected-byte-check-at-startup');assert.equal(expected.verifiedLive,false);
  assert.equal(expected.checkedFiles,7);assert.equal(expected.relevantNotes,2);assert.equal(expected.withheldStaleOrMissing,0);
  assert.equal(expected.projectedBytes,Buffer.byteLength(JSON.stringify(expected.rows)));assert.equal(expected.exactTokens,countTokens(JSON.stringify(expected.rows)));
  assert.throws(()=>context.memory({...query,rootIds:['world/missing']}));
  assert.equal(context.memory({...query,maxRows:1}).returnedRows,1);
  const tiny=context.memory({...query,maxTokens:32});assert.ok(tiny.exactTokens<=32);assert.equal(tiny.truncated,true);
  assert.ok(tiny.returnedRows<expected.returnedRows);
  const changedResult=context.memory(query);changedResult.rows[0].summary='unsaved mutation';assert.deepEqual(context.memory(query),expected);
  const run=(...a)=>spawnSync(process.execPath,[cli,...a],{cwd:dir,encoding:'utf8',timeout:15000});
  assert.equal(run('--workspace-bundle-host-config',bundleFile,'--memory',file).status,1);
  assert.equal(run('--guarded-workspace-bundle-host-config',bundleFile,'--allow-partial-coverage','--memory',file,...args).status,1);
  const preview=run('--guarded-workspace-bundle-host-config',bundleFile,'--memory',file,'--task-scope',...args);
  assert.equal(preview.status,0,preview.stderr);
  const entry=JSON.parse(preview.stdout).mcpServers['simcontext-workspace-guarded'];
  assert.deepEqual(entry.args,[cli,'--guarded-workspace-bundle',bundleFile,'--task-scope','--memory',file,...args]);
  const tool='get_workspace_task_memory';const client=new Client({name:'reviewed-memory-test',version:'1.0.0'});
  try{
    await client.connect(new StdioClientTransport({command:entry.command,args:entry.args,cwd:dir}));
    const listing=(await client.listTools()).tools;
    assert.equal(listing.find(t=>t.name===tool).annotations.readOnlyHint,true);
    async function call(q){
      const r=await client.callTool({name:tool,arguments:q});
      assert.equal(r.isError??false,false,r.content[0]?.text);
      const parsed=WorkspaceOutputs.get_workspace_task_memory.parse(r.structuredContent);
      assert.deepEqual(JSON.parse(r.content[0].text),parsed);
      assert.ok(!r.content[0].text.includes(dir));return parsed;
    }
    assert.deepEqual(await call(query),expected);
    assert.deepEqual((await call({...query,rootIds:['world/decoy']})).rows.map(n=>n.id),['decoy-note']);
    appendFileSync(join(modules[0].root,'shared.txt'),'drift');
    assert.deepEqual(await call(query),expected); // static startup evidence, not a live check
    const refused=run('--guarded-workspace-bundle-host-config',bundleFile,'--memory',file,...args);
    assert.equal(refused.status,1);assert.equal(refused.stdout,'');
  }finally{await client.close();}
  const newInventory=await captureSourceInventory(stages[0].snapshot,modules[0].root,selectionFor(stages[0].snapshot));
  const newModules=[{...modules[0],inventory:newInventory},modules[1]];
  const next=await createGuardedWorkspaceMemoryContext(bundle,newModules,saved);
  assert.equal(next.memory(query).withheldStaleOrMissing,2);assert.deepEqual(next.memory(query).rows,[]);
  assert.deepEqual(next.memory({...query,rootIds:['world/decoy']}).rows.map(n=>n.id),['decoy-note']);
}));

test('memory regression suite pins all inputs and measures the same fresh-row serialization without prose',()=>stage(async({dir,modules,bundle,bundleFile,args})=>{
  const handoff=await captureWorkspaceHandoff(bundle,modules,memoryNotes);
  const suite={evaluationVersion:1,suiteId:'review-memory',bundleId:handoff.basedOn.bundleId,handoffId:handoff.handoffId,
    inventories:modules.map(m=>({moduleId:m.moduleId,inventoryId:m.inventory.inventoryId})),
    cases:[
      {id:'view',query:{rootIds:['world/view'],maxRows:8,maxBytes:4096,maxTokens:1200},
        expected:{relevant:2,fresh:2,returnedIds:['world-note','logic-note']}},
      {id:'one-row',query:{rootIds:['world/view'],maxRows:1,maxBytes:4096,maxTokens:1200},
        expected:{relevant:2,fresh:2,returnedIds:['world-note']}},
      {id:'decoy',query:{rootIds:['world/decoy'],maxRows:8,maxBytes:4096,maxTokens:1200},
        expected:{relevant:1,fresh:1,returnedIds:['decoy-note']}},
      {id:'no-memory',query:{rootIds:['logic/decoy']},expected:{relevant:0,fresh:0,returnedIds:[]}},
    ]};
  const evaluate=(s=suite,selected=modules)=>evaluateWorkspaceTaskMemory(bundle,selected,handoff,s);
  const report=await evaluate();
  assert.equal(report.allPassed,true);assert.equal(report.passedCases,4);assert.equal(report.checkedFiles,7);
  assert.equal(report.baseline.rows,3);assert.equal(report.verifiedLive,false);
  for(const c of report.cases){assert.ok(c.projection.tokens<report.baseline.tokens);assert.ok(!JSON.stringify(c).includes('World integration'));}
  const view=report.cases.find(c=>c.id==='view');
  const context=await createGuardedWorkspaceMemoryContext(bundle,modules,handoff),projection=context.memory(suite.cases[0].query);
  assert.equal(view.projection.bytes,projection.projectedBytes);assert.equal(view.projection.tokens,projection.exactTokens);
  assert.deepEqual(report,await evaluate({...suite,inventories:[...suite.inventories].reverse()},[...modules].reverse()));
  const handoffFile=join(dir,'memory.json'),suiteFile=join(dir,'cases.json');writeFileSync(handoffFile,encode(handoff));writeFileSync(suiteFile,encode(suite));
  const run=(a=args)=>spawnSync(process.execPath,[cli,'--evaluate-workspace-task-memory',bundleFile,handoffFile,suiteFile,...a],{cwd:dir,encoding:'utf8',timeout:15000});
  const pass=run();assert.equal(pass.status,0,pass.stderr);assert.deepEqual(JSON.parse(pass.stdout),report);
  const bad=structuredClone(suite);bad.cases[0].expected.returnedIds.reverse();writeFileSync(suiteFile,encode(bad));
  const fail=run();assert.equal(fail.status,2);assert.deepEqual(JSON.parse(fail.stdout).cases.find(c=>c.id==='view').issues,['ordered-note-recall']);
  const invalid=structuredClone(suite);invalid.inventories[0].inventoryId='sha256:'+'0'.repeat(64);writeFileSync(suiteFile,encode(invalid));
  const refuse=run();assert.equal(refuse.status,1);assert.equal(refuse.stdout,'');
  for(const alter of [s=>s.cases.push(s.cases[0]),s=>s.cases[0].expected.returnedIds.push('world-note'),s=>s.cases[0].expected.relevant=1]){
    const invalid=structuredClone(suite);alter(invalid);await assert.rejects(()=>evaluate(invalid),/Duplicate|Impossible/);
  }
  appendFileSync(join(modules[0].root,'shared.txt'),'changed');
  writeFileSync(suiteFile,encode(suite));
  assert.equal(run().status,1);await assert.rejects(()=>evaluate(),WorkspaceFreshnessError);
  const inventory=await captureSourceInventory(stages[0].snapshot,modules[0].root,selectionFor(stages[0].snapshot));
  const refreshed=[{...modules[0],inventory},modules[1]];
  await assert.rejects(()=>evaluate(suite,refreshed),/exact reviewed/);
  const revised=structuredClone(suite);revised.inventories[0].inventoryId=inventory.inventoryId;
  for(const c of revised.cases.filter(c=>['view','one-row'].includes(c.id)))c.expected={relevant:2,fresh:0,returnedIds:[]};
  const check=await evaluate(revised,refreshed);assert.equal(check.allPassed,true);assert.equal(check.baseline.rows,1);
  assert.equal(check.cases.find(c=>c.id==='view').withheldStaleOrMissing,2);
  assert.ok(!JSON.stringify(check).includes('Reviewed world view'));
}));

// Exercise filter and graph-navigation callbacks without claiming a browser run.
function runMemoryPanel(html){
  const model=JSON.parse(html.match(/<script type="application\/json" id="workspace-data">([\s\S]*?)<\/script>/)[1]);
  const script=html.match(/<script>([\s\S]*?)<\/script>/)[1],start=script.indexOf('const memory=model.memory;');
  const el=(tag,text,cls)=>({tag,textContent:text??'',className:cls??'',children:[],events:{},
    append(...rows){this.children.push(...rows)},addEventListener(event,fn){this.events[event]=fn;},classList:{add(value){assert.ok(value);}}});
  const nodes=new Map(),selected=[],byId=new Map(model.nodes.map(n=>[n.id,n]));
  const $=id=>{if(!nodes.has(id))nodes.set(id,el('div'));return nodes.get(id);};
  $('memory-status').value='all';$('memory-resource').value='';
  const relationButton=id=>{const button=el('button',id);button.addEventListener('click',()=>selected.push(id));return button;};
  new Script(script.slice(start)).runInNewContext({model,el,$,set:(id,text)=>{$(id).textContent=String(text)},
    replace:(node,...rows)=>{node.children=rows;},byId,relationButton,uniqueSorted:v=>[...new Set(v)].sort()});
  const cards=()=>$('memory-list').children.filter(n=>n.tag==='article');
  return {$,selected,cards,filter(id,value){$(id).value=value;$(id).events.change();}};
}

test('offline memory inspector is metadata-only by default, exposes only opted-in fresh text, and navigates reviewed resources',()=>stage(async({dir,modules,bundle,bundleFile,args,workspace})=>{
  const notes=structuredClone(memoryNotes);
  notes.notes[0].summary='Reviewed world text </script><script>literal only</script>';
  const handoff=await captureWorkspaceHandoff(bundle,modules,notes),handoffFile=join(dir,'memory.json');writeFileSync(handoffFile,encode(handoff));
  const unpack=html=>JSON.parse(html.match(/<script type="application\/json" id="workspace-data">([\s\S]*?)<\/script>/)[1]);
  const verify=html=>{
    const script=html.match(/<script>([\s\S]*?)<\/script>/)[1],styles=html.match(/<style>([\s\S]*?)<\/style>/)[1];
    new Script(script);
    for(const content of [script,styles])assert.ok(html.includes('sha256-'+createHash('sha256').update(content).digest('base64')));
    assert.ok(html.includes("connect-src 'none'"));assert.ok(!html.includes(dir));
    assert.ok(!html.includes('</script><script>literal only</script>'));
  };
  const safe=await generateWorkspaceMemoryInspectorHtml(bundle,modules,handoff);
  assert.deepEqual(safe.report,{handoffId:handoff.handoffId,checkedFiles:7,allFresh:true,noteCount:3,fresh:3,stale:0,missing:0,includesFreshProse:false,verifiedLive:false});
  verify(safe.html);assert.deepEqual(unpack(safe.html).memory.freshNotes,[]);
  assert.ok(!safe.html.includes('World integration')&&!safe.html.includes('Independent logic decision.'));
  assert.deepEqual(await generateWorkspaceMemoryInspectorHtml(bundle,[...modules].reverse(),handoff),safe);
  const panel=runMemoryPanel(safe.html);
  assert.equal(panel.cards().length,3);panel.filter('memory-resource','logic/shared');assert.equal(panel.cards().length,2);
  panel.filter('memory-status','stale');assert.equal(panel.cards().length,0);
  panel.filter('memory-status','fresh');assert.equal(panel.cards().length,2);
  const card=panel.cards().find(c=>c.children[0].children[0].textContent==='world-note');
  const button=card.children.flatMap(c=>c.children).find(c=>c.tag==='button'&&c.textContent==='world/view');
  assert.ok(button);button.events.click();assert.deepEqual(panel.selected,['world/view']);
  const withText=await generateWorkspaceMemoryInspectorHtml(bundle,modules,handoff,{includeFreshProse:true});
  verify(withText.html);assert.equal(unpack(withText.html).memory.freshNotes.length,3);
  assert.equal(unpack(withText.html).memory.freshNotes.find(n=>n.id==='world-note').summary,notes.notes[0].summary);
  const standard=generateWorkspaceInspectorHtml(workspace,stages);assert.ok(!standard.includes('id="memory-panel"'));
  const run=(out,...flags)=>spawnSync(process.execPath,[cli,'--inspect-workspace-memory',bundleFile,handoffFile,out,...flags],{cwd:dir,encoding:'utf8',timeout:15000});
  const output=join(dir,'memory.html'),full=join(dir,'full.html'),refused=join(dir,'refused.html');
  assert.equal(run(output,...args).status,0);assert.equal(readFileSync(output,'utf8'),safe.html);
  assert.equal(run(full,'--include-fresh-prose',...args).status,0);assert.equal(readFileSync(full,'utf8'),withText.html);
  assert.equal(run(output,'--include-fresh-prose',...args).status,1);assert.equal(readFileSync(output,'utf8'),safe.html);
  appendFileSync(join(modules[0].root,'shared.txt'),'changed');
  assert.equal(run(refused,...args).status,1);assert.equal(existsSync(refused),false);
  await assert.rejects(()=>generateWorkspaceMemoryInspectorHtml(bundle,modules,handoff),WorkspaceFreshnessError);
  const inventory=await captureSourceInventory(stages[0].snapshot,modules[0].root,selectionFor(stages[0].snapshot));
  const revised=[{...modules[0],inventory},modules[1]];
  const stale=await generateWorkspaceMemoryInspectorHtml(bundle,revised,handoff,{includeFreshProse:true});
  verify(stale.html);assert.equal(stale.report.stale,2);assert.equal(stale.report.fresh,1);
  assert.deepEqual(unpack(stale.html).memory.freshNotes.map(n=>n.id),['decoy-note']);
  assert.ok(!stale.html.includes('World integration')&&!stale.html.includes('literal only')&&!stale.html.includes('Independent logic decision.'));
  const stalePanel=runMemoryPanel(stale.html);stalePanel.filter('memory-status','stale');assert.equal(stalePanel.cards().length,2);
  assert.equal(stalePanel.$('memory-state').textContent,'Review required');
  const inventoryFile=join(dir,'now.json'),staleFile=join(dir,'stale.html');writeFileSync(inventoryFile,encode(inventory));
  assert.equal(run(staleFile,'--include-fresh-prose',args[0],args[1],inventoryFile,...args.slice(3)).status,2);
  assert.equal(readFileSync(staleFile,'utf8'),stale.html);
  const changed=structuredClone(stages[1].snapshot.manifest);
  changed.resources=changed.resources.filter(r=>r.id!=='decoy');changed.config.resources=changed.config.resources.filter(id=>id!=='decoy');
  const next={moduleId:'world',snapshot:parseManifest(encode(changed))},chosen=[stages[0],next];
  const after=Buffer.from(serializeWorkspaceBundle(plan(chosen,[cross]),chosen));
  const afterModules=[revised[0],{...modules[1],inventory:await captureSourceInventory(next.snapshot,modules[1].root,selectionFor(next.snapshot))}];
  const missing=await generateWorkspaceMemoryInspectorHtml(after,afterModules,handoff,{includeFreshProse:true});
  assert.equal(missing.report.missing,1);assert.ok(!missing.html.includes('Keep the independent world decoy.'));
  const missingPanel=runMemoryPanel(missing.html);missingPanel.filter('memory-status','missing');assert.equal(missingPanel.cards().length,1);
  assert.ok(unpack(missing.html).memory.notes[0].missingResources.includes('world/decoy'));
}));

test('one-step workspace preparation captures complete explicit file coverage, optional index subset and guarded bundle',()=>stage(async({dir,modules,workspace})=>{
  const selected=stages.map((s,i)=>({...s,root:modules[i].root,sourceFiles:selectionFor(s.snapshot)}));
  // One reviewed TypeScript file among non-code resources; no automatic search.
  selected[0].sourceFiles.files.find(f=>f.id==='api').path='api.ts';
  writeFileSync(join(selected[0].root,'api.ts'),'export function chooseRule() { return 4; }\n');
  writeFileSync(join(selected[0].root,'unselected.ts'),'export const shouldNotAppear = 10;\n');
  // The core package check also tests this function without optional parsers.
  // A no-index preparation works unconditionally; explicitly indexed case is
  // exercised in the source/peer-installed test alongside existing navigation.
  const out=join(dir,'prepared'),result=await prepareWorkspaceContext(workspace,selected,out);
  assert.equal(result.checkedFiles,7);assert.equal(result.coveredResources,7);assert.equal(result.verifiedLive,false);
  const bundle=readFileSync(join(out,result.bundleFile)),parsed=JSON.parse(bundle);
  assert.equal(parsed.bundleId,result.bundleId);assert.deepEqual(parsed.navigation,[]);
  assert.ok(!JSON.stringify(result).includes(dir));assert.ok(!bundle.includes(Buffer.from('shouldNotAppear')));
  const guarded=selected.map(s=>({moduleId:s.moduleId,root:s.root,inventory:JSON.parse(readFileSync(join(out,'module-'+s.moduleId+'.inventory.json')))}));
  assert.equal((await createGuardedWorkspaceContext(bundle,guarded)).report.ready,true);
  assert.deepEqual(JSON.parse(readFileSync(join(out,'preparation.json'))),result);
  assert.ok(!JSON.stringify(JSON.parse(readFileSync(join(out,'freshness.json')))).includes(dir));
  const planFile=join(dir,'plan.json');writeFileSync(planFile,encode(workspace));
  const args=selected.flatMap(m=>{const mf=join(dir,m.moduleId+'-manifest.json'),sf=join(dir,m.moduleId+'-files.json');
    writeFileSync(mf,encode(m.snapshot.manifest));writeFileSync(sf,encode(m.sourceFiles));return [m.moduleId,m.root,mf,sf];});
  const run=(dest,...tail)=>spawnSync(process.execPath,[cli,'--prepare-workspace-context',planFile,dest,...tail],{cwd:dir,encoding:'utf8',timeout:20000});
  const cliOut=join(dir,'cli-prepared'),pass=run(cliOut,...args);
  assert.equal(pass.status,0,pass.stderr);assert.deepEqual(JSON.parse(pass.stdout),result);
  assert.deepEqual(readFileSync(join(cliOut,result.bundleFile)),bundle);
  const repeat=run(cliOut,...args);assert.equal(repeat.status,1);assert.deepEqual(readFileSync(join(cliOut,result.bundleFile)),bundle);
  const partial=structuredClone(selected[1].sourceFiles);partial.files=partial.files.slice(0,2);
  const absent=join(dir,'partial-refused');
  await assert.rejects(()=>prepareWorkspaceContext(workspace,[selected[0],{...selected[1],sourceFiles:partial}],absent),/Complete reviewed/);
  assert.equal(existsSync(absent),false);
  await assert.rejects(()=>prepareWorkspaceContext(workspace,selected,join(selected[0].root,'forbidden')),/outside every/);
  assert.equal(existsSync(join(selected[0].root,'forbidden')),false);
  const invalidGraph={...workspace,links:[...workspace.links,workspace.links[0]]};
  await assert.rejects(()=>prepareWorkspaceContext(invalidGraph,selected,absent),/reviewed workspace graph/);
  const unopened=join(dir,'bad-index');
  assert.equal(run(unopened,...args,'--index-module','logic','not-selected').status,1);assert.equal(existsSync(unopened),false);
  assert.equal(run(unopened,...args,'--index-module','logic','api','--index-module','logic','api').status,1);assert.equal(existsSync(unopened),false);
  // Existing installed package checks may deliberately omit TypeScript;
  // don't silently skip here. The explicit indexing API must either produce
  // its genuine index or report missing optional peer and leave no output.
  const indexed=join(dir,'with-index'),indexedRun=run(indexed,...args,'--index-module','logic','api');
  const parserAvailable=await import('typescript').then(m=>m.default.version==='5.9.3',()=>false);
  if(parserAvailable){
    assert.equal(indexedRun.status,0,indexedRun.stderr);
    const indexedReport=JSON.parse(indexedRun.stdout);assert.equal(indexedReport.modules[0].indexedFiles,1);
    assert.equal(indexedReport.modules[0].indexedDeclarations,1);
    const indexedBundle=readFileSync(join(indexed,indexedReport.bundleFile));
    const checked=await createGuardedWorkspaceContext(indexedBundle,guarded);
    const search=checked.bundle.view.taskDeclarations({rootIds:['world/view'],query:'chooseRule',category:'prerequisites'});
    assert.equal(search.search.rows[0].name,'chooseRule');
    assert.ok(!indexedBundle.includes(Buffer.from('shouldNotAppear')));
  }else{
    assert.equal(indexedRun.status,1);assert.match(indexedRun.stderr,/optional TypeScript/);assert.equal(existsSync(indexed),false);
  }
  appendFileSync(join(selected[0].root,'api.ts'),'// changed\n');
  await assert.rejects(()=>createGuardedWorkspaceContext(bundle,guarded),WorkspaceFreshnessError);
}));

test('one-step refresh reuses only byte-matched prior declaration rows and matches a complete recapture',()=>stage(async({dir,modules,workspace})=>{
  const selected=stages.map((s,i)=>({...s,root:modules[i].root,sourceFiles:selectionFor(s.snapshot)}));
  for(const id of ['shared','api']){
    selected[0].sourceFiles.files.find(f=>f.id===id).path=id+'.ts';
    writeFileSync(join(selected[0].root,id+'.ts'),'export function '+id+'Rule() { return 4; }\n');
  }
  selected[0].navigationFileIds=['shared','api'];
  const baseline=join(dir,'baseline'),fresh=join(dir,'refreshed'),recaptured=join(dir,'recaptured');
  const parser=await import('typescript').then(m=>m.default.version==='5.9.3',()=>false);
  if(!parser){
    await assert.rejects(()=>prepareWorkspaceContext(workspace,selected,baseline),/optional TypeScript/);
    assert.equal(existsSync(baseline),false);
    // The parser-free path still supports explicit refresh with no indexes.
    delete selected[0].navigationFileIds;
  }
  const prior=await prepareWorkspaceContext(workspace,selected,baseline);
  const previousBundleBytes=readFileSync(join(baseline,prior.bundleFile));
  const planFile=join(dir,'refresh-plan.json');writeFileSync(planFile,encode(workspace));
  const args=selected.flatMap(m=>{const mf=join(dir,m.moduleId+'-refresh-manifest.json'),sf=join(dir,m.moduleId+'-refresh-files.json');
    writeFileSync(mf,encode(m.snapshot.manifest));writeFileSync(sf,encode(m.sourceFiles));return [m.moduleId,m.root,mf,sf];});
  const run=(dest,old=join(baseline,prior.bundleFile))=>spawnSync(process.execPath,[cli,'--prepare-workspace-context',planFile,dest,'--previous-bundle',old,...args,...(parser?['--index-module','logic','shared','api']:[])],{cwd:dir,encoding:'utf8',timeout:20000});
  const unchanged=await prepareWorkspaceContext(workspace,selected,join(dir,'unchanged'),{previousBundleBytes});
  assert.equal(unchanged.bundleId,prior.bundleId);
  assert.equal(unchanged.navigationRefresh.reusedFiles,parser?2:0);
  assert.equal(unchanged.navigationRefresh.parsedFiles,0);
  writeFileSync(join(selected[0].root,'api.ts'),'export function apiRuleUpdated() { return 8; }\n');
  const result=await prepareWorkspaceContext(workspace,selected,fresh,{previousBundleBytes});
  const full=await prepareWorkspaceContext(workspace,selected,recaptured);
  assert.equal(result.bundleId,full.bundleId);
  assert.deepEqual(readFileSync(join(fresh,result.bundleFile)),readFileSync(join(recaptured,full.bundleFile)));
  assert.deepEqual(result.navigationRefresh,{previousBundleId:prior.bundleId,reusedFiles:parser?1:0,parsedFiles:parser?1:0,
    modules:parser?[{moduleId:'logic',reusedFileIds:['shared'],parsedFileIds:['api'],removedFileIds:[]}]:[]});
  assert.deepEqual(readFileSync(join(baseline,prior.bundleFile)),previousBundleBytes);
  assert.ok(!JSON.stringify(result).includes(dir));
  if(parser){
    assert.notEqual(result.bundleId,prior.bundleId);
    const guarded=selected.map(m=>({moduleId:m.moduleId,root:m.root,inventory:JSON.parse(readFileSync(join(fresh,'module-'+m.moduleId+'.inventory.json')))}));
    const {bundle}=await createGuardedWorkspaceContext(readFileSync(join(fresh,result.bundleFile)),guarded);
    const search=bundle.view.taskDeclarations({rootIds:['world/view'],query:'apiRuleUpdated',category:'prerequisites'});
    assert.equal(search.search.rows[0].name,'apiRuleUpdated');
    const reduced=[{...selected[0],navigationFileIds:['shared']},selected[1]];
    const narrow=await prepareWorkspaceContext(workspace,reduced,join(dir,'narrow'),{previousBundleBytes});
    assert.deepEqual(narrow.navigationRefresh.modules[0].removedFileIds,['api']);
    assert.deepEqual(narrow.navigationRefresh.modules[0].parsedFileIds,[]);
  }
  const cliOut=join(dir,'refreshed-cli'),cliRun=run(cliOut);assert.equal(cliRun.status,0,cliRun.stderr);
  assert.deepEqual(JSON.parse(cliRun.stdout),result);
  assert.deepEqual(readFileSync(join(cliOut,result.bundleFile)),readFileSync(join(fresh,result.bundleFile)));
  const different={...workspace,workspace:{...workspace.workspace,id:'other-workspace'}};
  const forbidden=join(dir,'wrong-workspace');
  await assert.rejects(()=>prepareWorkspaceContext(different,selected,forbidden,{previousBundleBytes}),/same workspace/);
  assert.equal(existsSync(forbidden),false);
  const invalid=join(dir,'invalid-baseline.json');writeFileSync(invalid,'{}');
  assert.equal(run(forbidden,invalid).status,1);assert.equal(existsSync(forbidden),false);
}));

test('portable revision comparison includes complete reviewed inventories beyond declaration subsets',()=>stage(async({dir,modules,bundle,bundleFile})=>{
  const before=modules.map(({moduleId,inventory})=>({moduleId,inventory}));
  appendFileSync(join(modules[0].root,'shared.txt'),'new selected bytes\n');
  const after=[{moduleId:'logic',inventory:await captureSourceInventory(stages[0].snapshot,modules[0].root,selectionFor(stages[0].snapshot))},before[1]];
  const old=compareWorkspaceBundles(bundle,bundle);
  assert.equal(old.source.knownChangedResources,0);assert.equal(old.impact.roots.count,0);
  const opts={beforeInventories:before,afterInventories:after};
  const diff=compareWorkspaceBundles(bundle,bundle,opts);
  assert.equal(diff.beforeBundleId,diff.afterBundleId);
  assert.equal(diff.source.knownChangedResources,1);assert.equal(diff.source.contentChangedFiles,1);
  assert.equal(diff.source.groups.find(g=>g.status==='matching-selected').count,6);
  assert.deepEqual(diff.source.groups.find(g=>g.status==='changed').rows.map(r=>r.id),['logic/shared']);
  assert.deepEqual(diff.impact.roots.rows,['logic/shared']);
  assert.deepEqual(diff.impact.after.direct.rows,['logic/api']);
  assert.deepEqual(diff.impact.after.transitiveOnly.rows,['world/bridge','world/view']);
  assert.deepEqual(diff.impact.before,diff.impact.after);
  assert.equal(diff.inventoryEvidence.scope,'complete-reviewed-resource-coverage');
  assert.equal(diff.inventoryEvidence.selectionReviewRoots.count,0);
  assert.equal(diff.inventoryEvidence.before.length,2);assert.equal(diff.inventoryEvidence.verifiedLive,false);
  assert.ok(!JSON.stringify(diff).includes(dir)&&!JSON.stringify(diff).includes('shared.txt')&&!JSON.stringify(diff).includes('new selected bytes'));
  assert.deepEqual(diff,compareWorkspaceBundles(bundle,bundle,{beforeInventories:[...before].reverse(),afterInventories:[...after].reverse()}));
  const cliArgs=['--diff-workspace-bundles',bundleFile,bundleFile];
  for(const [flag,list] of [['--before-inventory',before],['--after-inventory',after]])for(const row of list){
    const path=join(dir,flag.slice(2)+'-'+row.moduleId+'.json');writeFileSync(path,encode(row.inventory));cliArgs.push(flag,row.moduleId,path);
  }
  const run=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:10000});
  const out=run(cliArgs);assert.equal(out.status,0,out.stderr);assert.deepEqual(JSON.parse(out.stdout),diff);
  assert.equal(run(cliArgs.slice(0,-3)).status,1);
  assert.equal(run([...cliArgs,...cliArgs.slice(-3)]).status,1);
  assert.throws(()=>compareWorkspaceBundles(bundle,bundle,{beforeInventories:before.slice(0,1),afterInventories:after}),/one complete/);
  const tampered=structuredClone(after);tampered[0].inventory.files[0].bytes++;
  assert.throws(()=>compareWorkspaceBundles(bundle,bundle,{beforeInventories:before,afterInventories:tampered}),/invalid baseline/);
  const partial=selectionFor(stages[0].snapshot);partial.files=partial.files.slice(0,2);
  const partialInventory=await captureSourceInventory(stages[0].snapshot,modules[0].root,partial);
  assert.throws(()=>compareWorkspaceBundles(bundle,bundle,{beforeInventories:before,afterInventories:[{moduleId:'logic',inventory:partialInventory},after[1]]}),/Full reviewed resource coverage/);
  // A new reviewed file ID is a selection change, not claimed as a byte change.
  const replacement=selectionFor(stages[0].snapshot);replacement.files.find(f=>f.id==='shared').id='shared-v2';
  const replaced=await captureSourceInventory(stages[0].snapshot,modules[0].root,replacement);
  const remapped=compareWorkspaceBundles(bundle,bundle,{beforeInventories:after,afterInventories:[{moduleId:'logic',inventory:replaced},after[1]]});
  assert.equal(remapped.source.knownChangedResources,0);
  assert.deepEqual(remapped.inventoryEvidence.selectionReviewRoots.rows,['logic/shared']);
  assert.deepEqual(remapped.impact.roots.rows,['logic/shared']);
  assert.equal(remapped.inventoryEvidence.selectionChangesAreNotSourceEdits,true);
  // Prior inventories are portable evidence; no old root access is needed.
  rmSync(join(modules[0].root,'shared.txt'));
  assert.deepEqual(compareWorkspaceBundles(bundle,bundle,opts),diff);
}));

test('full revision inventories cannot contradict reviewed declaration bytes',()=>stage(async({dir,modules,workspace})=>{
  const parser=await import('typescript').then(m=>m.default.version==='5.9.3',()=>false);
  const selected=stages.map((s,i)=>({...s,root:modules[i].root,sourceFiles:selectionFor(s.snapshot)}));
  selected[0].sourceFiles.files.find(f=>f.id==='api').path='api.ts';
  selected[0].navigationFileIds=['api'];
  writeFileSync(join(selected[0].root,'api.ts'),'export function apiRule() { return 4; }\n');
  const prepared=join(dir,'revision-indexed');
  if(!parser){
    await assert.rejects(()=>prepareWorkspaceContext(workspace,selected,prepared),/optional TypeScript/);
    assert.equal(existsSync(prepared),false);
    return;
  }
  const result=await prepareWorkspaceContext(workspace,selected,prepared),bytes=readFileSync(join(prepared,result.bundleFile));
  const before=selected.map(s=>({moduleId:s.moduleId,inventory:JSON.parse(readFileSync(join(prepared,'module-'+s.moduleId+'.inventory.json')))}));
  assert.equal(compareWorkspaceBundles(bytes,bytes,{beforeInventories:before,afterInventories:before}).source.knownChangedResources,0);
  appendFileSync(join(selected[0].root,'api.ts'),'// changed\n');
  const contradictory=await captureSourceInventory(selected[0].snapshot,selected[0].root,selected[0].sourceFiles);
  assert.throws(()=>compareWorkspaceBundles(bytes,bytes,{beforeInventories:before,afterInventories:[{moduleId:'logic',inventory:contradictory},before[1]]}),/conflicts with its reviewed declaration subset/);
}));

test('guarded MCP complete revision reports non-indexed file changes and stays frozen',()=>stage(async({dir,modules,bundle,bundleFile,args})=>{
  const before=modules.map(({moduleId,inventory})=>({moduleId,inventory}));
  appendFileSync(join(modules[0].root,'shared.txt'),'new selected bytes\n');
  const current=await captureSourceInventory(stages[0].snapshot,modules[0].root,selectionFor(stages[0].snapshot));
  const after=[{moduleId:'logic',inventory:current},before[1]],currentFile=join(dir,'logic-current.json');
  writeFileSync(currentFile,encode(current));
  const currentArgs=[args[0],args[1],currentFile,...args.slice(3)];
  const baselineFlags=['--baseline',bundleFile,'--baseline-inventory','logic',args[2],'--baseline-inventory','world',args[5]];
  const run=(...flags)=>spawnSync(process.execPath,[cli,'--guarded-workspace-bundle-host-config',bundleFile,...flags],{encoding:'utf8',timeout:15000});
  const expected=createWorkspaceRevisionBrief(bundle,bundle,{beforeInventories:before,afterInventories:after});
  const legacy=createWorkspaceRevisionBrief(bundle,bundle)({category:'roots'});
  assert.equal(legacy.rootCount,0);assert.equal(legacy.inventoryEvidence,undefined);
  const full=expected({category:'roots'});
  assert.deepEqual(full.rows,[{kind:'root',qualifiedId:'logic/shared'}]);
  assert.equal(full.inventoryEvidence.scope,'complete-reviewed-resource-coverage');
  assert.equal(full.sourceCoverage.knownChangedResources,1);
  assert.equal(full.inventoryEvidence.selectionReviewRootCount,0);
  const ok=run(...baselineFlags,...currentArgs);assert.equal(ok.status,0,ok.stderr);
  const endpoint=JSON.parse(ok.stdout).mcpServers['simcontext-workspace-guarded'];
  assert.deepEqual(endpoint.args,[cli,'--guarded-workspace-bundle',bundleFile,...baselineFlags,...currentArgs]);
  assert.equal(run(...baselineFlags.slice(0,-3),...currentArgs).status,1);
  assert.equal(run(...baselineFlags.slice(2),...currentArgs).status,1);
  assert.equal(run(...baselineFlags,'--allow-partial-coverage',...currentArgs).status,1);
  assert.equal(run(...baselineFlags,...baselineFlags.slice(-3),...currentArgs).status,1);
  assert.equal(run(...baselineFlags,...args).status,1); // current inventory must pass the guard
  const altered=selectionFor(stages[0].snapshot);altered.files.find(f=>f.id==='shared').id='shared-v2';
  const replacement=await captureSourceInventory(stages[0].snapshot,modules[0].root,altered);
  const selectionOnly=createWorkspaceRevisionBrief(bundle,bundle,{beforeInventories:after,
    afterInventories:[{moduleId:'logic',inventory:replacement},after[1]]})({category:'roots'});
  assert.deepEqual(selectionOnly.rows,[{kind:'root',qualifiedId:'logic/shared',selectionChanged:true}]);
  assert.equal(selectionOnly.sourceCoverage.knownChangedResources,0);
  assert.equal(selectionOnly.inventoryEvidence.selectionReviewRootCount,1);
  const client=new Client({name:'full-revision-guard-test',version:'1.0.0'});
  try{
    await client.connect(new StdioClientTransport(endpoint));
    const list=await client.listTools();assert.ok(list.tools.some(t=>t.name==='get_workspace_revision_brief'));
    const call=async request=>WorkspaceOutputs.get_workspace_revision_brief.parse((await client.callTool({name:'get_workspace_revision_brief',arguments:request})).structuredContent);
    for(const category of ['roots','after-impact','before-impact','source','all']){
      const request={category,maxRows:3,maxBytes:1024,maxTokens:200};
      const actual=await call(request);assert.deepEqual(actual,expected(request));
      assert.ok(!JSON.stringify(actual).includes(dir)&&!JSON.stringify(actual).includes('shared.txt'));
      assert.ok(actual.projectedBytes<=1024&&actual.exactTokens<=200);
      assert.equal(actual.projectedBytes,Buffer.byteLength(JSON.stringify(actual.rows)));
      assert.equal(actual.exactTokens,countTokens(JSON.stringify(actual.rows)));
    }
    const staticResult=await call({category:'all'});
    rmSync(modules[0].root,{recursive:true});rmSync(bundleFile);rmSync(args[2]);rmSync(currentFile);
    assert.deepEqual(await call({category:'all'}),staticResult);
  }finally{await client.close();}
}));

test('selective reviewed memory update retains stale pins and refreshes only explicit reviewed notes',()=>stage(async({dir,modules,bundle,bundleFile,args})=>{
  const saved=await captureWorkspaceHandoff(bundle,modules,memoryNotes),original=encode(saved);
  appendFileSync(join(modules[0].root,'shared.txt'),'new behavior');
  const inventory=await captureSourceInventory(stages[0].snapshot,modules[0].root,selectionFor(stages[0].snapshot));
  const revised=[{...modules[0],inventory},modules[1]],currentFile=join(dir,'new-logic.json');writeFileSync(currentFile,encode(inventory));
  const currentArgs=[args[0],args[1],currentFile,...args.slice(3)];
  const previous=join(dir,'original-memory.json');writeFileSync(previous,original);
  const review={workspaceNotesUpdateVersion:1,workspace:memoryNotes.workspace,expectedHandoffId:saved.handoffId,
    replacements:[{...memoryNotes.notes[1],summary:'Explicitly reviewed the updated logic contract.'}],removeIds:[]};
  const result=await updateWorkspaceHandoff(bundle,revised,saved,review);
  assert.equal(result.report.allFresh,false);assert.equal(result.report.checkedFiles,7);
  assert.deepEqual(result.report.replacedIds,['logic-note']);assert.deepEqual(result.report.retainedFreshIds,['decoy-note']);
  assert.deepEqual(result.report.retainedStaleOrMissingIds,['world-note']);
  assert.deepEqual(result.artifact.notes.find(n=>n.id==='world-note'),saved.notes.find(n=>n.id==='world-note'));
  assert.deepEqual(result.artifact.notes.find(n=>n.id==='decoy-note'),saved.notes.find(n=>n.id==='decoy-note'));
  assert.notEqual(result.artifact.handoffId,saved.handoffId);assert.deepEqual(encode(saved),original);
  assert.ok(!JSON.stringify(result.report).includes('Explicitly reviewed')&&!JSON.stringify(result.report).includes(dir));
  const check=await checkWorkspaceHandoff(bundle,revised,result.artifact);
  assert.deepEqual(check.freshNotes.map(n=>n.id),['decoy-note','logic-note']);
  assert.ok(!JSON.stringify(check).includes('Reviewed world view'));
  const context=await createGuardedWorkspaceMemoryContext(bundle,revised,result.artifact);
  assert.deepEqual(context.memory({rootIds:['world/view']}).rows.map(n=>n.id),['logic-note']);
  assert.equal(context.memory({rootIds:['world/view']}).withheldStaleOrMissing,1);
  const updateFile=join(dir,'review.json'),dest=join(dir,'revised-memory.json');writeFileSync(updateFile,encode(review));
  const run=(out,prior=previous,input=updateFile,...tail)=>spawnSync(process.execPath,[cli,'--update-workspace-handoff',bundleFile,prior,input,out,...(tail.length?tail:currentArgs)],{encoding:'utf8',timeout:15000});
  const done=run(dest);assert.equal(done.status,2,done.stderr);assert.deepEqual(JSON.parse(done.stdout),result.report);
  assert.deepEqual(JSON.parse(readFileSync(dest)),result.artifact);
  assert.equal(run(dest).status,1);assert.deepEqual(readFileSync(previous),original);
  assert.equal(run(join(dir,'stale-refused.json'),previous,updateFile,...args).status,1);
  assert.equal(existsSync(join(dir,'stale-refused.json')),false);
  const second={...review,expectedHandoffId:result.artifact.handoffId,removeIds:['world-note'],
    replacements:[{id:'new-note',kind:'decision',title:'New approved view',summary:'Explicitly checked view behavior.',rootIds:['world/view']}]};
  const final=await updateWorkspaceHandoff(bundle,revised,result.artifact,second);
  assert.equal(final.report.allFresh,true);assert.deepEqual(final.report.addedIds,['new-note']);assert.deepEqual(final.report.removedIds,['world-note']);
  assert.deepEqual(final.report.retainedFreshIds,['decoy-note','logic-note']);assert.deepEqual(final.report.retainedStaleOrMissingIds,[]);
  assert.equal((await checkWorkspaceHandoff(bundle,revised,final.artifact)).notes.length,3);
  const secondFile=join(dir,'review2.json'),finalFile=join(dir,'final-memory.json');writeFileSync(secondFile,encode(second));
  assert.equal(run(finalFile,dest,secondFile).status,0);
  assert.deepEqual(JSON.parse(readFileSync(finalFile)),final.artifact);
  const bads=[{...review,expectedHandoffId:'sha256:'+'0'.repeat(64)},
    {...review,removeIds:['logic-note']},{...review,removeIds:['unknown']},{...review,removeIds:['decoy-note','decoy-note']},
    {...review,replacements:[],removeIds:[]},{...review,replacements:[review.replacements[0],review.replacements[0]]},
    {...review,replacements:[{...review.replacements[0],rootIds:['world/absent']}]},
    {...review,replacements:[],removeIds:saved.notes.map(n=>n.id)}];
  for(const bad of bads)await assert.rejects(()=>updateWorkspaceHandoff(bundle,revised,saved,bad));
  assert.deepEqual(encode(saved),original);
}));

test('guarded Obsidian memory graph exports note states and links, fresh prose opt-in, never stale prose',()=>stage(async({dir,modules,bundle,bundleFile,args})=>{
  const reviewed=structuredClone(memoryNotes);
  reviewed.notes[2].summary='Independent [[untrusted-link]] `fence` <tag> palette.';
  const saved=await captureWorkspaceHandoff(bundle,modules,reviewed);
  const handoff=join(dir,'memory-vault.json');writeFileSync(handoff,encode(saved));
  const metadataDir=join(dir,'meta-vault'),proseDir=join(dir,'prose-vault');
  const first=await exportWorkspaceMemoryObsidianVault(bundle,modules,saved,metadataDir);
  assert.deepEqual(first.memory,{handoffId:saved.handoffId,checkedFiles:7,fresh:3,stale:0,missing:0,includeFreshProse:false,noteLinks:3});
  assert.equal(first.files,first.resources+first.modules+2+4);
  const vaultFiles=path=>readdirSync(path,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)).sort();
  const all=path=>vaultFiles(path).map(f=>readFileSync(f,'utf8')).join('\n');
  const checkGraph=path=>{
    const canvas=JSON.parse(readFileSync(join(path,'Workspace.canvas'),'utf8'));
    const nodes=new Map(canvas.nodes.map(n=>[n.id,n]));
    assert.equal(nodes.size,canvas.nodes.length);
    for(const n of canvas.nodes)if(n.type==='file')assert.ok(existsSync(join(path,n.file)));
    for(const e of canvas.edges)assert.ok(nodes.has(e.fromNode)&&nodes.has(e.toNode));
    return {canvas,nodes};
  };
  const {canvas,nodes}=checkGraph(metadataDir);
  assert.equal(canvas.edges.filter(e=>e.label==='reviewed note root').length,3);
  assert.ok(canvas.edges.some(e=>nodes.get(e.fromNode).file==='memory/n-world-note.md'&&nodes.get(e.toNode).file==='modules/m-world/r-view.md'));
  assert.ok(readFileSync(join(metadataDir,'memory/n-world-note.md'),'utf8').includes('[[modules/m-logic/r-shared|logic/shared]]'));
  const meta=all(metadataDir);assert.ok(!meta.includes('Independent logic decision')&&!meta.includes('World integration')&&!meta.includes('untrusted-link'));
  const withProse=await exportWorkspaceMemoryObsidianVault(bundle,modules,saved,proseDir,{includeFreshProse:true});
  assert.equal(withProse.memory.includeFreshProse,true);
  const p=all(proseDir);assert.ok(p.includes('Independent logic decision')&&!p.includes('[[untrusted-link]]')&&!p.includes('<tag>'));
  assert.ok(p.includes('\\u005b\\u005b')&&p.includes('\\u0060'));
  const run=(dest,...flags)=>spawnSync(process.execPath,[cli,'--export-workspace-memory-obsidian',bundleFile,handoff,dest,...flags],{encoding:'utf8',timeout:15000});
  const cliOut=join(dir,'cli-vault'),valid=run(cliOut,'--include-fresh-prose',...args);
  assert.equal(valid.status,0,valid.stderr);assert.deepEqual(JSON.parse(valid.stdout),withProse);assert.equal(all(cliOut),p);
  assert.equal(run(cliOut,...args).status,1);assert.equal(all(cliOut),p);
  const nested=join(modules[0].root,'nested-vault');assert.equal(run(nested,...args).status,1);assert.equal(existsSync(nested),false);
  appendFileSync(join(modules[0].root,'shared.txt'),'changed');
  const refused=join(dir,'refused-vault');assert.equal(run(refused,...args).status,1);assert.equal(existsSync(refused),false);
  const inventory=await captureSourceInventory(stages[0].snapshot,modules[0].root,selectionFor(stages[0].snapshot));
  const current=join(dir,'updated-vault-inventory.json');writeFileSync(current,encode(inventory));
  const after=join(dir,'after-vault'),result=run(after,'--include-fresh-prose',args[0],args[1],current,...args.slice(3));
  assert.equal(result.status,2,result.stderr);
  assert.equal(JSON.parse(result.stdout).memory.stale,2);
  assert.equal(JSON.parse(result.stdout).memory.fresh,1);
  const stale=all(after);assert.ok(stale.includes('Status: **stale**')&&!stale.includes('Independent logic decision')&&!stale.includes('Reviewed world view')&&stale.includes('untrusted-link'));
  checkGraph(after);
  const modified=structuredClone(stages[1].snapshot.manifest);
  modified.resources=modified.resources.filter(r=>r.id!=='decoy');modified.config.resources=modified.config.resources.filter(id=>id!=='decoy');
  const next={moduleId:'world',snapshot:parseManifest(encode(modified))},selected=[stages[0],next];
  const missingBundle=Buffer.from(serializeWorkspaceBundle(plan(selected,[cross]),selected));
  const missingDir=join(dir,'missing-vault'),missingModules=[{...modules[0],inventory},{...modules[1],inventory:await captureSourceInventory(next.snapshot,modules[1].root,selectionFor(next.snapshot))}];
  const missing=await exportWorkspaceMemoryObsidianVault(missingBundle,missingModules,saved,missingDir,{includeFreshProse:true});
  assert.equal(missing.memory.missing,1);assert.equal(missing.memory.noteLinks,2);
  assert.ok(!all(missingDir).includes('untrusted-link'));assert.ok(readFileSync(join(missingDir,'memory/n-decoy-note.md'),'utf8').includes('world/decoy'));
  checkGraph(missingDir);
}));

test('shipped Arena quickstart works parser-free, verifies known-answer memory and generates usable MCP preview',()=>stage(async({dir})=>{
  const output=join(dir,'arena-demo'),run=(...flags)=>spawnSync(process.execPath,[cli,'--quickstart-arena',...flags],{encoding:'utf8',timeout:25000});
  const done=run(output);assert.equal(done.status,0,done.stderr);
  const report=JSON.parse(done.stdout);
  assert.equal(report.checkedFiles,7);assert.equal(report.coveredResources,6);assert.equal(report.indexedFiles,0);
  assert.equal(report.knownAnswerPassed,true);assert.deepEqual(report.relevantNoteIds,['scene-contract','rule-contract']);
  assert.equal(report.verifiedEngine,false);assert.equal(report.modelInvocations,0);assert.equal(report.hostConfigured,false);
  assert.ok(!JSON.stringify(report).includes(dir));
  assert.deepEqual(JSON.parse(readFileSync(join(output,'Quickstart.json'))),report);
  for(const path of Object.values(report.outputs))assert.ok(existsSync(join(output,path)));
  const brief=JSON.parse(readFileSync(join(output,report.outputs.task)));
  assert.deepEqual(brief.memory.rows.map(n=>n.id),report.relevantNoteIds);
  assert.ok(!JSON.stringify(brief).includes('Independent metrics'));
  const studio=readFileSync(join(output,report.outputs.studio),'utf8');
  assert.ok(studio.includes('scene-contract')&&!studio.includes('The Arena depends on the controller'));
  assert.ok(existsSync(join(output,report.outputs.vault,'Memory.md')));
  const config=JSON.parse(readFileSync(join(output,report.outputs.mcpPreview))).mcpServers['simcontext-workspace-guarded'];
  const c=new Client({name:'arena-quickstart-package-test',version:'1.0.0'});
  try{
    await c.connect(new StdioClientTransport(config));
    const query=await c.callTool({name:'get_workspace_task_memory',arguments:{rootIds:['arena/arena']}});
    assert.deepEqual(WorkspaceOutputs.get_workspace_task_memory.parse(query.structuredContent).rows.map(n=>n.id),report.relevantNoteIds);
  }finally{await c.close();}
  assert.equal(run(output).status,1);
  assert.deepEqual(JSON.parse(readFileSync(join(output,'Quickstart.json'))),report);
  const invalid=join(dir,'invalid');assert.equal(run(invalid,'--unknown').status,1);assert.equal(existsSync(invalid),false);
  const optional=join(dir,'indexed'),indexed=run(optional,'--index');
  const parser=await import('typescript').then(m=>m.default.version==='5.9.3',()=>false);
  if(parser){assert.equal(indexed.status,0,indexed.stderr);assert.equal(JSON.parse(indexed.stdout).indexedFiles,3);}
  else{assert.equal(indexed.status,1);assert.equal(existsSync(optional),false);}
}));

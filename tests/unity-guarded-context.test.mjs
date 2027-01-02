import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,cpSync,realpathSync,appendFileSync,mkdirSync,existsSync,readdirSync,renameSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {captureUnityAssetRevision,parseManifest,parseUnityExport,prepareUnityContext,prepareUnityEditorContext,createGuardedUnityContext,Outputs,verifyUnityNativeSceneFixture,UNITY_NATIVE_SCENE_FIXTURE,UNITY_NATIVE_MOVED_PREFAB} from '../dist/index.js';
const example=new URL('../examples/unity-reviewed/',import.meta.url);
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const reviewed=readFileSync(new URL('reviewed-export.json',example));
const metadata=()=>JSON.parse(reviewed);
const bytes=v=>Buffer.from(JSON.stringify(v));
const exec=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:20000});
const withProject=fn=>async()=>{const temp=mkdtempSync(join(tmpdir(),'simcontext-unity-guard-')),root=realpathSync.native(temp);
  try{cpSync(fileURLToPath(new URL('Assets/',example)),join(root,'Assets'),{recursive:true});return await fn(root);}
  finally{rmSync(temp,{recursive:true,force:true});}};
const readJson=p=>JSON.parse(readFileSync(p,'utf8'));
async function initial(root,selection=reviewed){
  const exportPath=join(root,'reviewed.json'),baselinePath=join(root,'revision.json');
  const baseline=await captureUnityAssetRevision(root,selection);
  writeFileSync(exportPath,selection);writeFileSync(baselinePath,JSON.stringify(baseline));
  return {exportPath,baselinePath,baseline};
}
test('guarded host config starts actual official MCP only with exact fresh asset and C# artifacts',withProject(async root=>{
  const {exportPath,baselinePath,baseline}=await initial(root);
  const out=join(root,'prepared');
  await prepareUnityContext(root,reviewed,out);
  const navigation=['--source-navigation',join(out,'inventory.json'),join(out,'index.json')];
  const preview=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,...navigation]);
  assert.equal(preview.status,0,preview.stderr);
  const config=JSON.parse(preview.stdout);assert.deepEqual(Object.keys(config),['mcpServers']);
  const endpoint=config.mcpServers['simcontext-unity'];
  assert.deepEqual(endpoint.args,[cli,'--guarded-unity',root,exportPath,baselinePath,...navigation]);
  const checked=await createGuardedUnityContext(root,reviewed,baseline,{sourceNavigation:{inventory:readJson(navigation[1]),index:readJson(navigation[2])}});
  assert.equal(checked.report.verifiedEditor,false);assert.equal(checked.report.verifiedLive,false);
  assert.equal(checked.report.sourceNavigation,true);
  const c=new Client({name:'guarded-unity-fixture',version:'1.0.0'});
  try{
    await c.connect(new StdioClientTransport(endpoint));
    const result=await c.callTool({name:'search_source_declarations',arguments:{query:'Movement.ReadWalkSpeed'}});
    assert.equal(result.isError??false,false);
    const data=Outputs.search_source_declarations.parse(result.structuredContent).data;
    assert.equal(data.matches[0].path,'Assets/Scripts/Movement.cs');
    assert.equal(data.matches[0].startLine,7);assert.equal(data.verifiedLive,false);
    // After startup the MCP is immutable. Only a new explicit launch checks local bytes.
    appendFileSync(join(root,metadata().assets[1].path),'\n');
    const stale=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,...navigation]);
    assert.equal(stale.status,1);assert.equal(stale.stdout,'');assert.match(stale.stderr,/Review|review/i);
    const denied=exec(['--guarded-unity',root,exportPath,baselinePath,...navigation]);assert.equal(denied.status,1);assert.equal(denied.stdout,'');
    const existing=await c.callTool({name:'search_source_declarations',arguments:{query:'Movement.ReadWalkSpeed'}});
    assert.deepEqual(Outputs.search_source_declarations.parse(existing.structuredContent).data.matches,data.matches);
  }finally{await c.close();}
}));
test('a valid index of different script bytes cannot be reused with a restored asset revision',withProject(async root=>{
  const {exportPath,baselinePath}=await initial(root);
  const path=join(root,metadata().assets[3].path),original=readFileSync(path);
  appendFileSync(path,'\n// modified fixture\n');
  await prepareUnityContext(root,reviewed,join(root,'new-index'));
  writeFileSync(path,original);  // exact old bytes restored
  const nav=['--source-navigation',join(root,'new-index','inventory.json'),join(root,'new-index','index.json')];
  const preview=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,...nav]);
  assert.equal(preview.status,1);assert.equal(preview.stdout,'');assert.match(preview.stderr,/does not match the reviewed asset revision/);
  const correct=exec(['--guarded-unity-host-config',root,exportPath,baselinePath]);
  assert.equal(correct.status,0,correct.stderr);
}));
test('partial graph is explicit opt-in, missing GUID is preserved through MCP, cycles never allowed',withProject(async root=>{
  const selected=metadata();selected.assets.splice(1,1);
  const {exportPath,baselinePath}=await initial(root,bytes(selected));
  const denied=exec(['--guarded-unity-host-config',root,exportPath,baselinePath]);
  assert.equal(denied.status,1);assert.match(denied.stderr,/incomplete or cyclic/);assert.equal(denied.stdout,'');
  const allowed=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,'--allow-partial']);
  assert.equal(allowed.status,0,allowed.stderr);
  const c=new Client({name:'partial-guarded-unity',version:'1.0.0'});
  try{
    await c.connect(new StdioClientTransport(JSON.parse(allowed.stdout).mcpServers['simcontext-unity']));
    const result=await c.callTool({name:'analyze_resource_graph',arguments:{}});
    const graph=Outputs.analyze_resource_graph.parse(result.structuredContent).data;
    assert.equal(graph.valid,false);assert.equal(graph.missing.length,2);
  }finally{await c.close();}
  const cyclic=metadata();cyclic.assets[3].directDependencies=[cyclic.assets[0].guid];
  const cycle=await captureUnityAssetRevision(root,bytes(cyclic));
  await assert.rejects(()=>createGuardedUnityContext(root,bytes(cyclic),cycle,{allowPartial:true}),/cyclic/);
  // A partial graph can never excuse changed local files.
  appendFileSync(join(root,selected.assets[0].path),'\n');
  const stale=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,'--allow-partial']);
  assert.equal(stale.status,1);assert.equal(stale.stdout,'');
}));
test('guarded CLI refuses arbitrary flags, duplicate navigation, and changed metadata before starting',withProject(async root=>{
  const {exportPath,baselinePath}=await initial(root);
  for(const options of [['--extra'],['--allow-partial','--allow-partial'],['--source-navigation','one.json']]){
    const preview=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,...options]);
    assert.equal(preview.status,1);assert.equal(preview.stdout,'');
  }
  const changed=metadata();changed.project.name='different reviewed label';writeFileSync(exportPath,bytes(changed));
  const preview=exec(['--guarded-unity-host-config',root,exportPath,baselinePath]);assert.equal(preview.status,1);
  assert.equal(preview.stdout,'');
}));

test('one-step declared Editor envelope preparation validates local guard and generates usable MCP preview',async()=>{
  const base=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-editor-prep-'))),root=join(base,'project');
  try{
    mkdirSync(root);cpSync(fileURLToPath(new URL('Assets/',example)),join(root,'Assets'),{recursive:true});
    // Deliberately authored envelope around the original Unity-format files.
    const data=metadata();data.project.sdkVersion='6000.0.1f1';
    const envelope={editorCaptureVersion:1,collector:'simcontext-unity-editor-v1',dependencyMethod:'AssetDatabase.GetDependencies:false',
      editorVersion:'6000.0.1f1',reviewedExport:data};
    const capture=Buffer.from(JSON.stringify(envelope,null,2)+'\n'),input=join(base,'capture.json');writeFileSync(input,capture);
    const out=join(base,'prepared'),run=(dest,...flags)=>exec(['--prepare-unity-editor-context',root,input,dest,...flags]);
    const done=run(out);assert.equal(done.status,0,done.stderr);
    const report=JSON.parse(done.stdout);assert.equal(report.verifiedEditor,false);assert.equal(report.verifiedLive,false);
    assert.equal(report.checkedFiles,10);assert.equal(report.selectedAssets,5);assert.equal(report.indexedScripts,0);
    assert.equal(report.hostConfigured,false);assert.ok(!JSON.stringify(report).includes(base));
    assert.deepEqual(readFileSync(join(out,'editor-capture.json')),capture);
    assert.equal(readJson(join(out,'preparation.json')).captureId,report.captureId);
    assert.equal(existsSync(join(out,'index.json')),false);
    const indexed=join(base,'indexed'),withIndex=run(indexed,'--index');assert.equal(withIndex.status,0,withIndex.stderr);
    const ix=JSON.parse(withIndex.stdout);assert.equal(ix.indexedScripts,2);assert.ok(ix.indexedDeclarations>=1);
    const preview=readJson(join(indexed,'MCP-preview.json')).mcpServers['simcontext-unity'];
    const c=new Client({name:'one-step-unity-guard-test',version:'1.0.0'});
    try{
      await c.connect(new StdioClientTransport(preview));
      const result=await c.callTool({name:'search_source_declarations',arguments:{query:'Movement.ReadWalkSpeed'}});
      assert.equal(result.isError??false,false);
      assert.equal(Outputs.search_source_declarations.parse(result.structuredContent).data.matches[0].startLine,7);
      appendFileSync(join(root,data.assets[1].path),'\n');
      const stale=exec(['--guarded-unity-host-config',root,join(indexed,'reviewed-export.json'),join(indexed,'revision.json')]);
      assert.equal(stale.status,1);assert.equal(stale.stdout,'');
    }finally{await c.close();}
    assert.equal(run(out).status,1);assert.deepEqual(readFileSync(join(out,'editor-capture.json')),capture);
    const nested=join(root,'nested');assert.equal(run(nested).status,1);assert.equal(existsSync(nested),false);
    const unknown=join(base,'unknown');assert.equal(run(unknown,'--index','--index').status,1);assert.equal(existsSync(unknown),false);
    const partial=structuredClone(envelope);partial.reviewedExport.assets.splice(1,1);
    writeFileSync(input,bytes(partial));const refused=join(base,'refused');
    assert.equal(run(refused).status,1);assert.equal(existsSync(refused),false);
    const partialOut=join(base,'partial');const allowed=run(partialOut,'--allow-partial');assert.equal(allowed.status,2,allowed.stderr);
    assert.equal(JSON.parse(allowed.stdout).missingReferences,2);
    const wrong=structuredClone(envelope);wrong.editorVersion='6000.0.2f1';writeFileSync(input,bytes(wrong));
    assert.equal(run(refused).status,1);assert.equal(existsSync(refused),false);
    const mismatch=structuredClone(envelope);mismatch.reviewedExport.assets[0].guid='f0000000000000000000000000000001';
    writeFileSync(input,bytes(mismatch));assert.equal(run(refused,'--allow-partial').status,1);assert.equal(existsSync(refused),false);
    await assert.rejects(()=>prepareUnityEditorContext(root,capture,join(root,'unsafe-output')),/outside the project/);
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('native scene post-capture loop uses the matching moved project bytes, official MCP and stale refusal (authored fixture only)',async()=>{
  const {verifyGuardedSceneContext}=await import(new URL('../examples/unity-editor/native-acceptance/run-scene.mjs',import.meta.url));
  const base=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-scene-loop-'))),project=join(base,'project'),output=join(base,'output');
  try{
    mkdirSync(project);mkdirSync(output);
    const token='authored-fixture-only';writeFileSync(join(project,'simcontext-native-fixture.marker'),token);
    const ids=Object.fromEntries(Object.keys(UNITY_NATIVE_SCENE_FIXTURE).map((k,i)=>[k,(i+1).toString(16).repeat(32)]));
    const asset=(k,type,deps)=>({guid:ids[k],path:UNITY_NATIVE_SCENE_FIXTURE[k],type,directDependencies:deps.map(d=>ids[d])});
    const reviewed=metadata();reviewed.documentation=[];reviewed.project={id:'unity-native-scene-acceptance',name:'Authored test fixture',sdkVersion:'6000.0.1f1',example:true};
    reviewed.assets=[asset('nodeScript','script',[]),asset('componentScript','script',['nodeScript']),asset('value','scriptable-object',['nodeScript']),
      asset('decoy','scriptable-object',['nodeScript']),asset('prefab','prefab',['componentScript','value']),asset('scene','scene',['prefab','value'])];
    const full={editorCaptureVersion:1,collector:'simcontext-unity-editor-v1',dependencyMethod:'AssetDatabase.GetDependencies:false',
      editorVersion:'6000.0.1f1',reviewedExport:reviewed};
    const partial=structuredClone(full);partial.reviewedExport.assets=partial.reviewedExport.assets.filter(a=>a.guid!==ids.value);
    const moved=structuredClone(full);moved.reviewedExport.assets.find(a=>a.guid===ids.prefab).path=UNITY_NATIVE_MOVED_PREFAB;
    const oracle=verifyUnityNativeSceneFixture(bytes(full),bytes(partial),bytes(moved),'6000.0.1f1');
    for(const a of moved.reviewedExport.assets){
      const target=join(project,a.path);mkdirSync(dirname(target),{recursive:true});
      writeFileSync(target,'Authored selected bytes, not a native scene: '+a.type+'\n');
      writeFileSync(target+'.meta','fileFormatVersion: 2\nguid: '+a.guid+'\n');
    }
    const capture=join(output,'scene-moved.json'),wrong=join(output,'scene-full.json');
    writeFileSync(capture,bytes(moved));writeFileSync(wrong,bytes(full));
    const meta=join(project,UNITY_NATIVE_MOVED_PREFAB+'.meta'),original=readFileSync(meta);
    await assert.rejects(()=>verifyGuardedSceneContext(project,output,capture,oracle,'wrong-marker'),/fixture marker/);
    await assert.rejects(()=>verifyGuardedSceneContext(project,output,wrong,oracle,token),/CLI check failed/);
    assert.ok(!existsSync(join(output,'scene-moved-guarded')));
    const result=await verifyGuardedSceneContext(project,output,capture,oracle,token);
    assert.equal(result.verifiedEditor,false);assert.equal(result.verifiedLive,false);
    assert.equal(result.checkedFiles,12);
    assert.deepEqual(result.knownConsumer,{prefab:'unity-'+ids.prefab,scene:'unity-'+ids.scene});
    assert.equal(result.staleStartupExitCode,1);assert.equal(result.existingSessionFrozen,true);
    assert.equal(result.restoredPreviewMatches,true);assert.equal(result.ephemeralPreviewRemoved,true);
    assert.ok(!existsSync(join(output,'scene-moved-guarded','MCP-preview.json')));
    assert.deepEqual(readFileSync(meta),original);
    assert.ok(!JSON.stringify(result).includes(base));
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('incremental Unity Editor refresh preserves the previous kit and reuses only matching C# declaration rows',async()=>{
  const base=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-unity-refresh-'))),root=join(base,'project');
  try{
    mkdirSync(root);cpSync(fileURLToPath(new URL('Assets/',example)),join(root,'Assets'),{recursive:true});
    const data=metadata();data.project.sdkVersion='6000.0.1f1';
    const envelope={editorCaptureVersion:1,collector:'simcontext-unity-editor-v1',dependencyMethod:'AssetDatabase.GetDependencies:false',
      editorVersion:'6000.0.1f1',reviewedExport:data};
    const capture=join(base,'capture.json'),old=join(base,'v1');writeFileSync(capture,bytes(envelope));
    const initial=exec(['--prepare-unity-editor-context',root,capture,old,'--index']);assert.equal(initial.status,0,initial.stderr);
    const oldFiles=Object.fromEntries(readdirSync(old).map(name=>[name,readFileSync(join(old,name))]));
    const refresh=(prior,out,...flags)=>exec(['--refresh-unity-editor-context',root,capture,prior,out,...flags]);
    const unchanged=join(base,'unchanged'),same=refresh(old,unchanged);assert.equal(same.status,0,same.stderr);
    const sameReport=JSON.parse(same.stdout);
    assert.equal(sameReport.refresh.changedResources,0);assert.equal(sameReport.refresh.navigation.reusedFileIds.length,2);
    assert.deepEqual(sameReport.refresh.navigation.parsedFileIds,[]);
    assert.deepEqual(readFileSync(join(unchanged,'index.json')),oldFiles['index.json']);
    assert.equal(readJson(join(unchanged,'comparison.json')).allFresh,true);
    // Move one declared prefab preserving its GUID, and edit one C# source.
    const prefab=data.assets.find(a=>a.type==='prefab'),movement=data.assets.find(a=>a.path.endsWith('Movement.cs'));
    const originalPrefab=join(root,prefab.path);prefab.path='Assets/Prefabs/MovedPlayer.prefab';
    renameSync(originalPrefab,join(root,prefab.path));renameSync(originalPrefab+'.meta',join(root,prefab.path+'.meta'));
    const source=join(root,movement.path);writeFileSync(source,'// reviewed edit\n'+readFileSync(source,'utf8'));
    writeFileSync(capture,bytes(envelope));
    const next=join(base,'v2'),updated=refresh(old,next);assert.equal(updated.status,0,updated.stderr);
    const report=JSON.parse(updated.stdout);assert.equal(report.verifiedEditor,false);assert.equal(report.verifiedLive,false);
    assert.equal(report.refresh.changedResources,2);
    const nav=report.refresh.navigation;
    assert.deepEqual(nav.parsedFileIds,['script-'+movement.guid]);assert.equal(nav.reusedFileIds.length,1);
    assert.equal(report.refresh.baselineRevisionId,JSON.parse(initial.stdout).revisionId);
    const comparison=readJson(join(next,'comparison.json'));
    assert.equal(comparison.rows.find(r=>r.resourceId==='unity-'+prefab.guid).status,'moved');
    assert.deepEqual(comparison.rows.find(r=>r.resourceId==='unity-'+movement.guid).changedFields,['asset-bytes']);
    assert.ok(comparison.impact.affected.includes('unity-'+data.assets[0].guid));
    assert.ok(!JSON.stringify(report).includes(base));assert.ok(!JSON.stringify(comparison).includes(base));
    const rebuilt=join(base,'rebuilt'),full=exec(['--prepare-unity-editor-context',root,capture,rebuilt,'--index']);
    assert.equal(full.status,0,full.stderr);
    assert.deepEqual(readFileSync(join(next,'index.json')),readFileSync(join(rebuilt,'index.json')));
    assert.deepEqual(readFileSync(join(next,'revision.json')),readFileSync(join(rebuilt,'revision.json')));
    const stale=exec(['--guarded-unity-host-config',root,join(old,'reviewed-export.json'),join(old,'revision.json')]);
    assert.equal(stale.status,1);
    const c=new Client({name:'unity-refresh-fresh-mcp',version:'1.0.0'});
    try{
      await c.connect(new StdioClientTransport(readJson(join(next,'MCP-preview.json')).mcpServers['simcontext-unity']));
      const found=await c.callTool({name:'search_source_declarations',arguments:{query:'Movement.ReadWalkSpeed'}});
      assert.equal(found.isError??false,false);
      assert.equal(Outputs.search_source_declarations.parse(found.structuredContent).data.matches[0].startLine,8);
    }finally{await c.close();}
    assert.equal(refresh(old,old).status,1);assert.equal(refresh(old,join(old,'nested')).status,1);
    assert.deepEqual(Object.fromEntries(readdirSync(old).map(name=>[name,readFileSync(join(old,name))])),oldFiles);
    // Prior artifacts are trusted reviewed inputs; malformed or incomplete pairs never silently rebuild.
    const bad=join(base,'bad');cpSync(old,bad,{recursive:true});writeFileSync(join(bad,'index.json'),'{}');
    const denied=join(base,'denied');assert.equal(refresh(bad,denied).status,1);assert.equal(existsSync(denied),false);
    rmSync(join(bad,'index.json'));assert.equal(refresh(bad,denied).status,1);assert.equal(existsSync(denied),false);
    const badProject=structuredClone(envelope);badProject.reviewedExport.project.id='different-project';writeFileSync(capture,bytes(badProject));
    assert.equal(refresh(old,denied).status,1);assert.equal(existsSync(denied),false);
    writeFileSync(capture,bytes(envelope));
    rmSync(join(root,movement.path+'.meta'));
    assert.equal(refresh(old,denied).status,1);assert.equal(existsSync(denied),false);
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('Unity refresh accepts a metadata-only prior kit, requires explicit partial opt-in, and can add C# indexing',async()=>{
  const base=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-unity-metadata-refresh-'))),root=join(base,'project');
  try{
    mkdirSync(root);cpSync(fileURLToPath(new URL('Assets/',example)),join(root,'Assets'),{recursive:true});
    const data=metadata();data.project.sdkVersion='6000.0.1f1';
    const envelope={editorCaptureVersion:1,collector:'simcontext-unity-editor-v1',dependencyMethod:'AssetDatabase.GetDependencies:false',
      editorVersion:'6000.0.1f1',reviewedExport:data};
    const capture=join(base,'capture.json'),old=join(base,'v1');writeFileSync(capture,bytes(envelope));
    const initial=exec(['--prepare-unity-editor-context',root,capture,old]);assert.equal(initial.status,0,initial.stderr);
    data.assets.splice(1,1);writeFileSync(capture,bytes(envelope));
    const next=join(base,'v2'),refresh=(dest,...flags)=>exec(['--refresh-unity-editor-context',root,capture,old,dest,...flags]);
    assert.equal(refresh(next).status,1);assert.ok(!existsSync(next));
    const partial=refresh(next,'--allow-partial');assert.equal(partial.status,2,partial.stderr);
    const report=JSON.parse(partial.stdout);assert.equal(report.refresh.navigation,null);assert.equal(report.indexedScripts,0);
    assert.equal(report.graphValid,false);assert.equal(report.missingReferences,2);
    const comparison=readJson(join(next,'comparison.json'));
    assert.equal(comparison.rows.filter(r=>r.status==='removed-from-selection').length,1);
    assert.equal(comparison.impact.graphComplete,false);assert.equal(existsSync(join(next,'index.json')),false);
    const indexed=join(base,'indexed'),addIndex=refresh(indexed,'--allow-partial','--index');
    assert.equal(addIndex.status,2,addIndex.stderr);assert.equal(JSON.parse(addIndex.stdout).indexedScripts,2);
    assert.ok(existsSync(join(indexed,'index.json')));assert.equal(JSON.parse(addIndex.stdout).refresh.navigation,null);
  }finally{rmSync(base,{recursive:true,force:true});}
});


test('Unity guarded memory uses full asset and meta revision alongside optional static C# subset', {timeout:90000},withProject(async root=>{
 const {exportPath,baselinePath,baseline}=await initial(root),out=join(root,'prepared');
 await prepareUnityContext(root,reviewed,out);
 const nav=['--source-navigation',join(out,'inventory.json'),join(out,'index.json')];
 const snapshot=parseManifest(bytes(parseUnityExport(reviewed)));
 const id=i=>'unity-'+metadata().assets[i].guid;
 const notes={reviewedNotesVersion:1,project:{id:snapshot.manifest.project.id,example:true},notes:[
   {id:'scene-note',kind:'handoff',title:'Scene note',summary:'Reviewed scene depends on prefab and scripts.',resourceIds:[id(0)]},
   {id:'spawner-note',kind:'decision',title:'Spawner note',summary:'Reviewed spawner remains unchanged.',resourceIds:[id(2)]}
 ]},notePath=join(root,'notes.json'),handoff=join(root,'handoff.json');
 writeFileSync(notePath,bytes(notes));
 const captured=exec(['--capture-guarded-unity-handoff',root,exportPath,baselinePath,notePath]);assert.equal(captured.status,0,captured.stderr);
 const saved=JSON.parse(captured.stdout);assert.equal(saved.sourceInventory.inventoryId,baseline.inventory.inventoryId);writeFileSync(handoff,captured.stdout);
 const host=['--guarded-unity-host-config',root,exportPath,baselinePath,...nav,'--handoff',handoff];
 const preview=exec(host);assert.equal(preview.status,0,preview.stderr);
 assert.deepEqual(JSON.parse(preview.stdout).mcpServers['simcontext-unity'].args,[cli,'--guarded-unity',root,exportPath,baselinePath,...nav,'--handoff',handoff]);
 const first=new Client({name:'unity-memory-old',version:'1.0.0'}),next=new Client({name:'unity-memory-new',version:'1.0.0'});
 const brief=async(c)=>Outputs.get_agent_briefing.parse((await c.callTool({name:'get_agent_briefing',arguments:{handoff:{}}})).structuredContent).data.handoff;
 try{
   await first.connect(new StdioClientTransport(JSON.parse(preview.stdout).mcpServers['simcontext-unity']));
   const old=await brief(first);assert.deepEqual(old.notes.map(n=>n.id),['scene-note','spawner-note']);
   const query=await first.callTool({name:'search_source_declarations',arguments:{query:'Movement.ReadWalkSpeed'}});
   assert.equal(Outputs.search_source_declarations.parse(query.structuredContent).data.matches[0].startLine,7);
   appendFileSync(join(root,metadata().assets[1].path+'.meta'),'\n');
   assert.equal(exec(host).status,1);assert.equal(exec(['--capture-guarded-unity-handoff',root,exportPath,baselinePath,notePath]).status,1);
   assert.deepEqual(await brief(first),old);
   const revised=await captureUnityAssetRevision(root,reviewed);writeFileSync(baselinePath,bytes(revised));
   // Only a non-script .meta changed, so the original static declaration subset still matches.
   const updated=exec(host);assert.equal(updated.status,0,updated.stderr);
   await next.connect(new StdioClientTransport(JSON.parse(updated.stdout).mcpServers['simcontext-unity']));
   const fresh=await brief(next);assert.deepEqual(fresh.counts,{fresh:1,stale:1,missing:0,unverified:0});
   assert.deepEqual(fresh.notes.map(n=>n.id),['spawner-note']);assert.ok(!JSON.stringify(fresh).includes('Reviewed scene depends on prefab and scripts.'));
   assert.equal(exec([...host,'--handoff',handoff]).status,1);
 }finally{await next.close();await first.close();}
}));

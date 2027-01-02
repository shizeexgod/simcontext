import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,cpSync,realpathSync,mkdirSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,captureSourceInventory,captureSourceNavigation,captureHandoff,checkGuardedManifest,createGuardedManifestContext,Outputs} from '../dist/index.js';
const fixture=new URL('../examples/godot-native/',import.meta.url);
const snapshot=parseManifest(readFileSync(new URL('../examples/context-evaluation/godot-native-context.json',import.meta.url)));
const navigation=new URL('../examples/source-navigation/',import.meta.url);
const harbor=parseManifest(readFileSync(new URL('../examples/harbor-project.json',import.meta.url)));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const run=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:15000});
const selection={sourceFilesVersion:1,project:{id:snapshot.manifest.project.id,example:true},snapshotId:snapshot.snapshotId,files:[
  {id:'arena-scene',resourceId:'arena',path:'Arena.tscn'},{id:'project-config',resourceId:'arena',path:'project.godot'},
  {id:'rules',resourceId:'spawn-rules',path:'SpawnRules.tres'},{id:'decor',resourceId:'decor',path:'Decor.tres'}]};
const temp=()=>realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-guarded-manifest-')));
const write=(path,data)=>writeFileSync(path,JSON.stringify(data));
async function stage(fn){const dir=temp(),root=join(dir,'project');mkdirSync(root);
  try{for(const f of selection.files)cpSync(fileURLToPath(new URL(f.path,fixture)),join(root,f.path));return await fn(dir,root);}
  finally{rmSync(dir,{recursive:true,force:true});}}

test('generic guarded startup checks all reviewed files, exposes explicit scope and refuses drift',()=>stage(async(dir,root)=>{
  const inv=await captureSourceInventory(snapshot,root,selection);
  const fresh=await createGuardedManifestContext(root,snapshot,inv);
  assert.equal(fresh.report.verifiedLive,false);assert.equal(fresh.report.verifiedEngine,false);
  assert.equal(fresh.report.checkedFiles,4);assert.equal(fresh.report.coveredResources,3);assert.deepEqual(fresh.report.unmappedResourceIds,[]);
  const manifest=join(dir,'manifest.json'),artifact=join(dir,'inventory.json');write(manifest,snapshot.manifest);write(artifact,inv);
  const config=run(['--guarded-manifest-host-config',root,manifest,artifact]);assert.equal(config.status,0,config.stderr);
  const endpoint=JSON.parse(config.stdout).mcpServers['simcontext-guarded'];assert.deepEqual(endpoint.args,[cli,'--guarded-manifest',root,manifest,artifact]);
  const c=new Client({name:'guarded-manifest-fixture',version:'1.0.0'});
  try{
    await c.connect(new StdioClientTransport(endpoint));
    const result=await c.callTool({name:'analyze_resource_graph',arguments:{}});
    const graph=Outputs.analyze_resource_graph.parse(result.structuredContent).data;assert.equal(graph.valid,true);
    writeFileSync(join(root,'unselected.txt'),'unreviewed fixture');assert.ok(await createGuardedManifestContext(root,snapshot,inv));
    appendFileSync(join(root,'SpawnRules.tres'),'\n');
    const rejected=run(['--guarded-manifest',root,manifest,artifact]);assert.equal(rejected.status,1);assert.equal(rejected.stdout,'');
    assert.match(rejected.stderr,/Reviewed file bytes changed/);
    const existing=await c.callTool({name:'analyze_resource_graph',arguments:{}});assert.deepEqual(Outputs.analyze_resource_graph.parse(existing.structuredContent).data,graph);
  }finally{await c.close();}
}));
test('partial coverage never silently passes; exact baseline identity, graph and missing file are gated',()=>stage(async(dir,root)=>{
  const inv=await captureSourceInventory(snapshot,root,{...selection,files:selection.files.slice(0,3)});
  await assert.rejects(()=>createGuardedManifestContext(root,snapshot,inv),/no file fingerprint/);
  const partial=await createGuardedManifestContext(root,snapshot,inv,{allowPartialCoverage:true});
  assert.deepEqual(partial.report.unmappedResourceIds,['decor']);assert.equal(partial.report.partialCoverageAllowed,true);
  const manifest=join(dir,'manifest.json'),artifact=join(dir,'inventory.json');write(manifest,snapshot.manifest);write(artifact,inv);
  const config=run(['--guarded-manifest-host-config',root,manifest,artifact,'--allow-partial-coverage']);
  assert.equal(config.status,0,config.stderr);assert.ok(JSON.parse(config.stdout).mcpServers['simcontext-guarded'].args.includes('--allow-partial-coverage'));
  assert.equal(run(['--guarded-manifest-host-config',root,manifest,artifact,'--allow-partial-coverage','--allow-partial-coverage']).status,1);
  const changed=structuredClone(snapshot.manifest);changed.project.name='New label';
  await assert.rejects(()=>createGuardedManifestContext(root,parseManifest(Buffer.from(JSON.stringify(changed))),inv,{allowPartialCoverage:true}));
  rmSync(join(root,'SpawnRules.tres'));await assert.rejects(()=>createGuardedManifestContext(root,snapshot,inv,{allowPartialCoverage:true}));
}));
test('optional source navigation must be a byte-identical reviewed subset and remains static after startup',async()=>{
 const dir=temp();
 try{
  const root=join(dir,'root');mkdirSync(root);
  const source=JSON.parse(readFileSync(new URL('source-files.json',navigation),'utf8'));
  for(const f of source.files){mkdirSync(join(root,f.path.split('/').slice(0,-1).join('/')),{recursive:true});cpSync(fileURLToPath(new URL(f.path,navigation)),join(root,f.path));}
  writeFileSync(join(root,'extra.txt'),'metadata only');
  const baseline=await captureSourceInventory(harbor,root,{...source,files:[...source.files,{id:'extra',resourceId:source.files[0].resourceId,path:'extra.txt'}]});
  const inv=await captureSourceInventory(harbor,root,source),index=await captureSourceNavigation(harbor,root,inv);
  const guarded=await createGuardedManifestContext(root,harbor,baseline,{allowPartialCoverage:true,sourceNavigation:{inventory:inv,index}});
  assert.equal(guarded.report.sourceNavigation,true);assert.ok(guarded.adapter.capabilities.includes('search_source_declarations'));
  const path=join(root,source.files[0].path),original=readFileSync(path);appendFileSync(path,'\n// changed declaration source\n');
  const revised=await captureSourceInventory(harbor,root,source),newIndex=await captureSourceNavigation(harbor,root,revised);writeFileSync(path,original);
  await assert.rejects(()=>createGuardedManifestContext(root,harbor,baseline,{allowPartialCoverage:true,sourceNavigation:{inventory:revised,index:newIndex}}),/differs from the guarded file revision/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('pinned independent Bomber preparation is portable but never asserts freshness without its original bytes',async()=>{
  const root=temp();
  try{
    const manifest=parseManifest(readFileSync(new URL('../examples/context-evaluation/bomber-context.json',import.meta.url)));
    const inv=JSON.parse(readFileSync(new URL('bomber-prepared/inventory.json',fixture),'utf8'));
    const proof=JSON.parse(readFileSync(new URL('bomber-prepared/preparation.json',fixture),'utf8'));
    assert.equal(proof.snapshotId,manifest.snapshotId);assert.equal(proof.inventoryId,inv.inventoryId);
    assert.equal(inv.inventoryId,'sha256:92386b63fbaa0928c5a7657d9bbe45c7f11643594c0e80697e5e2ba0eb08f3ac');
    assert.equal(proof.selectedFiles,4);assert.equal(proof.verifiedLive,false);
    assert.deepEqual(inv.files.map(f=>f.path).sort(),['gamestate.gd','lobby.gd','lobby.tscn','project.godot']);
    await assert.rejects(()=>createGuardedManifestContext(root,manifest,inv),/changed or disappeared/);
  }finally{rmSync(root,{recursive:true,force:true});}
});


test('guarded preflight explains byte-only change and prior graph impact without touching project or starting MCP',()=>stage(async(dir,root)=>{
  const baseline=await captureSourceInventory(snapshot,root,selection);
  const manifest=join(dir,'manifest.json'),artifact=join(dir,'inventory.json');write(manifest,snapshot.manifest);write(artifact,baseline);
  const args=['--check-guarded-manifest',root,manifest,artifact];
  const first=run(args);assert.equal(first.status,0,first.stderr);
  const ready=JSON.parse(first.stdout);
  assert.deepEqual(ready,await checkGuardedManifest(root,snapshot,baseline));
  assert.equal(ready.ready,true);assert.deepEqual(ready.blockers,[]);
  assert.deepEqual(ready.changedFiles,[]);assert.deepEqual(ready.reviewResourceIds,[]);
  assert.equal(ready.navigationChecked,false);assert.equal(ready.verifiedLive,false);
  const original=readFileSync(join(root,'SpawnRules.tres'));appendFileSync(join(root,'SpawnRules.tres'),'\n');
  const drift=run(args);assert.equal(drift.status,2,drift.stderr);
  const report=JSON.parse(drift.stdout);
  assert.equal(report.ready,false);assert.deepEqual(report.blockers,['reviewed-files-changed']);
  assert.deepEqual(report.changedFiles,[{id:'rules',resourceId:'spawn-rules',path:'SpawnRules.tres',status:'changed'}]);
  assert.deepEqual(report.changedResourceIds,['spawn-rules']);
  assert.deepEqual(report.reviewResourceIds,['arena','spawn-rules']);
  assert.deepEqual(report.impact,[{changed:'spawn-rules',directlyAffected:['arena'],transitivelyAffected:[],allAffected:['arena']}]);
  assert.equal(report.impactBasis,'prior-reviewed-graph-and-declared-file-bindings');
  assert.equal(report.verifiedEngine,false);
  assert.equal(report.snapshotId,ready.snapshotId);assert.notEqual(report.currentInventoryId,ready.currentInventoryId);
  assert.equal(readFileSync(artifact,'utf8'),JSON.stringify(baseline));
  assert.deepEqual(readFileSync(join(root,'SpawnRules.tres')),Buffer.concat([original,Buffer.from('\n')]));
  writeFileSync(join(root,'SpawnRules.tres'),original);assert.equal(run(args).status,0);
  rmSync(join(root,'Decor.tres'));const missing=run(args);assert.equal(missing.status,2);
  assert.deepEqual(JSON.parse(missing.stdout).changedFiles,[{id:'decor',resourceId:'decor',path:'Decor.tres',status:'missing'}]);
}));
test('preflight exposes partial coverage, refuses stale fingerprints even with opt-in and rejects invalid inputs',()=>stage(async(dir,root)=>{
  const baseline=await captureSourceInventory(snapshot,root,{...selection,files:selection.files.slice(0,3)});
  const manifest=join(dir,'manifest.json'),artifact=join(dir,'inventory.json');write(manifest,snapshot.manifest);write(artifact,baseline);
  const args=['--check-guarded-manifest',root,manifest,artifact];
  const partial=run(args);assert.equal(partial.status,2);
  const report=JSON.parse(partial.stdout);
  assert.deepEqual(report.coverage.unmappedResourceIds,['decor']);
  assert.deepEqual(report.blockers,['partial-coverage-not-allowed']);
  assert.equal(run([...args,'--allow-partial-coverage']).status,0);
  appendFileSync(join(root,'SpawnRules.tres'),'\n');
  const stale=run([...args,'--allow-partial-coverage']);assert.equal(stale.status,2);
  assert.deepEqual(JSON.parse(stale.stdout).blockers,['reviewed-files-changed']);
  assert.equal(run([...args,'--allow-partial-coverage','--allow-partial-coverage']).status,1);
  const bad={...baseline,inventoryId:'sha256:'+'0'.repeat(64)};write(artifact,bad);
  const invalid=run(args);assert.equal(invalid.status,1);assert.equal(invalid.stdout,'');
}));
test('invalid reviewed dependency graph reports blockers without making an impact claim',()=>stage(async(dir,root)=>{
  const manifest=structuredClone(snapshot.manifest);
  manifest.resources.find(r=>r.id==='arena').dependencies=['missing-resource'];
  const broken=parseManifest(Buffer.from(JSON.stringify(manifest)));
  const baseline=await captureSourceInventory(broken,root,{...selection,snapshotId:broken.snapshotId});
  const report=await checkGuardedManifest(root,broken,baseline);
  assert.equal(report.ready,false);assert.deepEqual(report.blockers,['invalid-reviewed-graph']);
  assert.equal(report.graph.valid,false);assert.equal(report.impact,null);assert.equal(report.reviewResourceIds,null);
  await assert.rejects(()=>createGuardedManifestContext(root,broken,baseline),/graph is invalid/);
}));


test('guarded handoff capture and MCP preserve unaffected notes after refreshing, reject stale and treat project config globally', {timeout:60000},()=>stage(async(dir,root)=>{
 const baseline=await captureSourceInventory(snapshot,root,selection);
 const manifest=join(dir,'manifest.json'),artifact=join(dir,'inventory.json'),review=join(dir,'notes.json'),handoff=join(dir,'handoff.json');
 write(manifest,snapshot.manifest);write(artifact,baseline);
 const notes={reviewedNotesVersion:1,project:selection.project,notes:[
   {id:'arena-note',kind:'handoff',title:'Arena note',summary:'Arena depends on spawn rules.',resourceIds:['arena']},
   {id:'decor-note',kind:'decision',title:'Decoration note',summary:'Decoration independent.',resourceIds:['decor']}
 ]};write(review,notes);
 const capture=run(['--capture-guarded-manifest-handoff',root,manifest,artifact,review]);
 assert.equal(capture.status,0,capture.stderr);const saved=JSON.parse(capture.stdout);write(handoff,saved);
 assert.equal(saved.sourceInventory.inventoryId,baseline.inventoryId);
 const oldBytes=readFileSync(handoff);
 const hostArgs=['--guarded-manifest-host-config',root,manifest,artifact,'--handoff',handoff];
 const preview=run(hostArgs);assert.equal(preview.status,0,preview.stderr);
 const endpoint=JSON.parse(preview.stdout).mcpServers['simcontext-guarded'];
 assert.deepEqual(endpoint.args,[cli,'--guarded-manifest',root,manifest,artifact,'--handoff',handoff]);
 const c=new Client({name:'guarded-handoff-fixture',version:'1.0.0'}),next=new Client({name:'refreshed-handoff-fixture',version:'1.0.0'});
 const brief=async(client)=>Outputs.get_agent_briefing.parse((await client.callTool({name:'get_agent_briefing',arguments:{handoff:{}}})).structuredContent).data.handoff;
 try{
   await c.connect(new StdioClientTransport(endpoint));
   const first=await brief(c);assert.deepEqual(first.notes.map(n=>n.id),['arena-note','decor-note']);assert.equal(first.revisionVerified,false);
   appendFileSync(join(root,'SpawnRules.tres'),'\n');
   assert.equal(run(hostArgs).status,1);assert.equal(run(['--capture-guarded-manifest-handoff',root,manifest,artifact,review]).status,1);
   assert.deepEqual(await brief(c),first);
   const refreshed=await captureSourceInventory(snapshot,root,selection);write(artifact,refreshed);
   const cfg=run(hostArgs);assert.equal(cfg.status,0,cfg.stderr);
   await next.connect(new StdioClientTransport(JSON.parse(cfg.stdout).mcpServers['simcontext-guarded']));
   const result=await brief(next);assert.deepEqual(result.counts,{fresh:1,stale:1,missing:0,unverified:0});
   assert.deepEqual(result.notes.map(n=>n.id),['decor-note']);assert.ok(!JSON.stringify(result).includes('Arena depends on spawn rules.'));
   appendFileSync(join(root,'project.godot'),'\n');
   const configRevision=await captureSourceInventory(snapshot,root,selection);
   const guarded=await createGuardedManifestContext(root,snapshot,configRevision,{handoff:{artifact:saved}});
   const global=(await guarded.adapter.invoke('get_agent_briefing',{handoff:{}},new AbortController().signal)).data.handoff;
   assert.deepEqual(global.counts,{fresh:0,stale:2,missing:0,unverified:0});assert.deepEqual(global.notes,[]);
   assert.deepEqual(readFileSync(handoff),oldBytes);
   assert.equal(run(['--guarded-manifest-host-config',root,manifest,artifact,'--revision','a'.repeat(40)]).status,1);

   const metadataOnly=captureHandoff(snapshot,notes);await assert.rejects(()=>createGuardedManifestContext(root,snapshot,configRevision,{handoff:{artifact:metadataOnly}}));
   const subset={...selection,files:selection.files.filter(f=>f.resourceId!=='spawn-rules')};
   const partial=await captureSourceInventory(snapshot,root,subset);
   const reviewedPartial=captureHandoff(snapshot,notes,partial);
   const limited=await createGuardedManifestContext(root,snapshot,partial,{allowPartialCoverage:true,handoff:{artifact:reviewedPartial}});
   const coverage=(await limited.adapter.invoke('get_agent_briefing',{handoff:{}},new AbortController().signal)).data.handoff;
   assert.deepEqual(coverage.counts,{fresh:1,stale:0,missing:0,unverified:1});assert.deepEqual(coverage.notes.map(n=>n.id),['decor-note']);
 }finally{await next.close();await c.close();}
}));

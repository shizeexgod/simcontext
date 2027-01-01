import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,cpSync,realpathSync,mkdirSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,captureSourceInventory,captureSourceNavigation,createGuardedManifestContext,Outputs} from '../dist/index.js';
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

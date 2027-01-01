import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,parseUnityExport,captureSourceInventory,captureSourceNavigation,refreshSourceNavigation,searchSourceNavigation,serializeWorkspaceBundle,createWorkspaceView,WorkspaceOutputs,Outputs} from '../dist/index.js';
const unityRoot=fileURLToPath(new URL('../examples/unity-reviewed/',import.meta.url));
const tsRoot=fileURLToPath(new URL('../examples/source-navigation/',import.meta.url));
const harborPath=fileURLToPath(new URL('../examples/harbor-project.json',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const unity=parseManifest(Buffer.from(JSON.stringify(parseUnityExport(readFileSync(join(unityRoot,'reviewed-export.json'))))));
const harbor=parseManifest(readFileSync(harborPath));
const unityFiles=JSON.parse(readFileSync(join(unityRoot,'source-files.json'),'utf8'));
const tsFiles=JSON.parse(readFileSync(join(tsRoot,'source-files.json'),'utf8'));
const movement='unity-4a000000000000000000000000000004';
const json=v=>Buffer.from(JSON.stringify(v));
function stage(t){
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-csharp-navigation-')));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=join(dir,'unity'),logic=join(dir,'logic');
  cpSync(unityRoot,root,{recursive:true});cpSync(tsRoot,logic,{recursive:true});
  const manifest=join(dir,'manifest.json');writeFileSync(manifest,json(unity.manifest));
  return {dir,root,logic,manifest};
}
async function capture(root,files=unityFiles,snapshot=unity){
  const inventory=await captureSourceInventory(snapshot,root,files);
  return {inventory,index:await captureSourceNavigation(snapshot,root,inventory)};
}
test('actual C# parser on reviewed Unity-format sources gives exact v2 pins and inclusive declaration lines',async t=>{
  const f=stage(t),{inventory,index}=await capture(f.root);
  assert.equal(index.indexVersion,2);assert.equal(index.parserVersion,'csharp-wasm-0.3.1');
  assert.equal(index.indexId,'sha256:3818d58bcda2522f4df2658ba5c15a8e235267af1279aa01130b998630a46848');
  assert.deepEqual(await capture(f.root),{inventory,index});
  const result=searchSourceNavigation(unity,inventory,index,'Movement.ReadWalkSpeed');
  assert.equal(result.verifiedLive,false);
  assert.deepEqual(result.matches.map(r=>[r.language,r.path,r.name,r.kind,r.container,r.exported,r.startLine,r.endLine]),
    [['csharp','Assets/Scripts/Movement.cs','ReadWalkSpeed','method','Movement',true,7,10]]);
  assert.ok(!JSON.stringify(index).includes('return walkSpeed'));
  assert.equal(searchSourceNavigation(unity,inventory,index,'walkSpeed').matches[0].kind,'field');
  const i=join(f.dir,'inventory.json'),n=join(f.dir,'index.json');writeFileSync(i,json(inventory));writeFileSync(n,json(index));
  const run=spawnSync(process.execPath,[cli,'--search-source',f.manifest,i,n,'Movement.ReadWalkSpeed'],{cwd:f.dir,encoding:'utf8',timeout:15000});
  assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),result);
  // Deliberately different bytes must retain different pins, not normalize.
  for(const file of unityFiles.files){const path=join(f.root,file.path);const text=readFileSync(path,'utf8');writeFileSync(path,text.replace(/\r?\n/g,'\r\n'));}
  const crlf=await capture(f.root);
  assert.equal(crlf.index.indexId,'sha256:2182fefd680138f4e4dab24d6e5ef0acfca12c2b2f39284553125ace088e8135');
  assert.notEqual(crlf.inventory.inventoryId,inventory.inventoryId);
  assert.deepEqual(searchSourceNavigation(unity,crlf.inventory,crlf.index,'Movement.ReadWalkSpeed').matches,result.matches);
  await assert.rejects(captureSourceNavigation(unity,f.root,inventory));
});
test('C# declarations are syntax-only, reject unsupported/malformed or stale selections, and preserve v1 bytes',async t=>{
  const f=stage(t),path='Assets/Scripts/Advanced.cs',full=join(f.root,path);
  const files={...unityFiles,files:[{id:'advanced',resourceId:movement,path}]};
  const body=['#nullable enable','namespace Harbor;','public record Packet(string Name);','public struct Vec { public int X, Y; public int Count => X; }',
    'public class Inventory {','  public Inventory() {}','  public void @AddItem(int count) { var local = count; }','  private class Inner { public bool Ready { get; set; } }','  public int Café() => 1;','}'].join('\r\n');
  writeFileSync(full,body);
  const {inventory,index}=await capture(f.root,files);
  const symbols=index.files[0].symbols;
  assert.deepEqual(symbols.map(s=>[s.name,s.kind,s.container,s.exported]),[
    ['Packet','record',null,true],['Vec','struct',null,true],['X','field','Vec',true],['Y','field','Vec',true],['Count','property','Vec',true],
    ['Inventory','class',null,true],['Inventory','constructor','Inventory',true],['AddItem','method','Inventory',true],
    ['Inner','class','Inventory',false],['Ready','property','Inner',true],['Café','method','Inventory',true],
  ]);
  assert.equal(symbols.find(s=>s.name==='AddItem').startLine,7);
  assert.equal(searchSourceNavigation(unity,inventory,index,'Cafe\u0301').matches[0].startLine,9);
  assert.equal(searchSourceNavigation(unity,inventory,index,'local').matched,0);
  for(const invalid of [Buffer.from([0xff]),Buffer.from('class A { void X( }'),Buffer.from('#if UNITY_EDITOR\nclass A {}\n#endif')]){
    writeFileSync(full,invalid);
    const candidate=await captureSourceInventory(unity,f.root,files);
    await assert.rejects(captureSourceNavigation(unity,f.root,candidate),/Cannot index reviewed source/);
  }
  writeFileSync(full,'class Wide { '+Array.from({length:65},(_,i)=>'int F'+i+';').join(' ')+' }');
  const wide=await captureSourceInventory(unity,f.root,files);
  await assert.rejects(captureSourceNavigation(unity,f.root,wide),/Cannot index reviewed source/);
  writeFileSync(full,body+'\n');
  await assert.rejects(captureSourceNavigation(unity,f.root,inventory),/Cannot index reviewed source/);
  writeFileSync(full,body);
  const wrong=structuredClone(index);wrong.files[0].language='typescript';
  assert.throws(()=>searchSourceNavigation(unity,inventory,wrong,'Inventory'));
  writeFileSync(join(f.root,'Assets/Scripts/Mixed.ts'),'class Mixed {}');
  const mixed=await captureSourceInventory(unity,f.root,{...files,files:[...files.files,{id:'mixed',resourceId:movement,path:'Assets/Scripts/Mixed.ts'}]});
  await assert.rejects(captureSourceNavigation(unity,f.root,mixed),/homogeneous C# or TS\/JS/);
  const v1=await capture(f.logic,tsFiles,harbor);
  assert.equal(v1.index.indexVersion,1);assert.equal(v1.index.indexId,'sha256:bd366ddfe0589612f897a1dd3603920223d9b369e0074737f97687359842a65c');
  assert.equal(createHash('sha256').update(JSON.stringify(v1.index,null,2)+'\n').digest('hex'),'e6f0f535b87c8a03dcddf9ead0cce52e6c419904227e19e5e1282545b92ef7b6');
  const tampered=structuredClone(v1.index);tampered.files[0].symbols[0].kind='property';
  const {indexId,...bodyWithoutId}=tampered;tampered.indexId='sha256:'+createHash('sha256').update(JSON.stringify(bodyWithoutId)).digest('hex');
  assert.throws(()=>searchSourceNavigation(harbor,v1.inventory,tampered,'anything'));
  for(const file of tsFiles.files){const path=join(f.logic,file.path);writeFileSync(path,readFileSync(path,'utf8').replace(/\r?\n/g,'\r\n'));}
  const v1Crlf=await capture(f.logic,tsFiles,harbor);
  assert.equal(v1Crlf.index.indexId,'sha256:39cc6b6643c49625f608f0468ff497c1e26f16d8e7dfbe7448d1db4db87a4222');
  assert.notEqual(v1Crlf.inventory.inventoryId,v1.inventory.inventoryId);
});
test('C# and TS modules federate through task scope and static official MCP after source paths disappear',{timeout:30000},async t=>{
  const f=stage(t),cs=await capture(f.root),ts=await capture(f.logic,tsFiles,harbor);
  const selections=[{moduleId:'unity',snapshot:unity},{moduleId:'logic',snapshot:harbor}];
  const plan={workspaceVersion:1,workspace:{id:'unity-and-logic',example:true},
    modules:selections.map(({moduleId,snapshot})=>({id:moduleId,projectId:snapshot.manifest.project.id,snapshotId:snapshot.snapshotId})),
    links:[{consumer:{moduleId:'logic',resourceId:'inventory'},prerequisite:{moduleId:'unity',resourceId:movement}}]};
  const nav=[{moduleId:'unity',...cs},{moduleId:'logic',...ts}];
  const view=createWorkspaceView(plan,selections,nav);
  const args={rootIds:['logic/inventory'],category:'prerequisites',query:'ReadWalkSpeed'};
  const report=view.taskDeclarations(args);
  assert.deepEqual(report.search.rows.map(r=>[r.qualifiedResourceId,r.language,r.relation,r.name]),[['unity/'+movement,'csharp','prerequisite','ReadWalkSpeed']]);
  assert.deepEqual(report.indexBindings.map(r=>r.parserVersion),['5.9.3','csharp-wasm-0.3.1']);
  assert.equal(view.taskDeclarations({rootIds:['logic/inventory'],category:'roots',query:'addItem'}).search.rows[0].language,'typescript');
  const bundle=join(f.dir,'bundle.json');writeFileSync(bundle,serializeWorkspaceBundle(plan,selections,nav));
  const inv=join(f.dir,'unity-inventory.json'),idx=join(f.dir,'unity-index.json');writeFileSync(inv,json(cs.inventory));writeFileSync(idx,json(cs.index));
  rmSync(f.root,{recursive:true,force:true});rmSync(f.logic,{recursive:true,force:true});
  const client=new Client({name:'csharp-navigation-proof',version:'1'});
  try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,'--workspace-bundle',bundle,'--task-scope'],cwd:f.dir}));
    const result=await client.callTool({name:'search_workspace_task_declarations',arguments:args});
    assert.equal(result.isError??false,false);assert.deepEqual(WorkspaceOutputs.search_workspace_task_declarations.parse(result.structuredContent),report);
  }finally{await client.close();}
  const single=new Client({name:'csharp-single-proof',version:'1'});
  try{
    await single.connect(new StdioClientTransport({command:process.execPath,args:[cli,'--manifest',f.manifest,'--source-navigation',inv,idx],cwd:f.dir}));
    const r=await single.callTool({name:'search_source_declarations',arguments:{query:'ReadWalkSpeed'}});
    assert.equal(r.isError??false,false);assert.equal(Outputs.search_source_declarations.parse(r.structuredContent).data.matches[0].language,'csharp');
  }finally{await single.close();}
});


test('incremental C# syntax refresh retains exact full-capture spans and old rows only for unchanged bytes',async t=>{
  const f=stage(t),before=await capture(f.root);
  const file=unityFiles.files[0],other=unityFiles.files[1];
  const path=join(f.root,file.path);writeFileSync(path,'// new line\n'+readFileSync(path,'utf8'));
  const current=await capture(f.root),refreshed=await refreshSourceNavigation(unity,before.inventory,before.index,unity,f.root,current.inventory);
  assert.deepEqual(refreshed.index,current.index);
  assert.deepEqual(refreshed.report.parsedFileIds,[file.id]);assert.deepEqual(refreshed.report.reusedFileIds,[other.id]);
  assert.equal(refreshed.index.indexVersion,2);
  const method=searchSourceNavigation(unity,current.inventory,refreshed.index,'Movement.ReadWalkSpeed').matches[0];
  assert.equal(method.startLine,8);assert.equal(method.endLine,11);
  await assert.rejects(()=>refreshSourceNavigation(unity,before.inventory,before.index,unity,f.root,before.inventory));
});

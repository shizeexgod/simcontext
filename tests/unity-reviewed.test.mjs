import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseUnityExport, analyzeGraph, analyzeImpact, compareSnapshots, parseManifest, Outputs} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const fixture=fileURLToPath(new URL('../examples/unity-reviewed/',import.meta.url));
const reviewed=JSON.parse(readFileSync(join(fixture,'reviewed-export.json'),'utf8'));
const bytes=value=>Buffer.from(JSON.stringify(value),'utf8');
const id=n=>'unity-'+reviewed.assets[n].guid;

test('reviewed Unity-format fixture maps serialized GUID references and produces stable navigation and impact',()=>{
  // A known-answer check on the authored fixture, not a general YAML parser or engine test.
  for(const asset of reviewed.assets){
    assert.match(readFileSync(join(fixture,asset.path+'.meta'),'utf8'),new RegExp('^guid: '+asset.guid+'$','m'));
    const file=readFileSync(join(fixture,asset.path),'utf8');
    assert.deepEqual([...new Set([...file.matchAll(/guid: ([a-f0-9]{32})/g)].map(m=>m[1]))].sort(),[...asset.directDependencies].sort());
  }
  const manifest=parseUnityExport(bytes(reviewed));
  assert.equal(manifest.project.example,true);
  const graph=analyzeGraph(manifest.resources);
  assert.equal(graph.valid,true);
  assert.equal(graph.loadOrder.length,5);
  for(const scene of [id(0),id(4)]) for(const prerequisite of [id(1),id(2),id(3)]) assert.ok(graph.loadOrder.indexOf(prerequisite)<graph.loadOrder.indexOf(scene));
  assert.deepEqual(analyzeImpact(manifest.resources,id(3)).allAffected,[id(0),id(1),id(4)]);
  assert.equal(manifest.resources.find(r=>r.id===id(3)).description,'Unity script: Assets/Scripts/Movement.cs');
  const renamed=structuredClone(reviewed);
  renamed.assets[3].path='Assets/Scripts/Locomotion.cs';
  renamed.assets.reverse();
  const after=parseUnityExport(bytes(renamed));
  const diff=compareSnapshots(parseManifest(bytes(manifest)),parseManifest(bytes(after)));
  assert.equal(after.resources.find(r=>r.id===id(3)).description,'Unity script: Assets/Scripts/Locomotion.cs');
  assert.deepEqual(analyzeImpact(after.resources,id(3)).allAffected,[id(0),id(1),id(4)]);
  assert.equal(diff.resources.added.length,0);
  assert.equal(diff.resources.removed.length,0);
  assert.deepEqual(diff.resources.modified,[{id:id(3),fields:['description'],addedDependencies:[],removedDependencies:[]}]);
});

test('reviewed import refuses excess assets/dependencies and invalid identity/path, retains absent GUIDs',()=>{
  for(const mutate of [
    x=>x.assets.push(...Array.from({length:29},(_,i)=>({...x.assets[0],guid:(i+100).toString(16).padStart(32,'0'),path:'Assets/generated'+i+'.unity'}))),
    x=>x.assets[0].directDependencies=Array.from({length:11},(_,i)=>(i+100).toString(16).padStart(32,'0')),
    x=>x.assets[1].guid=x.assets[0].guid,
    x=>x.assets[0].guid='00000000000000000000000000000000',
    x=>x.assets[1].path=x.assets[0].path,
    x=>x.assets[1].path='Assets/../private.txt',
    x=>x.assets[1].path='/absolute/metadata',
    x=>x.assets[1].source='not allowed',
    x=>x.assets[0].directDependencies.push(x.assets[0].directDependencies[0]),
  ]){
    const changed=structuredClone(reviewed);mutate(changed);
    assert.throws(()=>parseUnityExport(bytes(changed)));
  }
  const incomplete=structuredClone(reviewed);
  incomplete.assets=incomplete.assets.filter(asset=>asset.guid!==reviewed.assets[3].guid);incomplete.documentation=[];
  const graph=analyzeGraph(parseUnityExport(bytes(incomplete)).resources);
  assert.equal(graph.valid,false);
  assert.ok(graph.missing.some(edge=>edge.dependencyId===id(3)));
});

test('CLI imported metadata is sufficient for official MCP navigation from outside fixture directory', {timeout:30000},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-unity-review-'));
  const client=new Client({name:'unity-reviewed-fixture-client',version:'1.0.0'});
  try{
    const source=join(dir,'reviewed.json');
    writeFileSync(source,bytes(reviewed));
    const rawBefore=readFileSync(source);
    const invoke=()=>spawnSync(process.execPath,[cli,'--import-unity',source],{cwd:dir,encoding:'utf8',timeout:10000});
    const result=invoke();
    assert.equal(result.status,0,result.stderr);
    assert.deepEqual(readdirSync(dir),['reviewed.json']);
    const out=join(dir,'manifest.json');writeFileSync(out,result.stdout);
    await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,'--manifest',out],cwd:dir}));
    const resource=Outputs.inspect_resource.parse((await client.callTool({name:'inspect_resource',arguments:{resourceId:id(3)}})).structuredContent);
    assert.equal(resource.data.description,'Unity script: Assets/Scripts/Movement.cs');
    assert.equal(resource.example,true);
    assert.equal(resource.source,'local-manifest');
    const relevant=Outputs.get_adaptive_context.parse((await client.callTool({name:'get_adaptive_context',arguments:{query:'Movement.cs',maxResources:2,maxDocs:1,maxBytes:2048}})).structuredContent);
    assert.ok(relevant.data.selectedResources.includes(id(3)));
    assert.equal(relevant.data.selectedDocs[0]?.id,id(3));
    assert.deepEqual(readFileSync(source),rawBefore);
    assert.deepEqual(readdirSync(dir).sort(),['manifest.json','reviewed.json']);
    const broken=structuredClone(reviewed);broken.assets=broken.assets.filter(asset=>asset.guid!==reviewed.assets[3].guid);broken.documentation=[];
    writeFileSync(source,bytes(broken));
    const failure=invoke(); assert.equal(failure.status,2,failure.stderr); assert.equal(analyzeGraph(JSON.parse(failure.stdout).resources).valid,false);
    writeFileSync(source,'{}');const malformed=invoke();assert.equal(malformed.status,1);assert.equal(malformed.stdout,'');
  }finally{await client.close();rmSync(dir,{recursive:true,force:true});}
});

test('maximal bounded Unity graph reports all 320 missing edges through MCP', {timeout:30000}, async()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-unity-max-'));
  const client=new Client({name:'unity-max-graph-client',version:'1.0.0'});
  try {
    const selected=structuredClone(reviewed);
    selected.documentation=[];
    selected.assets=Array.from({length:32},(_,i)=>({
      guid:(i+1).toString(16).padStart(32,'0'),type:'asset',path:'Assets/Selected'+i+'.asset',
      directDependencies:Array.from({length:10},(_,j)=>(100+i*10+j).toString(16).padStart(32,'0')),
    }));
    const manifest=parseUnityExport(bytes(selected));
    const path=join(dir,'manifest.json');writeFileSync(path,bytes(manifest));
    await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,'--manifest',path],cwd:dir}));
    const response=await client.callTool({name:'analyze_resource_graph',arguments:{}});
    assert.equal(response.isError??false,false);
    const graph=Outputs.analyze_resource_graph.parse(response.structuredContent);
    assert.equal(graph.data.valid,false);
    assert.equal(graph.data.missing.length,320);
    assert.equal(graph.data.blocked.length,32);
    assert.deepEqual(graph.data,analyzeGraph(manifest.resources));
    assert.ok(Buffer.byteLength(JSON.stringify(graph),'utf8')<=65536);
  }finally{await client.close();rmSync(dir,{recursive:true,force:true});}
});

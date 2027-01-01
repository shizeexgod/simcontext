import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseUnrealExport,unrealPackageResourceId,analyzeGraph,analyzeImpact,parseManifest,compareSnapshots,Outputs} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const fixture=fileURLToPath(new URL('../examples/unreal-reviewed/',import.meta.url));
const reviewed=JSON.parse(readFileSync(join(fixture,'reviewed-export.json'),'utf8'));
const bytes=x=>Buffer.from(JSON.stringify(x));
const id=name=>unrealPackageResourceId('/Game/Arena/'+name);

test('synthetic Unreal reviewed package graph distinguishes hard, soft, external and omitted references',()=>{
  const {manifest,evidence}=parseUnrealExport(bytes(reviewed));
  assert.equal(evidence.verifiedEditor,false);assert.equal(evidence.verifiedLive,false);assert.equal(evidence.completeEngineGraph,false);
  assert.equal(evidence.selectedPackages,4);assert.equal(evidence.references.length,6);
  assert.deepEqual(evidence.references.filter(r=>r.status==='outside-game-scope').map(r=>r.target).sort(),['/Engine/EngineMaterials/DefaultMaterial','/Script/Engine']);
  assert.deepEqual(evidence.references.filter(r=>r.kind==='soft-package'),[{source:'/Game/Arena/Map',target:'/Game/Arena/OptionalDecor',kind:'soft-package',status:'omitted-game-package'}]);
  assert.equal(analyzeGraph(manifest.resources).valid,true);
  assert.deepEqual(analyzeImpact(manifest.resources,id('Rules')).allAffected,[id('Map'),id('Controller')].sort());
  assert.deepEqual(analyzeImpact(manifest.resources,id('Decoy')).allAffected,[]);
  assert.equal(manifest.resources.find(r=>r.id===id('Rules')).kind,'configuration');
  assert.equal(id('RULES'),id('Rules'));
  const reorder=structuredClone(reviewed);reorder.packages.reverse();reorder.packages.forEach(p=>p.hardPackageReferences.reverse());
  assert.deepEqual(parseUnrealExport(bytes(reorder)),{manifest,evidence});
  const partial=structuredClone(reviewed);partial.packages=partial.packages.filter(p=>!p.packageName.endsWith('/Rules'));partial.documentation=[];
  const incomplete=parseUnrealExport(bytes(partial));assert.equal(analyzeGraph(incomplete.manifest.resources).valid,false);
  assert.deepEqual(incomplete.evidence.references.filter(r=>r.status==='omitted-game-package'&&r.kind==='hard-package').map(r=>r.target),['/Game/Arena/Rules','/Game/Arena/Rules']);
  const renamed=structuredClone(reviewed);renamed.packages[3].packageName='/Game/Arena/NewDecoy';
  const diff=compareSnapshots(parseManifest(bytes(manifest)),parseManifest(bytes(parseUnrealExport(bytes(renamed)).manifest)));
  assert.equal(diff.resources.added.length,1);assert.equal(diff.resources.removed.length,1);assert.equal(diff.resources.modified.length,0);
});

test('reviewed Unreal input rejects noncanonical package identity, aliases, unbounded data and raw bodies',()=>{
  for(const mutate of [
    x=>x.packages[1].packageName='/GAME/ARENA/MAP',
    x=>x.packages[1].packageName='/Game/../Secret',
    x=>x.packages[1].packageName='/Engine/Hidden',
    x=>x.packages[1].packageName='C:/Assets/Map',
    x=>x.packages[1].packageName='/Game/Map.Map',
    x=>x.packages[0].hardPackageReferences.push('/game/arena/rules'),
    x=>x.packages[0].softPackageReferences.push('/Game/../../Secret'),
    x=>x.packages[0].hardPackageReferences=Array.from({length:11},(_,i)=>'/Game/P'+i),
    x=>x.packages[0].softPackageReferences=Array.from({length:33},(_,i)=>'/Game/P'+i),
    x=>x.packages[0].sourceBody='not permitted',
    x=>x.documentation[0].packageName='/Game/Other',
    x=>x.engineVersion='not verified',
  ]){const next=structuredClone(reviewed);mutate(next);assert.throws(()=>parseUnrealExport(bytes(next)));}
  const lower=structuredClone(reviewed);lower.packages[0].hardPackageReferences[0]='/game/ARENA/rules';
  assert.equal(analyzeGraph(parseUnrealExport(bytes(lower)).manifest.resources).valid,true);
});

test('reviewed Unreal CLI round-trips into actual MCP without an engine or asset files',{timeout:30000},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-unreal-review-')),file=join(dir,'reviewed.json'),manifestPath=join(dir,'manifest.json');
  const c=new Client({name:'unreal-synthetic-metadata-test',version:'1.0.0'});
  try{
    writeFileSync(file,bytes(reviewed));
    const run=flag=>spawnSync(process.execPath,[cli,flag,file],{cwd:dir,encoding:'utf8',timeout:10000});
    const r=run('--import-unreal');assert.equal(r.status,0,r.stderr);assert.deepEqual(readdirSync(dir),['reviewed.json']);
    writeFileSync(manifestPath,r.stdout);
    const check=run('--check-unreal-export');assert.equal(check.status,0,check.stderr);assert.equal(JSON.parse(check.stdout).evidence.verifiedEditor,false);
    await c.connect(new StdioClientTransport({command:process.execPath,args:[cli,'--manifest',manifestPath],cwd:dir}));
    const relevant=Outputs.get_adaptive_context.parse((await c.callTool({name:'get_adaptive_context',arguments:{query:'admission rules',maxResources:2,maxDocs:1,maxBytes:2048}})).structuredContent);
    assert.ok(relevant.data.selectedResources.includes(id('Rules')));
    const impact=Outputs.analyze_impact.parse((await c.callTool({name:'analyze_impact',arguments:{resourceId:id('Rules')}})).structuredContent);
    assert.deepEqual(impact.data.allAffected,[id('Map'),id('Controller')].sort());
    assert.deepEqual(readFileSync(file),bytes(reviewed));
    const partial=structuredClone(reviewed);partial.packages=partial.packages.filter(p=>!p.packageName.endsWith('/Rules'));partial.documentation=[];
    writeFileSync(file,bytes(partial));assert.equal(run('--import-unreal').status,2);assert.equal(run('--check-unreal-export').status,2);
    writeFileSync(file,'{}');const bad=run('--import-unreal');assert.equal(bad.status,1);assert.equal(bad.stdout,'');
  }finally{await c.close();rmSync(dir,{recursive:true,force:true});}
});

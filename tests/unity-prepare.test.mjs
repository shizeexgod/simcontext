import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {cpSync,mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync,realpathSync,readdirSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createUnitySourceSelection,prepareUnityContext,parseManifest,searchSourceNavigation} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const fixture=fileURLToPath(new URL('../examples/unity-reviewed/',import.meta.url));
const bytes=readFileSync(join(fixture,'reviewed-export.json'));
const json=p=>JSON.parse(readFileSync(p,'utf8'));
function setup(){
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-unity-prepare-')));
  const root=join(dir,'project');cpSync(fixture,root,{recursive:true});
  return {dir,root};
}
test('one explicit reviewed selection prepares manifest, C# inventory and index for standalone search',async()=>{
  const {dir,root}=setup(),out=join(dir,'context');
  try{
    const derived=createUnitySourceSelection(bytes);assert.equal(derived.sourceFiles.files.length,2);
    assert.equal(derived.sourceFiles.snapshotId,derived.snapshot.snapshotId);
    const reversed=JSON.parse(bytes);reversed.assets.reverse();assert.deepEqual(createUnitySourceSelection(Buffer.from(JSON.stringify(reversed))),derived);
    const report=await prepareUnityContext(root,bytes,out);
    assert.equal(report.graphValid,true);assert.equal(report.verifiedEditor,false);assert.equal(report.indexedScripts,2);
    assert.deepEqual(readdirSync(out).sort(),['index.json','inventory.json','manifest.json','source-files.json']);
    const manifest=parseManifest(readFileSync(join(out,'manifest.json'))),inventory=json(join(out,'inventory.json')),index=json(join(out,'index.json'));
    assert.equal(manifest.snapshotId,report.snapshotId);assert.equal(inventory.inventoryId,report.inventoryId);assert.equal(index.indexId,report.indexId);
    assert.deepEqual(json(join(out,'source-files.json')),derived.sourceFiles);
    const result=searchSourceNavigation(manifest,inventory,index,'Movement.ReadWalkSpeed');
    assert.deepEqual(result.matches.map(r=>[r.path,r.startLine,r.endLine]),[['Assets/Scripts/Movement.cs',7,10]]);
    assert.ok(!readFileSync(join(out,'index.json'),'utf8').includes('return walkSpeed'));
    rmSync(join(root,'Assets'),{recursive:true,force:true});
    assert.deepEqual(searchSourceNavigation(manifest,inventory,index,'Movement.ReadWalkSpeed'),result);
    await assert.rejects(prepareUnityContext(root,bytes,join(dir,'missing')));assert.equal(existsSync(join(dir,'missing')),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('actual CLI preserves intentionally missing graph edges, refuses overwrite and invalid selections',{timeout:30000},()=>{
  const {dir,root}=setup(),out=join(dir,'context'),file=join(dir,'reviewed.json');
  const run=destination=>spawnSync(process.execPath,[cli,'--prepare-unity-context',root,file,destination],{cwd:dir,encoding:'utf8',timeout:10000});
  try{
    const partial=JSON.parse(bytes);partial.assets=partial.assets.filter(a=>a.type==='scene'||a.path.endsWith('Movement.cs'));partial.documentation=partial.documentation.filter(d=>partial.assets.some(a=>a.guid===d.assetGuid));
    writeFileSync(file,JSON.stringify(partial));
    const made=run(out);assert.equal(made.status,2,made.stderr);assert.equal(JSON.parse(made.stdout).graphValid,false);
    assert.equal(JSON.parse(made.stdout).indexedScripts,1);assert.ok(existsSync(join(out,'index.json')));
    const index=readFileSync(join(out,'index.json'),'utf8');assert.equal(run(out).status,1);assert.equal(readFileSync(join(out,'index.json'),'utf8'),index);
    const empty=join(dir,'empty');mkdirSync(empty);assert.equal(run(empty).status,1);assert.deepEqual(readdirSync(empty),[]);
    const noScripts=structuredClone(partial);noScripts.assets=noScripts.assets.filter(a=>a.type!=='script');noScripts.documentation=[];
    writeFileSync(file,JSON.stringify(noScripts));const invalid=join(dir,'invalid');assert.equal(run(invalid).status,1);assert.equal(existsSync(invalid),false);
    const wrong=structuredClone(partial);wrong.assets.find(a=>a.type==='script').path='Assets/Scripts/Movement.js';
    writeFileSync(file,JSON.stringify(wrong));assert.equal(run(invalid).status,1);assert.equal(existsSync(invalid),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('portable C# index of independent Mirror prefab script is usable without its source',()=>{
  const root=join(fixture,'mirror-basic-context');
  const manifest=parseManifest(readFileSync(join(root,'manifest.json'))),inventory=json(join(root,'inventory.json')),index=json(join(root,'index.json'));
  const result=searchSourceNavigation(manifest,inventory,index,'OnStartClient');
  assert.equal(result.indexId,'sha256:f61636603408db62a0598126769ab2b65d0f59c1119d69b90d05a7a003935784');
  assert.deepEqual(result.matches.map(r=>[r.container,r.name,r.startLine,r.endLine,r.exported]),[['Player','OnStartClient',124,139,true]]);
  assert.equal(index.files[0].symbols.length,19);assert.equal(result.verifiedLive,false);
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {cpSync,mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync,realpathSync,renameSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureUnityTextExport,parseUnityExport} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const fixture=fileURLToPath(new URL('../examples/unity-reviewed/',import.meta.url));
const read=p=>JSON.parse(readFileSync(join(fixture,p),'utf8'));
const selection=read('text-selection.json'),reviewed=read('reviewed-export.json');
const sorted=assets=>[...assets].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
function setup(){
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-unity-text-')));
  const root=join(dir,'project');cpSync(fixture,root,{recursive:true});
  return {dir,root};
}
test('selected original Unity-format text and adjacent metas reproduce all five reviewed asset references',async()=>{
  const {dir,root}=setup();
  try{
    const result=await captureUnityTextExport(root,selection);
    assert.equal(result.verifiedEditor,false);assert.equal(result.evidence,'selected-unity-text-serialization-only');assert.equal(result.selectedAssets,5);
    assert.equal(result.declaredReferences,5);assert.equal(result.graphValid,true);assert.equal(result.missingReferences,0);
    assert.deepEqual(result.candidate.assets,sorted(reviewed.assets));assert.deepEqual(result.candidate.documentation,[]);
    const manifest=parseUnityExport(Buffer.from(JSON.stringify(result.candidate)));
    assert.equal(manifest.resources.length,5);assert.ok(!JSON.stringify(result).includes('m_GameObject'));
    // Real changed path, same meta GUID. Preserve the reference identity.
    const old='Assets/Scripts/Movement.cs',next='Assets/Scripts/MovementRenamed.cs';
    renameSync(join(root,old),join(root,next));renameSync(join(root,old+'.meta'),join(root,next+'.meta'));
    const renamed={...selection,assets:selection.assets.map(p=>p===old?next:p)};
    const changed=await captureUnityTextExport(root,renamed);
    const moved=changed.candidate.assets.find(a=>a.path===next);
    assert.equal(moved.guid,reviewed.assets.find(a=>a.path===old).guid);assert.equal(changed.declaredReferences,5);
    assert.deepEqual(changed.candidate.assets.find(a=>a.type==='prefab').directDependencies,result.candidate.assets.find(a=>a.type==='prefab').directDependencies);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('text parsing ignores quoted or block scalar lookalikes, preserves unknown external GUIDs and rejects ambiguous input',async()=>{
  const {dir,root}=setup();
  try{
    const scene=join(root,'Assets/Scenes/Arena.unity'),original=readFileSync(scene,'utf8').replace(/\r\n/g,'\n');
    const fake='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    writeFileSync(scene,(original+'  quoted: "{fileID: 17, guid: '+fake+', type: 3}"\n  literal: |\n    ref: {fileID: 17, guid: '+fake+', type: 3}\n').replace(/\n/g,'\r\n'));
    assert.deepEqual((await captureUnityTextExport(root,selection)).candidate.assets,sorted(reviewed.assets));
    writeFileSync(scene,original+'  newRef: {fileID: 17, guid: '+fake+',\n    type: 3}\n');
    const missing=await captureUnityTextExport(root,selection);assert.equal(missing.graphValid,false);assert.equal(missing.missingReferences,1);
    assert.ok(missing.candidate.assets.find(a=>a.path.endsWith('Arena.unity')).directDependencies.includes(fake));
    for(const bad of [
      original+'  invalid: {fileID: 17, guid: '+fake+'}\n',
      original+'  invalid: &alias {fileID: 17, guid: '+fake+', type: 3}\n  alias: *alias\n',
      original+'  invalid: {fileID: 17, guid: 00000000000000000000000000000000, type: 3}\n',
      original+'  invalid: {{bad}\n',
      '\u0000binary',
    ]){writeFileSync(scene,bad);await assert.rejects(captureUnityTextExport(root,selection));}
    writeFileSync(scene,original);
    // Case-folded aliases and traversal refuse before source selection.
    await assert.rejects(captureUnityTextExport(root,{...selection,assets:[...selection.assets,'Assets/Scenes/arena.unity']}));
    await assert.rejects(captureUnityTextExport(root,{...selection,assets:['Assets/../escape.unity']}));
    const meta=join(root,'Assets/Scripts/Movement.cs.meta'),metaText=readFileSync(meta,'utf8');
    writeFileSync(meta,readFileSync(join(root,'Assets/Scripts/ArenaSpawner.cs.meta')));
    await assert.rejects(captureUnityTextExport(root,selection));
    writeFileSync(meta,metaText);rmSync(meta);
    await assert.rejects(captureUnityTextExport(root,selection));
    writeFileSync(meta,metaText);
    const scenes=join(root,'Assets/Scenes'),moved=join(dir,'moved-scenes');
    renameSync(scenes,moved);symlinkSync(moved,scenes,process.platform==='win32'?'junction':'dir');
    await assert.rejects(captureUnityTextExport(root,selection));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('standalone CLI writes new reviewed candidate and returns 2 for incomplete selected graph, never overwrites',{timeout:30000},()=>{
  const {dir,root}=setup(),out=join(dir,'candidate.json'),input=join(dir,'selection.json');
  const invoke=()=>spawnSync(process.execPath,[cli,'--capture-unity-text',root,input,out],{cwd:dir,encoding:'utf8',timeout:10000});
  try{
    writeFileSync(input,JSON.stringify(selection));const done=invoke();assert.equal(done.status,0,done.stderr);
    assert.deepEqual(JSON.parse(readFileSync(out,'utf8')).assets,sorted(reviewed.assets));const saved=readFileSync(out,'utf8');
    assert.equal(invoke().status,1);assert.equal(readFileSync(out,'utf8'),saved);
    rmSync(out);writeFileSync(input,JSON.stringify({...selection,assets:['Assets/Scenes/Arena.unity']}));
    const partial=invoke();assert.equal(partial.status,2,partial.stderr);assert.equal(JSON.parse(partial.stdout).missingReferences,2);
    rmSync(out);writeFileSync(input,JSON.stringify({...selection,assets:['Assets/Scenes/Missing.unity']}));
    const bad=invoke();assert.equal(bad.status,1);assert.equal(bad.stdout,'');assert.equal(existsSync(out),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('portable independently collected Mirror metadata retains the missing dependency evidence without upstream code',()=>{
  const candidate=read('mirror-basic-candidate.json'),provenance=read('mirror-basic-provenance.json');
  const manifest=parseUnityExport(Buffer.from(JSON.stringify(candidate)));
  assert.equal(provenance.commit,'ff17fbdad17dd9229a9fb1e1ffd7ee58ce33e1f8');
  assert.equal(manifest.resources.length,2);
  const prefab=candidate.assets.find(a=>a.type==='prefab');
  assert.equal(prefab.directDependencies.length,3);
  const known=new Set(candidate.assets.map(a=>a.guid));
  assert.deepEqual(prefab.directDependencies.filter(d=>!known.has(d)),['22f1fa3a0aff72b46a371f667bb4fb30','9b91ecbcc199f4492b9a91e820070131']);
});

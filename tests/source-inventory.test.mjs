import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {copyFileSync,linkSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {realpath} from 'node:fs/promises';
import {basename,dirname,join,resolve,parse as parsePath} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,parseUnityExport,captureSourceInventory,checkSourceInventory,parseSourceInventoryJson} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const fixture=fileURLToPath(new URL('../examples/unity-reviewed/',import.meta.url));
const reviewed=JSON.parse(readFileSync(join(fixture,'source-files.json'),'utf8'));
const contextBytes=Buffer.from(JSON.stringify(parseUnityExport(readFileSync(join(fixture,'reviewed-export.json')))));
const snapshot=parseManifest(contextBytes);
const bytes=v=>Buffer.from(JSON.stringify(v));
const movement=reviewed.files.find(f=>f.id==='movement-script'), spawner=reviewed.files.find(f=>f.id==='arena-spawner-script');
const entry=(inventory,id)=>inventory.files.find(f=>f.id===id);
const clone=structuredClone;
function staging(){
  // Match the native async realpath used by the inventory (not the legacy sync path walker).
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-source-inventory-')));
  const rootPath=join(dir,'reviewed root Việt');mkdirSync(rootPath);
  const root=realpathSync.native(rootPath);
  for(const file of reviewed.files){
    const path=join(root,file.path);mkdirSync(dirname(path),{recursive:true});copyFileSync(join(fixture,file.path),path);
  }
  return {dir,root,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
function assertSafeError(error,root){
  assert.ok(!String(error).includes(root));
  assert.ok(!String(error).includes('ReadWalkSpeed'));
  return true;
}

test('source fingerprints are deterministic and detect a real C# method-body edit under identical Unity metadata',async()=>{
  const f=staging();
  try{
    assert.ok(await realpath(f.root)===resolve(f.root),'Native fixture root must agree with async canonicalization.');
    const baseline=await captureSourceInventory(snapshot,f.root,reviewed);
    assert.equal(baseline.complete,true);
    assert.match(baseline.inventoryId,/^sha256:[a-f0-9]{64}$/);
    const reversed=clone(reviewed);reversed.files.reverse();
    assert.deepEqual(await captureSourceInventory(snapshot,f.root,reversed),baseline);
    const original=readFileSync(join(f.root,movement.path),'utf8');
    assert.ok(original.includes('return walkSpeed;'));
    assert.equal(entry(baseline,movement.id).digest,'sha256:'+createHash('sha256').update(Buffer.from(original)).digest('hex'));
    assert.equal(entry(baseline,movement.id).bytes,Buffer.byteLength(original));
    assert.equal((await checkSourceInventory(snapshot,f.root,reviewed,baseline)).allUnchanged,true);
    const changedMetadata=clone(snapshot.manifest);changedMetadata.project.sdkVersion='updated-metadata';
    const metadataOnly=await checkSourceInventory(parseManifest(bytes(changedMetadata)),f.root,reviewed,baseline);
    assert.equal(metadataOnly.metadataSnapshotChanged,true);
    assert.equal(metadataOnly.allUnchanged,true);
    const edited=original.replace('return walkSpeed;','return walkSpeed * 2f;');
    writeFileSync(join(f.root,movement.path),edited);
    const sameMetadata=parseManifest(contextBytes);
    assert.equal(sameMetadata.snapshotId,snapshot.snapshotId);
    const report=await checkSourceInventory(sameMetadata,f.root,reviewed,baseline);
    assert.equal(report.allUnchanged,false);
    assert.equal(report.metadataSnapshotChanged,false);
    assert.equal(entry(report,movement.id).status,'changed');
    assert.deepEqual(entry(report,movement.id).changedFields,['content']);
    assert.equal(entry(report,spawner.id).status,'unchanged');
    assert.deepEqual(report.affectedResourceIds,[movement.resourceId]);
    assert.equal(entry(report,movement.id).after.digest,'sha256:'+createHash('sha256').update(Buffer.from(edited)).digest('hex'));
    const serialized=JSON.stringify(report);
    assert.ok(!serialized.includes(f.root));
    assert.ok(!serialized.includes('ReadWalkSpeed'));
    assert.ok(!serialized.includes('return walkSpeed'));
  }finally{f.cleanup();}
});

test('explicit stable file ID tracks move, changed move, remapping, removed review and missing without scanning',async()=>{
  const f=staging();
  try{
    const saved=await captureSourceInventory(snapshot,f.root,reviewed);
    const moved=clone(reviewed);
    const path='Assets/Scripts/Locomotion.cs';
    renameSync(join(f.root,movement.path),join(f.root,path));
    const missingOld=await checkSourceInventory(snapshot,f.root,reviewed,saved);
    assert.equal(entry(missingOld,movement.id).status,'missing');
    moved.files.find(x=>x.id===movement.id).path=path;
    const relocated=await checkSourceInventory(snapshot,f.root,moved,saved);
    assert.equal(entry(relocated,movement.id).status,'moved');
    assert.deepEqual(entry(relocated,movement.id).changedFields,['path']);
    assert.equal(entry(relocated,movement.id).before.digest,entry(relocated,movement.id).after.digest);
    writeFileSync(join(f.root,path),'// authored changed fixture\n');
    const changedMove=await checkSourceInventory(snapshot,f.root,moved,saved);
    assert.equal(entry(changedMove,movement.id).status,'moved-and-changed');
    assert.deepEqual(entry(changedMove,movement.id).changedFields,['path','content']);
    const reselected=clone(moved);
    reselected.files=reselected.files.filter(x=>x.id!==spawner.id);
    reselected.files.push({id:'new-id',resourceId:spawner.resourceId,path:spawner.path});
    const map=await checkSourceInventory(snapshot,f.root,reselected,saved);
    assert.equal(entry(map,spawner.id).status,'removed');
    assert.equal(entry(map,'new-id').status,'added');
    const remap=clone(moved);
    remap.files.find(x=>x.id===spawner.id).resourceId=movement.resourceId;
    const remapped=await checkSourceInventory(snapshot,f.root,remap,saved);
    assert.deepEqual(entry(remapped,spawner.id).changedFields,['resourceId']);
    rmSync(join(f.root,path));
    const missing=await captureSourceInventory(snapshot,f.root,moved);
    assert.equal(missing.complete,false);
    assert.equal(entry(missing,movement.id).state,'missing');
    assert.equal(entry(missing,movement.id).digest,null);
    assert.equal((await checkSourceInventory(snapshot,f.root,moved,saved)).allUnchanged,false);
    await assert.rejects(()=>checkSourceInventory(snapshot,f.root,moved,missing));
  }finally{f.cleanup();}
});

test('source inventory rejects noncanonical/duplicate/oversized scopes and invalid baseline identity safely',async()=>{
  const f=staging();
  try{
    const saved=await captureSourceInventory(snapshot,f.root,reviewed);
    for(const path of ['../outside.cs','Assets/../Movement.cs','/absolute.cs','C:/drive.cs','Assets\\Scripts\\Movement.cs','Assets/Scripts/stream.cs:other','Assets/Scripts/CON.cs','Assets/Scripts/COM¹.cs','Assets/Scripts/dot.','Assets/Scripts']){
      const bad=clone(reviewed);bad.files[0].path=path;
      await assert.rejects(()=>captureSourceInventory(snapshot,f.root,bad),e=>assertSafeError(e,f.root));
    }
    for(const files of [
      [{...movement},{...movement,id:'duplicate-path',path:movement.path.toLowerCase()}],
      [{...movement,path:'Assets/Café.cs'},{...spawner,path:'Assets/Cafe\u0301.cs'}],
      [{...movement},{...spawner,id:movement.id}],
      Array.from({length:65},(_,i)=>({...movement,id:'file-'+i,path:'Assets/file-'+i+'.cs'})),
      [{...movement,resourceId:'unknown-resource'}],
    ]) await assert.rejects(()=>captureSourceInventory(snapshot,f.root,{...reviewed,files}));
    const wrong=clone(reviewed);wrong.project.id='another';
    await assert.rejects(()=>captureSourceInventory(snapshot,f.root,wrong));
    await assert.rejects(()=>captureSourceInventory(snapshot,'',reviewed));
    await assert.rejects(()=>captureSourceInventory(snapshot,parsePath(f.root).root,reviewed));
    const pinned={...reviewed,snapshotId:'sha256:'+'0'.repeat(64)};
    await assert.rejects(()=>captureSourceInventory(snapshot,f.root,pinned));
    const bad=clone(saved);bad.files[0].digest='sha256:'+'0'.repeat(64);
    await assert.rejects(()=>checkSourceInventory(snapshot,f.root,reviewed,bad));
    const aliasBaseline=clone(saved);aliasBaseline.files[1].path=aliasBaseline.files[0].path;
    await assert.rejects(()=>checkSourceInventory(snapshot,f.root,reviewed,aliasBaseline));
    assert.throws(()=>parseSourceInventoryJson(new Uint8Array([0xff])));
    assert.throws(()=>parseSourceInventoryJson(new Uint8Array(256*1024+1)));
    const tooLarge=join(f.root,'large.cs');writeFileSync(tooLarge,Buffer.alloc(1024*1024+1));
    await assert.rejects(()=>captureSourceInventory(snapshot,f.root,{...reviewed,files:[{...movement,path:'large.cs'}]}));
    const aggregate=[];
    for(let i=0;i<9;i++){
      const path='bounded-'+i+'.cs';writeFileSync(join(f.root,path),Buffer.alloc(1024*1024));
      aggregate.push({...movement,id:'bounded-'+i,path});
    }
    await assert.rejects(()=>captureSourceInventory(snapshot,f.root,{...reviewed,files:aggregate}));
  }finally{f.cleanup();}
});

test('local inventory refuses junction/symlink paths, aliased root and hardlinked files',async()=>{
  const f=staging();
  try{
    const outside=join(f.dir,'outside-controlled');mkdirSync(outside);
    writeFileSync(join(outside,'Outside.cs'),'// independent controlled fixture only\n');
    const linkedDir=join(f.root,'Link');
    symlinkSync(outside,linkedDir,process.platform==='win32'?'junction':'dir');
    await assert.rejects(()=>captureSourceInventory(snapshot,f.root,{...reviewed,files:[{...movement,path:'Link/Outside.cs'}]}),e=>assertSafeError(e,f.root));
    const aliasRoot=join(f.dir,'root-alias');symlinkSync(f.root,aliasRoot,process.platform==='win32'?'junction':'dir');
    await assert.rejects(()=>captureSourceInventory(snapshot,aliasRoot,reviewed));
    const hard=join(f.root,'Hard.cs');
    linkSync(join(outside,'Outside.cs'),hard);
    await assert.rejects(()=>captureSourceInventory(snapshot,f.root,{...reviewed,files:[{...movement,path:'Hard.cs'}]}));
    // File symlink creation can require extra privileges on Windows; directory junction above is always tested.
    const link=join(f.root,'Link.cs');
    let created=false;
    try{symlinkSync(join(outside,'Outside.cs'),link,'file');created=true;}
    catch(error){if(process.platform!=='win32'||!['EPERM','EACCES'].includes(error.code)) throw error;}
    if(created) await assert.rejects(()=>captureSourceInventory(snapshot,f.root,{...reviewed,files:[{...movement,path:'Link.cs'}]}));
  }finally{f.cleanup();}
});

test('CLI source capture and check reports/exit codes stay local, read-only and do not emit absolute paths',()=>{
  const f=staging();
  const run=args=>spawnSync(process.execPath,[cli,...args],{cwd:f.dir,encoding:'utf8',timeout:15000});
  try{
    const manifest=join(f.dir,'context.json'),list=join(f.dir,'files.json'),artifact=join(f.dir,'inventory.json');
    writeFileSync(manifest,contextBytes);writeFileSync(list,bytes(reviewed));
    const capture=run(['--capture-source',manifest,f.root,list]);
    assert.equal(capture.status,0,capture.stderr);
    assert.ok(!capture.stdout.includes(f.root));
    writeFileSync(artifact,capture.stdout);
    const prior=readFileSync(artifact), priorManifest=readFileSync(manifest),priorList=readFileSync(list);
    const unchanged=run(['--check-source',manifest,f.root,list,artifact]);
    assert.equal(unchanged.status,0,unchanged.stderr);
    assert.equal(JSON.parse(unchanged.stdout).allUnchanged,true);
    const file=join(f.root,movement.path);
    writeFileSync(file,'// changed staged fixture\n');
    const changed=run(['--check-source',manifest,f.root,list,artifact]);
    assert.equal(changed.status,2,changed.stderr);
    assert.equal(entry(JSON.parse(changed.stdout),movement.id).status,'changed');
    assert.ok(!changed.stdout.includes(f.root));assert.ok(!changed.stdout.includes('changed staged fixture'));
    rmSync(file);
    const missing=run(['--capture-source',manifest,f.root,list]);
    assert.equal(missing.status,2,missing.stderr);assert.equal(JSON.parse(missing.stdout).complete,false);
    const checkMissing=run(['--check-source',manifest,f.root,list,artifact]);
    assert.equal(checkMissing.status,2,checkMissing.stderr);assert.equal(entry(JSON.parse(checkMissing.stdout),movement.id).status,'missing');
    assert.deepEqual(readFileSync(artifact),prior);assert.deepEqual(readFileSync(manifest),priorManifest);assert.deepEqual(readFileSync(list),priorList);
    const malformed=clone(reviewed);malformed.files[0].path='../controlled.cs';
    writeFileSync(list,bytes(malformed));
    const refusal=run(['--capture-source',manifest,f.root,list]);
    assert.equal(refusal.status,1);assert.equal(refusal.stdout,'');assert.ok(!refusal.stderr.includes(f.root));
    assert.deepEqual(readdirSync(f.dir).sort(),['context.json','files.json','inventory.json',basename(f.root)].sort());
  }finally{f.cleanup();}
});

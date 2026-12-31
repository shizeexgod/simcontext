import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,parseUnityExport,captureSourceInventory,captureHandoff,checkHandoff,Outputs,countTokens} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const fixture=fileURLToPath(new URL('../examples/unity-reviewed/',import.meta.url));
const selection=JSON.parse(readFileSync(join(fixture,'source-files.json'),'utf8'));
const bytes=v=>Buffer.from(JSON.stringify(v));
const snapshot=parseManifest(bytes(parseUnityExport(readFileSync(join(fixture,'reviewed-export.json')))));
const movement=selection.files.find(f=>f.id==='movement-script'),spawner=selection.files.find(f=>f.id==='arena-spawner-script');
const reviewed={reviewedNotesVersion:1,project:selection.project,notes:[
  {id:'movement-review',kind:'handoff',title:'Movement decision',summary:'Private-to-example stale movement note.',resourceIds:[movement.resourceId]},
  {id:'spawner-review',kind:'decision',title:'Spawner decision',summary:'Unrelated reviewed spawner note.',resourceIds:[spawner.resourceId]},
  {id:'arena-review',kind:'handoff',title:'Arena decision',summary:'Transitive resource note.',resourceIds:[snapshot.manifest.resources.find(r=>r.description.includes('Arena.unity')).id]},
]};
const row=(report,id)=>report.notes.find(n=>n.id===id);
const clone=structuredClone;
function staging(){
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-source-handoff-')));
  const rootPath=join(dir,'reviewed root Việt');mkdirSync(rootPath);
  const root=realpathSync.native(rootPath);
  for(const f of selection.files){const path=join(root,f.path);mkdirSync(dirname(path),{recursive:true});copyFileSync(join(fixture,f.path),path);}
  return {dir,root,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
function methodEdit(f){
  const path=join(f.root,movement.path),source=readFileSync(path,'utf8');
  assert.ok(source.includes('return walkSpeed;'));
  writeFileSync(path,source.replace('return walkSpeed;','return walkSpeed * 2f;'));
}
const capture=(f,files=selection,snap=snapshot)=>captureSourceInventory(snap,f.root,files);
const check=(saved,current,snap=snapshot)=>checkHandoff(snap,saved,undefined,current);

test('same graph method-only edit invalidates direct and transitive notes, preserves unrelated source-covered note',async()=>{
  const f=staging();
  try{
    const baseline=await capture(f),saved=captureHandoff(snapshot,reviewed,baseline);
    const fresh=check(saved,baseline);
    assert.equal(fresh.evidence,'reviewed-snapshot-and-source-inventory');
    assert.equal(fresh.sourceEvidence.verified,false);
    assert.equal(fresh.allFresh,true);
    assert.deepEqual(row(fresh,'arena-review').source.currentResourceIds,[spawner.resourceId,movement.resourceId].sort());
    const omitted=check(saved,undefined);
    assert.equal(omitted.sourceEvidence.currentInventoryId,null);
    assert.ok(omitted.notes.every(n=>n.status==='unverified'));
    assert.deepEqual(omitted.freshNotes,[]);
    methodEdit(f);
    const current=await capture(f),report=check(saved,current);
    assert.equal(report.snapshotChanged,false);
    assert.equal(row(report,'movement-review').status,'stale');
    assert.equal(row(report,'arena-review').status,'stale');
    assert.deepEqual(row(report,'movement-review').source.changedFileIds,[movement.id]);
    assert.equal(row(report,'spawner-review').status,'fresh');
    assert.deepEqual(report.freshNotes.map(n=>n.id),['spawner-review']);
    assert.deepEqual(report.freshNotes[0].sourceResourceIds,[spawner.resourceId]);
    assert.ok(!JSON.stringify(report).includes(reviewed.notes[0].summary));
    assert.ok(!JSON.stringify(report).includes(f.root));
    assert.ok(!JSON.stringify(report).includes('return walkSpeed'));
  }finally{f.cleanup();}
});

test('coverage changes, moves, remapping and missing files cannot silently pass scoped review',async()=>{
  const f=staging();
  try{
    const baseline=await capture(f),saved=captureHandoff(snapshot,reviewed,baseline);
    const onlyMovement={...selection,files:[movement]};
    const partial=await capture(f,onlyMovement);
    assert.equal(row(check(captureHandoff(snapshot,reviewed,partial),partial),'spawner-review').source.status,'not-covered');
    assert.equal(row(check(captureHandoff(snapshot,reviewed,partial),partial),'spawner-review').status,'unverified');
    assert.equal(row(check(saved,partial),'spawner-review').status,'stale');
    assert.equal(row(check(captureHandoff(snapshot,reviewed,partial),baseline),'spawner-review').status,'stale');
    const remapped=clone(selection);remapped.files.find(x=>x.id===movement.id).resourceId=spawner.resourceId;
    const mapped=check(saved,await capture(f,remapped));
    assert.equal(row(mapped,'movement-review').status,'stale');
    assert.equal(row(mapped,'spawner-review').status,'stale');
    const path='Assets/Scripts/Locomotion.cs';
    renameSync(join(f.root,movement.path),join(f.root,path));
    const missing=await capture(f);
    assert.equal(missing.complete,false);
    assert.throws(()=>check(saved,missing));
    assert.throws(()=>captureHandoff(snapshot,reviewed,missing));
    const moved=clone(selection);moved.files.find(x=>x.id===movement.id).path=path;
    const moveReport=check(saved,await capture(f,moved));
    assert.equal(row(moveReport,'movement-review').status,'stale');
    assert.equal(row(moveReport,'spawner-review').status,'fresh');
    // A selected artifact bound to later metadata must match the exact current snapshot.
    const reordered=clone(snapshot.manifest);reordered.resources.reverse();
    const newer=parseManifest(bytes(reordered));
    assert.notEqual(newer.snapshotId,snapshot.snapshotId);
    assert.throws(()=>check(saved,baseline,newer));
    const newArtifact=await capture(f,moved,newer);
    assert.equal(row(check(saved,newArtifact,newer),'movement-review').status,'stale');
    assert.equal(row(check(saved,newArtifact,newer),'spawner-review').status,'fresh');
  }finally{f.cleanup();}
});

test('tampered, mismatched and legacy source-inventory inputs fail closed; declared marker still applies',async()=>{
  const f=staging();
  try{
    const baseline=await capture(f),saved=captureHandoff(snapshot,reviewed,baseline);
    for(const mutate of [
      x=>x.inventoryId='sha256:'+'0'.repeat(64),
      x=>x.files[0].digest='sha256:'+'0'.repeat(64),
      x=>x.complete=false,x=>x.project.id='other',x=>x.snapshotId='sha256:'+'0'.repeat(64),
    ]){
      const bad=clone(baseline);mutate(bad);
      assert.throws(()=>captureHandoff(snapshot,reviewed,bad));
      assert.throws(()=>check(saved,bad));
      assert.throws(()=>check({...saved,sourceInventory:bad},baseline));
    }
    const otherManifest=clone(snapshot.manifest);otherManifest.project.id='different-project';
    const otherSnapshot=parseManifest(bytes(otherManifest));
    const otherInventory=await capture(f,{...selection,project:{...selection.project,id:'different-project'}},otherSnapshot);
    assert.throws(()=>captureHandoff(snapshot,reviewed,otherInventory));
    assert.throws(()=>check(saved,otherInventory));
    assert.throws(()=>check({...saved,sourceInventory:otherInventory},baseline));
    const legacy=captureHandoff(snapshot,reviewed);
    assert.equal(check(legacy,undefined).allFresh,true);
    assert.equal(Object.hasOwn(check(legacy,undefined),'sourceEvidence'),false);
    assert.throws(()=>check(legacy,baseline));
    const marker='a'.repeat(40);
    const marked=captureHandoff(snapshot,{...reviewed,sourceRevision:marker},baseline);
    assert.equal(checkHandoff(snapshot,marked,marker,baseline).allFresh,true);
    assert.ok(checkHandoff(snapshot,marked,'b'.repeat(40),baseline).notes.every(n=>n.status==='stale'));
    assert.ok(check(marked,baseline).notes.every(n=>n.status==='unverified'));
  }finally{f.cleanup();}
});

test('actual CLI and official MCP stdio accept selected artifacts only, withhold stale prose and expose measured scoped coverage',{timeout:30000},async()=>{
  const f=staging();
  try{
    const manifest=join(f.dir,'context Việt.json'),notes=join(f.dir,'notes.json'),inventory=join(f.dir,'baseline.json'),current=join(f.dir,'current.json'),saved=join(f.dir,'handoff.json');
    writeFileSync(manifest,bytes(snapshot.manifest));writeFileSync(notes,bytes(reviewed));writeFileSync(inventory,bytes(await capture(f)));
    const run=args=>spawnSync(process.execPath,[cli,...args],{cwd:f.dir,encoding:'utf8',timeout:10000});
    const artifact=run(['--capture-handoff',manifest,notes,'--source-inventory',inventory]);
    assert.equal(artifact.status,0,artifact.stderr);writeFileSync(saved,artifact.stdout);
    methodEdit(f);writeFileSync(current,bytes(await capture(f)));
    const checked=run(['--check-handoff',manifest,saved,'--source-inventory',current]);
    assert.equal(checked.status,2,checked.stderr);
    assert.deepEqual(JSON.parse(checked.stdout).freshNotes.map(n=>n.id),['spawner-review']);
    const omitted=run(['--check-handoff',manifest,saved]);
    assert.equal(omitted.status,2);assert.deepEqual(JSON.parse(omitted.stdout).freshNotes,[]);
    const preview=run(['--host-config',manifest,'--handoff',saved,'--source-inventory',current]);
    assert.equal(preview.status,0,preview.stderr);
    const entry=JSON.parse(preview.stdout).mcpServers.simcontext;
    assert.deepEqual(entry.args,[cli,'--manifest',manifest,'--handoff',saved,'--source-inventory',current]);
    const client=new Client({name:'source-handoff-test',version:'1.0.0'});
    try{
      await client.connect(new StdioClientTransport({...entry,cwd:f.dir}));
      const result=await client.callTool({name:'get_agent_briefing',arguments:{handoff:{}}});
      assert.equal(result.isError??false,false,result.content[0]?.text);
      const projected=Outputs.get_agent_briefing.parse(result.structuredContent).data.handoff;
      assert.equal(projected.evidence,'reviewed-snapshot-and-source-inventory');
      assert.deepEqual(projected.counts,{fresh:1,stale:2,missing:0,unverified:0});
      assert.deepEqual(projected.notes.map(n=>n.id),['spawner-review']);
      assert.deepEqual(projected.notes[0].sourceResourceIds,[spawner.resourceId]);
      assert.equal(projected.projectedBytes,Buffer.byteLength(JSON.stringify(projected.notes)));
      assert.equal(projected.exactTokens,countTokens(JSON.stringify(projected.notes)));
      assert.ok(!JSON.stringify(projected).includes(reviewed.notes[0].summary));
      assert.ok(!JSON.stringify(projected).includes(f.root));
      assert.ok(!JSON.stringify(projected).includes(movement.path));
      assert.equal((await client.callTool({name:'get_agent_briefing',arguments:{handoff:{sourceInventory:current}}})).isError,true);
      writeFileSync(current,'{}');
      const next=await client.callTool({name:'get_agent_briefing',arguments:{handoff:{}}});
      assert.deepEqual(Outputs.get_agent_briefing.parse(next.structuredContent).data.handoff,projected);
    }finally{await client.close();}
    const noSourceClient=new Client({name:'source-handoff-no-source-test',version:'1.0.0'});
    try{
      await noSourceClient.connect(new StdioClientTransport({command:process.execPath,args:[cli,'--manifest',manifest,'--handoff',saved],cwd:f.dir}));
      const result=await noSourceClient.callTool({name:'get_agent_briefing',arguments:{handoff:{}}});
      const projected=Outputs.get_agent_briefing.parse(result.structuredContent).data.handoff;
      assert.equal(projected.sourceEvidence.currentInventoryId,null);
      assert.deepEqual(projected.notes,[]);
      assert.deepEqual(projected.counts,{fresh:0,stale:0,missing:0,unverified:3});
    }finally{await noSourceClient.close();}
    const invalid=run(['--host-config',manifest,'--handoff',saved,'--source-inventory',current]);
    assert.equal(invalid.status,1);assert.equal(invalid.stdout,'');
  }finally{f.cleanup();}
});

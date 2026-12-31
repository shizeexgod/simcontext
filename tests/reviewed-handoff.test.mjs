import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,parseUnityExport,captureHandoff,checkHandoff,parseHandoffJson} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const manifest=JSON.parse(readFileSync(new URL('../examples/harbor-project.json',import.meta.url),'utf8'));
const input=JSON.parse(readFileSync(new URL('../examples/harbor-handoff-notes.json',import.meta.url),'utf8'));
const revision='a'.repeat(40), otherRevision='b'.repeat(40);
const bytes=value=>Buffer.from(JSON.stringify(value),'utf8');
const snapshot=(value=manifest)=>parseManifest(bytes(value));
const notes=(withRevision=false)=>({...structuredClone(input),...(withRevision?{sourceRevision:revision}: {})});
const status=(report,id)=>report.notes.find(n=>n.id===id).status;

test('reviewed handoff captures prerequisite scope and checks exact source marker without reading Git',()=>{
  const saved=captureHandoff(snapshot(),notes(true));
  assert.equal(saved.basedOn.snapshotId,snapshot().snapshotId);
  assert.deepEqual(saved.notes.find(n=>n.id==='inventory-order').references.map(x=>x.resourceId),['core','inventory']);
  assert.deepEqual(saved.notes.find(n=>n.id==='jobs-hud').references.map(x=>x.resourceId),['core','hud','inventory','jobs']);
  assert.ok(saved.notes.every(n=>n.references.every(r=>/^sha256:[a-f0-9]{64}$/.test(r.digest))));
  const report=checkHandoff(snapshot(),saved,revision.toUpperCase());
  assert.equal(report.allFresh,true);
  assert.equal(report.evidence,'reviewed-snapshot-metadata-only');
  assert.deepEqual(report.revision,{recorded:revision,current:revision,status:'same',verified:false});
  assert.deepEqual(report.freshNotes.map(n=>n.id),['inventory-order','jobs-hud']);
  const unverified=checkHandoff(snapshot(),saved);
  assert.ok(unverified.notes.every(n=>n.status==='unverified'));
  assert.deepEqual(unverified.freshNotes,[]);
  const different=checkHandoff(snapshot(),saved,otherRevision);
  assert.equal(different.allFresh,false);
  assert.ok(different.notes.every(n=>n.status==='stale'));
  assert.equal(different.revision.status,'changed');
  assert.deepEqual(different.freshNotes,[]);
  const noMarker=checkHandoff(snapshot(),captureHandoff(snapshot(),notes()));
  assert.equal(noMarker.allFresh,true);
  assert.equal(noMarker.revision.status,'not-recorded');
});

test('unchanged Unity metadata-only snapshot cannot prove C# content freshness',()=>{
  const exportData=readFileSync(new URL('../examples/unity-reviewed/reviewed-export.json',import.meta.url));
  const unity=parseUnityExport(exportData);
  const reviewed={
    reviewedNotesVersion:1,project:{id:unity.project.id,example:unity.project.example},sourceRevision:revision,
    notes:[{id:'movement-note',kind:'handoff',title:'Review script after code edits',summary:'Asset metadata cannot show method-body edits.',resourceIds:[unity.resources.find(r=>r.description.includes('Movement.cs')).id]}],
  };
  const snap=snapshot(unity), saved=captureHandoff(snap,reviewed);
  const result=checkHandoff(snap,saved,otherRevision);
  assert.equal(result.snapshotChanged,false);
  assert.equal(result.notes[0].status,'stale');
  assert.deepEqual(result.notes[0].changedResources,[]);
  assert.deepEqual(result.freshNotes,[]);
  assert.equal(checkHandoff(snap,saved).notes[0].status,'unverified');
});

test('reordering is not a semantic note change, while scoped metadata and documents invalidate notes',()=>{
  const saved=captureHandoff(snapshot(),notes());
  const reordered=structuredClone(manifest);
  reordered.resources.reverse();reordered.resources.forEach(r=>r.dependencies.reverse());
  reordered.documentation.reverse();reordered.config.resources.reverse();
  const reorderedReport=checkHandoff(snapshot(reordered),saved);
  assert.equal(reorderedReport.snapshotChanged,true);
  assert.equal(reorderedReport.allFresh,true);
  const edit=structuredClone(manifest);
  edit.resources.find(r=>r.id==='jobs').version='1.3';
  const report=checkHandoff(snapshot(edit),saved);
  assert.equal(status(report,'inventory-order'),'fresh');
  assert.equal(status(report,'jobs-hud'),'stale');
  assert.deepEqual(report.notes.find(n=>n.id==='jobs-hud').changedResources,['jobs']);
  assert.deepEqual(report.freshNotes.map(n=>n.id),['inventory-order']);
  assert.ok(!JSON.stringify(report).includes(input.notes[1].summary));
  const docChanged=structuredClone(manifest);
  docChanged.documentation.find(d=>d.id==='inventory').excerpt='Updated reviewed documentation.';
  const byDoc=checkHandoff(snapshot(docChanged),saved);
  assert.ok(byDoc.notes.every(n=>n.status==='stale'));
  assert.ok(byDoc.notes.every(n=>n.changedResources.includes('inventory')));
  const addedDuplicate=structuredClone(manifest);
  addedDuplicate.resources.find(r=>r.id==='jobs').dependencies.push('core');
  const badGraph=checkHandoff(snapshot(addedDuplicate),saved);
  assert.equal(status(badGraph,'jobs-hud'),'stale');
  assert.equal(badGraph.notes.find(n=>n.id==='jobs-hud').scopeValid,false);
  const expanded=structuredClone(manifest);
  expanded.resources.push({id:'support',kind:'shared',version:'1',description:'New reviewed prerequisite.',dependencies:[]});
  expanded.resources.find(r=>r.id==='jobs').dependencies.push('support');
  const closureChanged=checkHandoff(snapshot(expanded),saved);
  assert.equal(status(closureChanged,'inventory-order'),'fresh');
  const expandedNote=closureChanged.notes.find(n=>n.id==='jobs-hud');
  assert.equal(expandedNote.status,'stale');
  assert.equal(expandedNote.scopeChanged,true);
  assert.ok(expandedNote.coveredResourceIds.includes('support'));
});

test('missing prerequisites and environment policy changes are not fresh; stale prose is withheld',()=>{
  const saved=captureHandoff(snapshot(),notes());
  const missing=structuredClone(manifest);missing.resources=missing.resources.filter(r=>r.id!=='core');
  const report=checkHandoff(snapshot(missing),saved);
  assert.ok(report.notes.every(n=>n.status==='missing'));
  assert.ok(report.notes.every(n=>n.missingResources.includes('core')));
  assert.deepEqual(report.freshNotes,[]);
  const missingRoot=structuredClone(manifest);missingRoot.resources=missingRoot.resources.filter(r=>r.id!=='hud');
  const absentRoot=checkHandoff(snapshot(missingRoot),saved).notes.find(n=>n.id==='jobs-hud');
  assert.equal(absentRoot.status,'missing');
  assert.equal(absentRoot.scopeValid,false);
  assert.ok(absentRoot.missingResources.includes('hud'));
  const environment=structuredClone(manifest);environment.config.maxPlayers=32;
  const changed=checkHandoff(snapshot(environment),saved);
  assert.equal(changed.environmentChanged,true);
  assert.ok(changed.notes.every(n=>n.status==='stale'));
  assert.deepEqual(changed.freshNotes,[]);
  assert.throws(()=>captureHandoff(snapshot(missing),notes()));
});

test('reviewed handoff rejects malformed inputs, duplicate IDs, unrelated project or mismatched identity',()=>{
  for(const mutate of [
    n=>n.project.id='another',
    n=>n.project.example=false,
    n=>n.notes.push(structuredClone(n.notes[0])),
    n=>n.notes[0].resourceIds.push(n.notes[0].resourceIds[0]),
    n=>n.notes[0].resourceIds=['does-not-exist'],
    n=>n.notes[0].summary='x'.repeat(801),
    n=>n.notes[0].kind='execute',
    n=>n.notes[0].source='unexpected field',
    n=>n.sourceRevision='not-a-commit',
    n=>n.notes=Array.from({length:17},(_,i)=>({...n.notes[0],id:'note-'+i})),
  ]){
    const changed=notes();mutate(changed);assert.throws(()=>captureHandoff(snapshot(),changed));
  }
  const saved=captureHandoff(snapshot(),notes());
  const bad=structuredClone(saved);bad.notes[0].references.push(bad.notes[0].references[0]);
  assert.throws(()=>checkHandoff(snapshot(),bad));
  const unrelated=structuredClone(manifest);unrelated.project.id='another';
  assert.throws(()=>checkHandoff(snapshot(unrelated),saved));
  assert.throws(()=>checkHandoff({...snapshot(),snapshotId:'sha256:'+'0'.repeat(64)},saved));
  assert.throws(()=>checkHandoff(snapshot(),saved,'bad'));
  assert.throws(()=>parseHandoffJson(new Uint8Array([0xff])));
  assert.throws(()=>parseHandoffJson(new Uint8Array(256*1024+1)));
});

test('CLI capture/check uses only selected JSON files, returns useful output and bounded exit status',()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-handoff-'));
  const manifestPath=join(dir,'context.json'), notesPath=join(dir,'notes.json'), artifactPath=join(dir,'handoff.json');
  const run=(args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:10000});
  try{
    writeFileSync(manifestPath,bytes(manifest));writeFileSync(notesPath,bytes(notes(true)));
    const before=readFileSync(notesPath);
    const capture=run(['--capture-handoff',manifestPath,notesPath]);
    assert.equal(capture.status,0,capture.stderr);
    assert.equal(JSON.parse(capture.stdout).handoffVersion,1);
    assert.deepEqual(readdirSync(dir).sort(),['context.json','notes.json']);
    writeFileSync(artifactPath,capture.stdout);
    const artifact=readFileSync(artifactPath);
    const fresh=run(['--check-handoff',manifestPath,artifactPath,revision]);
    assert.equal(fresh.status,0,fresh.stderr);
    assert.equal(JSON.parse(fresh.stdout).freshNotes.length,2);
    const unverified=run(['--check-handoff',manifestPath,artifactPath]);
    assert.equal(unverified.status,2);
    assert.deepEqual(JSON.parse(unverified.stdout).freshNotes,[]);
    const stale=run(['--check-handoff',manifestPath,artifactPath,otherRevision]);
    assert.equal(stale.status,2);
    assert.deepEqual(JSON.parse(stale.stdout).freshNotes,[]);
    const invalid=run(['--check-handoff',manifestPath,artifactPath,'bad']);
    assert.equal(invalid.status,1);
    assert.equal(invalid.stdout,'');
    assert.deepEqual(readFileSync(notesPath),before);
    assert.deepEqual(readFileSync(artifactPath),artifact);
    assert.deepEqual(readdirSync(dir).sort(),['context.json','handoff.json','notes.json']);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

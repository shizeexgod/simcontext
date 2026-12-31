import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {compareSnapshots,parseManifest} from '../dist/index.js';

const bytes=readFileSync(new URL('../examples/harbor-project.json',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const fixture=()=>JSON.parse(bytes.toString('utf8'));
const snap=m=>parseManifest(Buffer.from(JSON.stringify(m)));

test('snapshot diff separates identity changes from semantic changes and never mutates inputs', ()=>{
  const before=snap(fixture()), reordered=fixture();
  reordered.resources.reverse(); reordered.documentation.reverse(); reordered.config.resources.reverse();
  reordered.resources.find(r=>r.id==='jobs').dependencies.reverse();
  const after=snap(reordered);
  const inputBefore=JSON.stringify(before), inputAfter=JSON.stringify(after);
  const diff=compareSnapshots(before,after);
  assert.equal(diff.snapshotChanged,true);
  assert.equal(diff.semanticChanges,false);
  assert.deepEqual(compareSnapshots(before,before).impact.roots,[]);
  assert.equal(compareSnapshots(before,before).snapshotChanged,false);
  assert.equal(JSON.stringify(before),inputBefore);
  assert.equal(JSON.stringify(after),inputAfter);
});

test('snapshot diff reports changed IDs and field names, pre/post dependency impact, and graph regression', ()=>{
  const m=fixture();
  m.resources=m.resources.filter(r=>r.id!=='core');
  m.resources.find(r=>r.id==='jobs').version='2.0';
  m.resources.find(r=>r.id==='jobs').dependencies=['inventory','new-rules'];
  m.resources.push({id:'new-rules',kind:'configuration',version:'1',description:'New reviewed rules',dependencies:[]});
  m.documentation.find(d=>d.id==='jobs'&&d.language==='en').excerpt='new text not returned in report';
  m.documentation=m.documentation.filter(d=>d.language!=='vi');
  m.documentation.push({id:'new-rules',language:'en',title:'Rules',excerpt:'new excerpt not returned in report'});
  m.config.tickRate=25; m.policy.maxPlayers.max=40;
  const result=compareSnapshots(snap(fixture()),snap(m));
  assert.equal(result.semanticChanges,true);
  assert.deepEqual(result.resources.added,['new-rules']);
  assert.deepEqual(result.resources.removed,['core']);
  assert.deepEqual(result.resources.modified,[{id:'jobs',fields:['version','dependencies'],addedDependencies:['new-rules'],removedDependencies:['core']}]);
  assert.deepEqual(result.documentation.modified,[{id:'jobs',language:'en',fields:['excerpt']}]);
  assert.deepEqual(result.documentation.removed,[{id:'jobs',language:'vi'}]);
  assert.deepEqual(result.documentation.added,[{id:'new-rules',language:'en'}]);
  assert.deepEqual(result.configFields,['tickRate']);
  assert.deepEqual(result.policyFields,['maxPlayers']);
  assert.equal(result.graph.before.valid,true);
  assert.equal(result.graph.after.valid,false);
  assert.deepEqual(result.graph.newlyBlocked,['hud','inventory','jobs']);
  assert.deepEqual(result.impact.roots,['core','jobs','new-rules']);
  assert.deepEqual(result.impact.affected,['hud','inventory']);
  assert.deepEqual(result.impact.byResource.find(x=>x.id==='core').before,['hud','inventory','jobs']);
  assert.deepEqual(result.impact.byResource.find(x=>x.id==='new-rules').after,['hud','jobs']);
  assert.ok(!JSON.stringify(result).includes('not returned in report'));
});

test('snapshot diff reports recovered still-present nodes and distinguishes duplicate edges',()=>{
  const broken=fixture();
  broken.resources.find(r=>r.id==='jobs').dependencies.push('missing-resource');
  const recovered=compareSnapshots(snap(broken),snap(fixture()));
  assert.deepEqual(recovered.graph.recovered,['hud','jobs']);
  const duplicate=fixture();
  duplicate.resources.find(r=>r.id==='jobs').dependencies.push('core');
  const result=compareSnapshots(snap(fixture()),snap(duplicate));
  assert.equal(result.graph.after.valid,false);
  assert.deepEqual(result.resources.modified[0].fields,['dependencies']);
  assert.deepEqual(result.graph.after.duplicates,[{resourceId:'jobs',dependencyId:'core'}]);
});

test('rejects unrelated or tampered snapshots',()=>{
  const other=fixture();other.project.id='different';
  assert.throws(()=>compareSnapshots(snap(fixture()),snap(other)),/same project/);
  const example=fixture();example.project.example=false;
  assert.throws(()=>compareSnapshots(snap(fixture()),snap(example)),/same project/);
  const tampered=snap(fixture());tampered.manifest.project.name='changed without identity';
  assert.throws(()=>compareSnapshots(snap(fixture()),tampered),/identity/);
});

test('installed-compatible CLI compares only the two chosen files and reports graph failures',()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-diff-'));
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:15000});
  try{
    const before=join(dir,'before.json'), after=join(dir,'after.json');
    writeFileSync(before,bytes);
    const version=fixture();version.resources.find(r=>r.id==='core').version='2';writeFileSync(after,JSON.stringify(version));
    const initialAfter=readFileSync(after,'utf8');
    const good=run('--diff',before,after);
    assert.equal(good.status,0,good.stderr);
    const parsed=JSON.parse(good.stdout);
    assert.deepEqual(parsed.impact.affected,['hud','inventory','jobs']);
    assert.equal(parsed.schema,'simcontext-snapshot-diff/v1');
    assert.equal(readFileSync(after,'utf8'),initialAfter);
    version.resources=version.resources.filter(r=>r.id!=='core');writeFileSync(after,JSON.stringify(version));
    const bad=run('--diff',before,after);assert.equal(bad.status,2,bad.stderr);
    assert.equal(JSON.parse(bad.stdout).graph.after.valid,false);
    version.project.id='other';writeFileSync(after,JSON.stringify(version));
    const unrelated=run('--diff',before,after);
    assert.equal(unrelated.status,1);assert.equal(unrelated.stdout,'');assert.match(unrelated.stderr,/same project/);
    assert.equal(run('--diff',before).status,2);
    assert.equal(run('--diff',before,after,'extra').status,2);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

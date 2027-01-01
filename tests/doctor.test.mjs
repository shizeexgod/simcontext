import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkInstallation,DOCTOR_FEATURES} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
test('local doctor runs real synthetic parsers and reports exact package readiness without reading project',async()=>{
  const report=await checkInstallation();
  assert.equal(report.schema,'simcontext-installation-check/v1');
  assert.equal(report.node.major,Number(process.versions.node.split('.')[0]));
  assert.equal(report.verifiedHost,false);assert.equal(report.verifiedEditor,false);
  assert.deepEqual(Object.keys(report.features),[...DOCTOR_FEATURES]);
  for(const peer of Object.values(report.peers))assert.equal(peer.status,'ready');
  assert.ok(Object.values(report.features).every(Boolean));
});
test('CLI doctor exits standalone, does not inspect cwd or emit environment/path details, validates required feature',{timeout:30000},()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-doctor-'));
  const run=args=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:10000,env:{...process.env,SIMCONTEXT_TEST_SECRET:'doctor-never-echo-secret'}});
  try{
    writeFileSync(join(dir,'manifest.json'),'{ invalid workspace data');
    const result=run(['--doctor']);assert.equal(result.status,0,result.stderr);
    const report=JSON.parse(result.stdout);assert.equal(report.features.csharp,true);
    assert.ok(!result.stdout.includes(dir)&&!result.stdout.includes('doctor-never-echo-secret'));
    for(const feature of ['portable','csharp','unity-text','unity-context']){
      const required=run(['--doctor','--require',feature]);assert.equal(required.status,0,required.stderr);assert.equal(JSON.parse(required.stdout).features[feature],true);
    }
    for(const args of [['--doctor','--require','nope'],['--doctor','--unknown'],['--doctor','--require']]){
      const invalid=run(args);assert.equal(invalid.status,2);assert.equal(invalid.stdout,'');
    }
    assert.deepEqual(readdirSync(dir),['manifest.json']);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

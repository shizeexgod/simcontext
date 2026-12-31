import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,parseWorkspacePlanJson,checkWorkspacePlan,analyzeWorkspaceImpact,TOOL_NAMES,OPTIONAL_TOOL_NAMES} from '../dist/index.js';
const fixture=fileURLToPath(new URL('../examples/workspace-map/',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const plan=parseWorkspacePlanJson(readFileSync(join(fixture,'workspace.json')));
const selections=['core','services','client'].map(moduleId=>({moduleId,snapshot:parseManifest(readFileSync(join(fixture,moduleId+'.json')))}));
const clone=structuredClone;
const bytes=v=>Buffer.from(JSON.stringify(v));
const check=(p=plan,s=selections)=>checkWorkspacePlan(p,s);
const ref=(moduleId,resourceId)=>({moduleId,resourceId});
const link=(fromModule,from,toModule,to)=>({consumer:ref(fromModule,from),prerequisite:ref(toModule,to)});
function changeModule(moduleId,fn){
  const s=clone(selections),p=clone(plan),row=s.find(x=>x.moduleId===moduleId);
  const manifest=clone(row.snapshot.manifest);fn(manifest);
  row.snapshot=parseManifest(bytes(manifest));p.modules.find(m=>m.id===moduleId).snapshotId=row.snapshot.snapshotId;
  return {p,s};
}

test('reviewed 46-resource workspace composes distinct namespaces and exact project/snapshot provenance deterministically',()=>{
  const result=check();
  assert.equal(result.valid,true);assert.equal(result.verifiedLive,false);assert.equal(result.totalResources,46);
  assert.equal(result.declaredInterModuleLinks,7);
  assert.equal(result.graph.loadOrder.length,46);assert.equal(result.graph.blocked.length,0);
  for(const id of ['core/core','services/core','client/core'])assert.ok(result.graph.loadOrder.includes(id));
  assert.deepEqual(result.modules.map(m=>[m.id,m.projectId,m.resourceCount]),[['client','harbor-interface',14],['core','harbor-scale',16],['services','harbor-scale',16]]);
  // Every declared cross-module prerequisite appears before its consumer.
  for(const l of plan.links){const a=[l.consumer.moduleId,l.consumer.resourceId].join('/'),b=[l.prerequisite.moduleId,l.prerequisite.resourceId].join('/');assert.ok(result.graph.loadOrder.indexOf(b)<result.graph.loadOrder.indexOf(a));}
  const reordered=clone(plan);reordered.modules.reverse();reordered.links.reverse();
  assert.deepEqual(check(reordered,[...selections].reverse()),result);
  assert.equal(new Set(result.graph.loadOrder).size,46);
  const changed=clone(plan);changed.links.pop();
  assert.notEqual(check(changed).workspacePlanId,result.workspacePlanId);
  assert.ok(!JSON.stringify(result).includes('Authored example'));
  assert.ok(!JSON.stringify(result).includes(fixture));
  assert.equal(TOOL_NAMES.length,10);assert.deepEqual(OPTIONAL_TOOL_NAMES,['search_source_declarations']);
});

test('cross-module impact distinguishes prerequisites/direct/transitive consumers without conflating duplicate IDs',()=>{
  const storage=analyzeWorkspaceImpact(plan,selections,'core/storage');
  assert.equal(storage.valid,true);
  assert.deepEqual(storage.impact.directPrerequisites,['core/state']);
  assert.deepEqual(storage.impact.directlyAffected,['services/inventory']);
  assert.deepEqual(storage.impact.transitivelyAffected,['client/inventory','services/billing','services/checkpoint','services/economy','services/reports','services/vehicles']);
  assert.deepEqual(storage.impact.allAffected,['client/inventory','services/billing','services/checkpoint','services/economy','services/inventory','services/reports','services/vehicles']);
  assert.ok(storage.impact.allPrerequisites.includes('core/core'));
  assert.ok(!storage.impact.allPrerequisites.includes('services/core'));
  const serverJobs=analyzeWorkspaceImpact(plan,selections,'services/jobs');
  assert.deepEqual(serverJobs.impact.directlyAffected,['client/jobs','services/tutorial']);
  assert.deepEqual(analyzeWorkspaceImpact(plan,selections,'client/jobs').impact.allAffected,[]);
  for(const invalid of ['core','other/core','core/absent','../core','core/../core'])assert.throws(()=>analyzeWorkspaceImpact(plan,selections,invalid));
});

test('missing local dependencies never silently resolve into another module; cross missing, duplicate and cyclic graphs are explicit',()=>{
  const local=changeModule('services',m=>m.resources.find(r=>r.id==='jobs').dependencies.push('storage'));
  const missing=check(local.p,local.s);
  assert.equal(missing.valid,false);assert.ok(missing.graph.missingDependencies.some(e=>e.resourceId==='services/jobs'&&e.dependencyId==='services/storage'));
  assert.equal(analyzeWorkspaceImpact(local.p,local.s,'services/jobs').impact,null);
  const endpoint=clone(plan);endpoint.links.push(link('client','map','services','missing'));endpoint.links.push(link('client','unknown','core','core'));
  const invalid=check(endpoint);
  assert.equal(invalid.valid,false);
  assert.equal(invalid.graph.missingConsumerCount,1);assert.deepEqual(invalid.graph.missingConsumers,[{consumerId:'client/unknown',prerequisiteId:'core/core',prerequisitePresent:true}]);
  assert.ok(invalid.graph.missingDependencies.some(x=>x.resourceId==='client/map'&&x.dependencyId==='services/missing'));
  assert.equal(analyzeWorkspaceImpact(endpoint,selections,'core/core').impact,null);
  const duplicate=clone(plan);duplicate.links.push(clone(duplicate.links[0]));
  const repeated=check(duplicate);
  assert.equal(repeated.valid,false);assert.ok(repeated.graph.duplicateDependencies.some(x=>x.resourceId===duplicate.links[0].consumer.moduleId+'/'+duplicate.links[0].consumer.resourceId));
  const cycle=clone(plan);cycle.links.push(link('core','core','client','core'));
  const cyclic=check(cycle);
  assert.equal(cyclic.valid,false);
  assert.deepEqual(cyclic.graph.cycles,[['client/core','core/core','services/core']]);
  assert.equal(cyclic.graph.blocked.length,46);
  assert.equal(analyzeWorkspaceImpact(cycle,selections,'services/core').impact,null);
});

test('pinned workspace refuses incorrect projects, metadata identities, modules, links, example status and limits',()=>{
  const invalidPlans=[
    p=>p.workspace.example=false,p=>p.modules[0].snapshotId='sha256:'+'0'.repeat(64),
    p=>p.modules[0].projectId='another-project',p=>p.modules.push(clone(p.modules[0])),
    p=>p.modules[0].path='unapproved.json',p=>p.links.push(link('core','core','core','clock')),
    p=>p.links.push(link('core','core','unknown','core')),p=>p.links=Array.from({length:129},()=>clone(p.links[0])),
    p=>p.modules=p.modules.slice(0,1),
  ];
  for(const mut of invalidPlans){const bad=clone(plan);mut(bad);assert.throws(()=>check(bad));}
  assert.throws(()=>check(plan,selections.slice(0,2)));
  assert.throws(()=>check(plan,[selections[0],selections[0],selections[2]]));
  const forged=clone(selections);forged[0].snapshot.manifest.project.name='Edited after pin';assert.throws(()=>check(plan,forged));
  const empty=changeModule('services',m=>{m.resources=[];m.config.resources=[];});
  assert.throws(()=>check(empty.p,empty.s));
  assert.throws(()=>parseWorkspacePlanJson(Buffer.alloc(256*1024+1)));
  assert.throws(()=>parseWorkspacePlanJson(Buffer.from([0xff])));
  assert.throws(()=>parseWorkspacePlanJson(bytes({...plan,unexpectedPath:'ignored?'})));
});

test('aggregate maximum 128 resources and all missing-edge counts remain bounded without silently truncating graph health',()=>{
  const p={workspaceVersion:1,workspace:{id:'bounded-workspace',example:true},modules:[],links:[]},s=[];
  for(let i=0;i<4;i++){
    const m=clone(selections[0].snapshot.manifest);m.project.id='bounded-project-'+i;
    m.resources=Array.from({length:32},(_,j)=>({id:'resource-'+j,kind:'shared',version:'1',description:'',dependencies:Array.from({length:10},(_,k)=>'missing-'+k)}));
    m.config.resources=m.resources.map(r=>r.id);
    const snapshot=parseManifest(bytes(m)),id='module-'+i;
    p.modules.push({id,projectId:m.project.id,snapshotId:snapshot.snapshotId});s.push({moduleId:id,snapshot});
  }
  const result=check(p,s);
  assert.equal(result.totalResources,128);
  assert.equal(result.graph.missingDependencyCount,1280);
  assert.equal(result.graph.missingDependencies.length,32);
  assert.equal(result.graph.diagnosticsTruncated,true);
  assert.equal(result.graph.blocked.length,128);
  assert.ok(Buffer.byteLength(JSON.stringify(result,null,2),'utf8')<=128*1024);
  const extra=clone(s[0]);extra.moduleId='module-extra';const more={...p,modules:[...p.modules,{id:extra.moduleId,projectId:extra.snapshot.manifest.project.id,snapshotId:extra.snapshot.snapshotId}]};
  assert.throws(()=>check(more,[...s,extra]));
});

test('actual CLI uses explicit module/manifest pairs, reproducible exit codes and no output on input mismatch',()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-workspace-map-'));
  try{
    const planPath=join(dir,'reviewed plan Việt.json');
    writeFileSync(planPath,bytes(plan));
    const pairs=selections.flatMap(s=>[s.moduleId,join(fixture,s.moduleId+'.json')]);
    const run=args=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:10000});
    const reviewed=run(['--check-workspace',planPath,...pairs]);assert.equal(reviewed.status,0,reviewed.stderr);assert.deepEqual(JSON.parse(reviewed.stdout),check());
    const impact=run(['--workspace-impact',planPath,'core/storage',...pairs]);assert.equal(impact.status,0,impact.stderr);assert.deepEqual(JSON.parse(impact.stdout),analyzeWorkspaceImpact(plan,selections,'core/storage'));
    const invalid=clone(plan);invalid.links.push(link('client','unknown','services','core'));writeFileSync(planPath,bytes(invalid));
    const bad=run(['--check-workspace',planPath,...pairs]);assert.equal(bad.status,2);assert.equal(JSON.parse(bad.stdout).valid,false);
    const partial=run(['--workspace-impact',planPath,'core/storage',...pairs]);assert.equal(partial.status,2);assert.equal(JSON.parse(partial.stdout).impact,null);
    for(const args of [['--check-workspace',planPath,...pairs.slice(0,4)],['--check-workspace',planPath,'core',join(fixture,'client.json'),...pairs.slice(2)],['--workspace-impact',planPath,'unknown/core',...pairs]]){
      const fail=run(args);assert.equal(fail.status,1,fail.stderr);assert.equal(fail.stdout,'');assert.ok(!fail.stderr.includes(fixture));
    }
    assert.ok(!reviewed.stdout.includes(fixture));
  }finally{rmSync(dir,{recursive:true,force:true});}
});

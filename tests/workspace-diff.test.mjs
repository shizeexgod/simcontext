import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,realpathSync,copyFileSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,parseWorkspacePlanJson,serializeWorkspaceBundle,compareWorkspaceBundles,captureSourceInventory,captureSourceNavigation} from '../dist/index.js';
const fixture=fileURLToPath(new URL('../examples/workspace-map/',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const plan=parseWorkspacePlanJson(readFileSync(join(fixture,'workspace.json')));
const selections=['core','services','client'].map(moduleId=>({moduleId,snapshot:parseManifest(readFileSync(join(fixture,moduleId+'.json')))}));
const bytes=v=>Buffer.from(JSON.stringify(v));
const bundle=(p=plan,s=selections,n=[])=>Buffer.from(serializeWorkspaceBundle(p,s,n));
const update=(selected,id,fn)=>selected.map(s=>{if(s.moduleId!==id)return s;const m=structuredClone(s.snapshot.manifest);fn(m);return {moduleId:id,snapshot:parseManifest(bytes(m))};});
const repin=(p,s)=>({...p,modules:s.map(({moduleId,snapshot})=>({id:moduleId,projectId:snapshot.manifest.project.id,snapshotId:snapshot.snapshotId}))});
const group=(r,status)=>r.source.groups.find(g=>g.status===status);
const stage=()=>realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-workspace-diff-')));

test('identical portable revisions have no changes; uncovered source is not a freshness claim',()=>{
  const b=bundle(),r=compareWorkspaceBundles(b,b);
  assert.equal(r.beforeBundleId,r.afterBundleId);
  assert.equal(r.resources.before,46);assert.equal(r.resources.after,46);
  assert.equal(r.resources.modified.count,0);assert.equal(r.graphEdges.count,0);
  assert.equal(r.impact.roots.count,0);assert.equal(r.impact.after.totalAffected,0);assert.equal(r.verifiedLive,false);
  assert.equal(group(r,'uncovered-both').count,46);assert.equal(group(r,'uncovered-both').truncated,true);
  assert.equal(group(r,'matching-selected').count,0);
});

test('qualified graph/metadata changes and cross-module dependents are precise; values remain private',()=>{
  const selected=update(selections,'core',m=>{
    const storage=m.resources.find(r=>r.id==='storage');storage.version='new-secret-version';storage.description='secret local C:/private/project';
    m.config.name='private config';
    m.documentation.push({id:'new-doc',language:'en',title:'Private docs',excerpt:'Private code snippet'});
  });
  const b=bundle(repin(plan,selected),selected),r=compareWorkspaceBundles(bundle(),b);
  assert.deepEqual(r.resources.modified.rows,[{id:'core/storage',fields:['version','description']}]);
  assert.deepEqual(r.modules.changedSnapshots[0].configFields,['name']);
  assert.equal(r.modules.changedSnapshots[0].documentation.added,1);
  assert.deepEqual(r.impact.roots.rows,['core/storage']);
  assert.ok(r.impact.after.direct.rows.includes('services/inventory'));
  assert.ok(r.impact.after.transitiveOnly.rows.includes('client/inventory'));
  assert.equal(r.impact.after.totalAffected,r.impact.after.direct.count+r.impact.after.transitiveOnly.count);
  assert.ok(!JSON.stringify(r).includes('private'));
  assert.ok(!JSON.stringify(r).includes('new-secret-version'));
  const next=structuredClone(repin(plan,selected));
  next.links=next.links.filter(l=>l.consumer.moduleId!=='client'||l.consumer.resourceId!=='inventory');
  const diff=compareWorkspaceBundles(b,bundle(next,selected));
  assert.deepEqual(diff.declaredCrossLinks.rows,[{consumer:'client/inventory',prerequisite:'services/inventory',beforeCount:1,afterCount:0}]);
  assert.equal(diff.graphEdges.removedInstances,1);
  assert.deepEqual(diff.impact.roots.rows,['client/inventory']);
});

test('module/resource additions, removals, broken graph and identity mismatches remain explicit',()=>{
  const without=selections.filter(s=>s.moduleId!=='client');
  const p=repin({...plan,links:plan.links.filter(l=>l.consumer.moduleId!=='client'&&l.prerequisite.moduleId!=='client')},without);
  const r=compareWorkspaceBundles(bundle(),bundle(p,without));
  assert.deepEqual(r.modules.removed,['client']);assert.equal(r.resources.removed.count,14);
  assert.deepEqual(compareWorkspaceBundles(bundle(p,without),bundle()).modules.added,['client']);
  const changed=update(selections,'core',m=>m.resources.push({id:'new-resource',description:'',kind:'shared',version:'1',dependencies:['core']}));
  const added=compareWorkspaceBundles(bundle(),bundle(repin(plan,changed),changed));
  assert.deepEqual(added.resources.added.rows,['core/new-resource']);
  const invalid=structuredClone(plan);invalid.links.push({consumer:{moduleId:'services',resourceId:'absent'},prerequisite:{moduleId:'core',resourceId:'storage'}});
  const broken=compareWorkspaceBundles(bundle(),bundle(invalid));
  assert.equal(broken.graph.afterValid,false);assert.equal(broken.impact.after,null);assert.notEqual(broken.impact.before,null);
  assert.equal(broken.declaredCrossLinks.addedInstances,1);assert.equal(broken.graphEdges.count,0);
  assert.throws(()=>compareWorkspaceBundles(bundle(),bundle({...plan,workspace:{...plan.workspace,id:'different'}})),/same workspace/);
  const rebound=update(selections,'core',m=>m.project.id='other-project');
  assert.throws(()=>compareWorkspaceBundles(bundle(),bundle(repin(plan,rebound),rebound)),/project identity/);
  const tampered=JSON.parse(bundle());tampered.bundleId='sha256:'+'0'.repeat(64);
  assert.throws(()=>compareWorkspaceBundles(bundle(),bytes(tampered)),/Invalid reviewed workspace bundle/);
});

test('actual method-body only edit under unchanged graph is detected from reviewed selected files, not guessed',{timeout:30000},async()=>{
  const dir=stage();
  try{
    const nav=[];
    for(const moduleId of ['services','client']){
      const root=join(dir,moduleId);mkdirSync(root);
      const chosen=JSON.parse(readFileSync(join(fixture,'navigation',moduleId,'source-files.json'),'utf8'));
      for(const f of chosen.files){const dest=join(root,f.path);mkdirSync(dirname(dest),{recursive:true});copyFileSync(join(fixture,'navigation',moduleId,f.path),dest);}
      const snapshot=selections.find(s=>s.moduleId===moduleId).snapshot;
      const inventory=await captureSourceInventory(snapshot,root,chosen),index=await captureSourceNavigation(snapshot,root,inventory);
      nav.push({moduleId,root,chosen,snapshot,inventory,index});
    }
    const first=nav.map(({moduleId,inventory,index})=>({moduleId,inventory,index}));const original=bundle(plan,selections,first);
    const service=nav[0],source=join(service.root,service.chosen.files[0].path);
    const initial=readFileSync(source,'utf8');const edited=initial.replace('return true;','return false;');
    assert.notEqual(edited,initial);writeFileSync(source,edited);
    const inventory=await captureSourceInventory(service.snapshot,service.root,service.chosen);
    const index=await captureSourceNavigation(service.snapshot,service.root,inventory);
    const later=[{moduleId:'services',inventory,index},first[1]];
    const r=compareWorkspaceBundles(original,bundle(plan,selections,later));
    assert.equal(r.beforePlanId,r.afterPlanId);assert.notEqual(r.beforeBundleId,r.afterBundleId);
    assert.equal(r.graphEdges.count,0);assert.equal(r.resources.modified.count,0);
    assert.deepEqual(group(r,'changed').rows.map(s=>[s.id,s.contentChanged]),[['services/inventory',1]]);
    assert.deepEqual(group(r,'matching-selected').rows.map(s=>s.id),['client/inventory']);
    assert.equal(group(r,'uncovered-both').count,44);
    assert.deepEqual(r.impact.roots.rows,['services/inventory']);assert.ok(r.impact.after.direct.rows.includes('client/inventory'));
    assert.equal(r.source.contentChangedFiles,1);
    assert.ok(!JSON.stringify(r).includes('return false;'));assert.ok(!JSON.stringify(r).includes(dir));
    const noCoverage=compareWorkspaceBundles(original,bundle(plan,selections,[first[1]]));
    assert.deepEqual(group(noCoverage,'uncovered-after').rows.map(r=>r.id),['services/inventory']);
    assert.equal(noCoverage.impact.roots.count,0);
    // Same reviewed file moved with the retained reviewed ID, then selection replaced with another ID.
    const moved=structuredClone(service.chosen);moved.files[0].path='src/renamed.ts';renameSync(source,join(service.root,moved.files[0].path));
    const movedInventory=await captureSourceInventory(service.snapshot,service.root,moved),movedIndex=await captureSourceNavigation(service.snapshot,service.root,movedInventory);
    const move=compareWorkspaceBundles(bundle(plan,selections,later),bundle(plan,selections,[{moduleId:'services',inventory:movedInventory,index:movedIndex},first[1]]));
    assert.equal(group(move,'changed').rows[0].locationChanged,1);assert.equal(group(move,'changed').rows[0].contentChanged,0);
    const replacement=structuredClone(moved);replacement.files[0].id='different-file-id';
    const otherInv=await captureSourceInventory(service.snapshot,service.root,replacement),otherIndex=await captureSourceNavigation(service.snapshot,service.root,otherInv);
    const unknown=compareWorkspaceBundles(bundle(plan,selections,later),bundle(plan,selections,[{moduleId:'services',inventory:otherInv,index:otherIndex},first[1]]));
    assert.equal(group(unknown,'coverage-changed').rows[0].matchedFiles,0);assert.equal(unknown.impact.roots.count,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('real CLI uses selected bundle paths with stable codes and bounded output',()=>{
  const dir=stage();
  try{
    const a=join(dir,'before Việt.json'),b=join(dir,'after.json');writeFileSync(a,bundle());writeFileSync(b,bundle());
    const run=()=>spawnSync(process.execPath,[cli,'--diff-workspace-bundles',a,b],{encoding:'utf8',timeout:10000});
    const ok=run();assert.equal(ok.status,0,ok.stderr);
    assert.deepEqual(JSON.parse(ok.stdout),compareWorkspaceBundles(bundle(),bundle()));
    assert.ok(Buffer.byteLength(ok.stdout)<128*1024);
    const invalid=structuredClone(plan);invalid.links.push({...invalid.links[0]});
    writeFileSync(b,bundle(invalid));const graph=run();assert.equal(graph.status,2,graph.stderr);
    const report=JSON.parse(graph.stdout);assert.equal(report.graph.afterValid,false);
    assert.equal(report.declaredCrossLinks.addedInstances,1);assert.equal(report.impact.after,null);
    writeFileSync(b,'not-json');const bad=run();assert.equal(bad.status,1);assert.equal(bad.stdout,'');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('maximum aggregate graph diff keeps exact counts and deterministic capped whole rows',()=>{
  const make=(suffix)=>Array.from({length:4},(_,n)=>{
    const moduleId='module-'+n+'-'.repeat(36);
    const resources=Array.from({length:32},(_,i)=>({id:'resource-'+String(i).padStart(2,'0')+'-'.repeat(36),kind:'shared',version:'1',description:'',
      dependencies:Array.from({length:10},(_,j)=>'missing-'+suffix+'-'+j+'-'.repeat(34))}));
    const manifest={...structuredClone(selections[0].snapshot.manifest),resources,documentation:[],config:{},project:{...selections[0].snapshot.manifest.project,id:'project-'+n}};
    return {moduleId,snapshot:parseManifest(bytes(manifest))};
  });
  const a=make('a'),b=make('b'),p={workspaceVersion:1,workspace:{id:'large-reviewed-workspace',example:true},modules:[],links:[]};
  const left=bundle(repin(p,a),a),right=bundle(repin(p,b),b);
  const r=compareWorkspaceBundles(left,right);
  assert.equal(r.resources.modified.count,128);
  assert.equal(r.graphEdges.addedInstances,1280);assert.equal(r.graphEdges.removedInstances,1280);
  assert.equal(r.graphEdges.count,2560);assert.equal(r.graphEdges.rows.length,r.sampleLimit);assert.equal(r.graphEdges.truncated,true);
  assert.equal(r.impact.before,null);assert.equal(r.impact.after,null);assert.equal(r.impact.roots.count,128);
  assert.equal(group(r,'uncovered-both').count,128);
  assert.ok(Buffer.byteLength(JSON.stringify(r,null,2))<128*1024);
  assert.deepEqual(compareWorkspaceBundles(left,right),r);
});

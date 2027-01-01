import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,realpathSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,parseWorkspacePlanJson,serializeWorkspaceBundle,compareWorkspaceBundles,generateWorkspaceInspectorHtml,generateWorkspaceRevisionInspectorHtml,generateWorkspaceTaskInspectorHtml,parseWorkspaceBundle} from '../dist/index.js';
const fixture=fileURLToPath(new URL('../examples/workspace-map/',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const plan=parseWorkspacePlanJson(readFileSync(join(fixture,'workspace.json')));
const selections=['core','services','client'].map(moduleId=>({moduleId,snapshot:parseManifest(readFileSync(join(fixture,moduleId+'.json')))}));
const bundle=(p=plan,s=selections)=>Buffer.from(serializeWorkspaceBundle(p,s));
const model=html=>JSON.parse(html.match(/<script type="application\/json" id="workspace-data">([\s\S]*?)<\/script>/)[1]);
const repin=(p,s)=>({...p,modules:s.map(({moduleId,snapshot})=>({id:moduleId,projectId:snapshot.manifest.project.id,snapshotId:snapshot.snapshotId}))});

test('revision panel uses exact safe comparison with current graph, baseline inspector stays unchanged',()=>{
  const before=bundle(),next=structuredClone(plan);next.links=next.links.filter(l=>l.consumer.moduleId!=='client'||l.consumer.resourceId!=='inventory');
  const after=bundle(next),html=generateWorkspaceRevisionInspectorHtml(before,after),data=model(html);
  const comparison=compareWorkspaceBundles(before,after);
  assert.deepEqual(data.revision,comparison);assert.deepEqual(data.revision.impact.roots.rows,['client/inventory']);
  const current=model(generateWorkspaceInspectorHtml(next,selections));
  assert.deepEqual({report:data.report,nodes:data.nodes},current);
  assert.equal(Object.hasOwn(current,'revision'),false);
  assert.ok(!generateWorkspaceInspectorHtml(next,selections).includes('id="revision-panel"'));
  assert.ok(html.includes('id="revision-panel"'));assert.ok(html.includes("connect-src 'none'"));
  assert.ok(!html.includes(fixture));assert.ok(!html.includes('Authored example core'));
  assert.equal(data.revision.verifiedLive,false);
});
test('exact counts and sample cap retained for broad changes; removed roots and invalid side explicitly represented',()=>{
  const revised=selections.map(({moduleId,snapshot})=>({moduleId,snapshot:parseManifest(Buffer.from(JSON.stringify({...snapshot.manifest,
    resources:snapshot.manifest.resources.map(r=>({...r,version:'SECRET-OWNER-DATA',description:'SECRET-OWNER-DATA https://private.invalid'}))})))}));
  const html=generateWorkspaceRevisionInspectorHtml(bundle(),bundle(repin(plan,revised),revised)),r=model(html).revision;
  assert.equal(r.impact.roots.count,46);assert.equal(r.impact.roots.rows.length,24);assert.equal(r.impact.roots.truncated,true);
  assert.equal(r.resources.modified.count,46);assert.ok(!html.includes('SECRET-OWNER-DATA'));assert.ok(!html.includes('private.invalid'));
  const kept=selections.filter(s=>s.moduleId!=='client');
  const removed=repin({...plan,links:plan.links.filter(l=>l.consumer.moduleId!=='client'&&l.prerequisite.moduleId!=='client')},kept);
  const removedData=model(generateWorkspaceRevisionInspectorHtml(bundle(),bundle(removed,kept)));
  assert.equal(removedData.revision.resources.removed.count,14);
  assert.ok(removedData.revision.impact.roots.rows.includes('client/inventory'));
  assert.ok(!removedData.nodes.some(n=>n.id==='client/inventory'));
  const invalid=structuredClone(plan);invalid.links.push({...invalid.links[0]});
  const invalidData=model(generateWorkspaceRevisionInspectorHtml(bundle(),bundle(invalid)));
  assert.equal(invalidData.revision.graph.afterValid,false);assert.equal(invalidData.revision.impact.after,null);assert.notEqual(invalidData.revision.impact.before,null);
  assert.ok(Buffer.byteLength(html,'utf8')<512*1024);
});
test('actual optional CLI creates new report only, refuses mismatch/malformed baseline and preserves prior output',()=>{
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-revision-inspector-')));
  try{
    const before=join(dir,'previous Việt.json'),after=join(dir,'current.json'),out=join(dir,'compare.html');
    writeFileSync(before,bundle());writeFileSync(after,bundle());
    const run=(dest,base=before)=>spawnSync(process.execPath,[cli,'--inspect-workspace-bundle',after,dest,'--baseline',base],{cwd:dir,encoding:'utf8',timeout:10000});
    const created=run(out);assert.equal(created.status,0,created.stderr);
    const saved=readFileSync(out);assert.equal(model(saved.toString()).revision.impact.roots.count,0);assert.ok(!saved.toString().includes(dir));
    assert.equal(run(out).status,1);assert.deepEqual(readFileSync(out),saved);
    const bad=join(dir,'bad.json'),unwritten=join(dir,'no.html');
    for(const raw of [Buffer.from('broken'),bundle({...plan,workspace:{...plan.workspace,id:'other'}})]){
      writeFileSync(bad,raw);assert.equal(run(unwritten,bad).status,1);assert.equal(existsSync(unwritten),false);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('optional task panel uses the exact bounded workspace task report and does not affect existing modes',()=>{
  const current=bundle(),roots=['core/events','services/inventory'];
  const html=generateWorkspaceTaskInspectorHtml(current,roots),data=model(html);
  const expected=parseWorkspaceBundle(current).view.taskScope({rootIds:roots,maxRows:32,maxBytes:8192,maxTokens:2048});
  assert.deepEqual(data.taskScope,expected);
  assert.equal(expected.scope.totals.uniqueRelated,18);
  assert.deepEqual(data.taskScope.roots.map(r=>r.qualifiedId),roots);
  assert.ok(html.includes('id="task-panel"')&&html.includes("connect-src 'none'"));
  assert.ok(!html.includes(fixture));assert.ok(!html.includes('Authored example'));
  assert.equal(Object.hasOwn(model(generateWorkspaceInspectorHtml(plan,selections)),'taskScope'),false);
  assert.equal(Object.hasOwn(model(generateWorkspaceRevisionInspectorHtml(current,current)),'taskScope'),false);
  const both=model(generateWorkspaceTaskInspectorHtml(current,roots,current));
  assert.deepEqual(both.taskScope,expected);assert.equal(both.revision.impact.roots.count,0);
  const invalid=structuredClone(plan);invalid.links.push({...invalid.links[0]});
  const bad=model(generateWorkspaceTaskInspectorHtml(bundle(invalid),roots));assert.equal(bad.taskScope.scope,null);
  assert.throws(()=>generateWorkspaceTaskInspectorHtml(current,['core/missing']));
});
test('task roots CLI combines baseline, rejects invalid root arguments and preserves existing output',()=>{
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-task-inspector-')));
  try{
    const path=join(dir,'bundle.json'),out=join(dir,'scope.html'),none=join(dir,'none.html');writeFileSync(path,bundle());
    const run=(dest,options)=>spawnSync(process.execPath,[cli,'--inspect-workspace-bundle',path,dest,...options],{cwd:dir,encoding:'utf8',timeout:10000});
    const roots=['--task-roots','core/events','services/inventory'];
    assert.equal(run(out,[...roots,'--baseline',path]).status,0);
    const saved=readFileSync(out);assert.equal(model(saved.toString()).taskScope.scope.totals.uniqueRelated,18);
    assert.equal(run(out,roots).status,1);assert.deepEqual(readFileSync(out),saved);
    for(const invalid of [['--task-roots'],['--task-roots','core/missing'],['--task-roots','core/events','core/events'],[...roots,'--task-roots','core/clock']]){
      assert.equal(run(none,invalid).status,1);assert.equal(existsSync(none),false);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

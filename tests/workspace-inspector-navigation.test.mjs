import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,parseWorkspacePlanJson,captureSourceInventory,captureSourceNavigation,generateWorkspaceInspectorHtml,createWorkspaceView} from '../dist/index.js';
const fixture=fileURLToPath(new URL('../examples/workspace-map/',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const plan=parseWorkspacePlanJson(readFileSync(join(fixture,'workspace.json')));
const selections=['core','services','client'].map(moduleId=>({moduleId,snapshot:parseManifest(readFileSync(join(fixture,moduleId+'.json')))}));
const bytes=v=>Buffer.from(JSON.stringify(v)),clone=structuredClone;
const model=html=>JSON.parse(html.match(/<script type="application\/json" id="workspace-data">([\s\S]*?)<\/script>/)[1]);
async function staged(){
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-inspector-declarations-')));
  const paths=[],navigation=[];
  for(const moduleId of ['services','client']){
    const rootPath=join(dir,moduleId+' reviewed Việt');mkdirSync(rootPath);
    const root=realpathSync.native(rootPath);
    const selection=JSON.parse(readFileSync(join(fixture,'navigation',moduleId,'source-files.json'),'utf8'));
    for(const f of selection.files){const dest=join(root,f.path);mkdirSync(dirname(dest),{recursive:true});copyFileSync(join(fixture,'navigation',moduleId,f.path),dest);}
    const snap=selections.find(n=>n.moduleId===moduleId).snapshot;
    const inventory=await captureSourceInventory(snap,root,selection),index=await captureSourceNavigation(snap,root,inventory);
    const inventoryPath=join(dir,moduleId+' inventory.json'),indexPath=join(dir,moduleId+' index.json');
    writeFileSync(inventoryPath,bytes(inventory));writeFileSync(indexPath,bytes(index));
    navigation.push({moduleId,inventory,index});paths.push({moduleId,root,inventoryPath,indexPath});
  }
  return {dir,navigation,paths,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
test('optional exact reviewed declaration metadata matches workspace lookup, no source or machine paths, baseline model unchanged',async()=>{
  const f=await staged();
  try{
    const old=model(generateWorkspaceInspectorHtml(plan,selections));assert.equal(Object.hasOwn(old,'sourceNavigation'),false);
    const html=generateWorkspaceInspectorHtml(plan,selections,f.navigation),data=model(html),nav=data.sourceNavigation;
    assert.equal(nav.verifiedLive,false);assert.equal(nav.bindings.length,2);assert.equal(nav.files.length,2);
    assert.equal(nav.files.reduce((n,file)=>n+file.symbols.length,0),6);
    assert.deepEqual(nav.bindings.map(x=>x.moduleId),['client','services']);
    const view=createWorkspaceView(plan,selections,f.navigation),result=view.declarations({query:'DockInventory.reserveItem'});
    assert.deepEqual(nav.bindings,result.bindings);
    const fromHtml=nav.files.flatMap(file=>file.symbols.filter(s=>s.name==='reserveItem').map(s=>[file.moduleId,file.resourceId,file.id,file.path,s.startLine,s.endLine]));
    assert.deepEqual(fromHtml,[['client','inventory','inventory-code','src/inventory.ts',6,8],['services','inventory','inventory-code','src/inventory.ts',4,8]]);
    assert.deepEqual(fromHtml,result.rows.map(r=>[r.moduleId,r.resourceId,r.fileId,r.path,r.startLine,r.endLine]));
    assert.deepEqual({report:data.report,nodes:data.nodes},old);
    for(const secret of [f.dir,fixture,'service-ready','client-ready','this.reserved','this.pending'])assert.ok(!html.includes(secret),secret);
    assert.ok(Buffer.byteLength(html,'utf8')<512*1024);assert.match(html,/id="declaration-panel" hidden/);
    const reversed=generateWorkspaceInspectorHtml(plan,[...selections].reverse(),[...f.navigation].reverse());
    assert.equal(reversed,html);
  }finally{f.cleanup();}
});
test('wrong module, duplicate, malformed, incomplete and stale index artifacts refuse visual generation',async()=>{
  const f=await staged();
  try{
    const [service,client]=f.navigation;
    for(const navigation of [
      [{...service,moduleId:'core'}],[{...service,moduleId:'unknown'}],[service,service],
      [{...service,index:client.index}],[{...service,inventory:{}}],[{...service,inventory:{...service.inventory,complete:false}}],
    ]) assert.throws(()=>generateWorkspaceInspectorHtml(plan,selections,navigation));
    const tampered=clone(service.index);tampered.files[0].symbols[0].name='modified';
    assert.throws(()=>generateWorkspaceInspectorHtml(plan,selections,[{...service,index:tampered}]));
    const altered=clone(service.inventory);altered.files[0].path='../../outside.ts';
    assert.throws(()=>generateWorkspaceInspectorHtml(plan,selections,[{...service,inventory:altered}]));
  }finally{f.cleanup();}
});
test('actual CLI creates reviewed declaration HTML after source roots removed; invalid inputs no output; overwrite refused',async()=>{
  const f=await staged();
  try{
    const planPath=join(f.dir,'workspace.json');writeFileSync(planPath,bytes(plan));
    const pairs=selections.flatMap(s=>[s.moduleId,join(fixture,s.moduleId+'.json')]);
    const flags=f.paths.flatMap(n=>['--module-source',n.moduleId,n.inventoryPath,n.indexPath]);
    for(const item of f.paths)rmSync(item.root,{recursive:true,force:true});
    const run=(out,options=flags)=>spawnSync(process.execPath,[cli,'--inspect-workspace',planPath,out,...pairs,...options],{cwd:f.dir,encoding:'utf8',timeout:10000});
    const out=join(f.dir,'declarations Việt.html'),created=run(out);assert.equal(created.status,0,created.stderr);
    const raw=readFileSync(out);assert.equal(model(raw.toString()).sourceNavigation.bindings.length,2);
    assert.equal(run(out).status,1);assert.deepEqual(readFileSync(out),raw);
    const wrong=join(f.dir,'wrong.html');assert.equal(run(wrong,[...flags,'--module-source','services',f.paths[0].inventoryPath,f.paths[0].indexPath]).status,1);assert.ok(!existsSync(wrong));
    const bad=join(f.dir,'bad.html');writeFileSync(f.paths[0].indexPath,'{}');assert.equal(run(bad).status,1);assert.ok(!existsSync(bad));
    assert.deepEqual(readFileSync(out),raw);
  }finally{f.cleanup();}
});

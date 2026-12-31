import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,realpathSync,existsSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,parseWorkspacePlanJson,serializeWorkspaceBundle,parseWorkspaceBundle,MAX_WORKSPACE_BUNDLE_BYTES,captureSourceInventory,captureSourceNavigation,WORKSPACE_TOOL_NAMES,WorkspaceOutputs} from '../dist/index.js';
const fixture=fileURLToPath(new URL('../examples/workspace-map/',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const plan=parseWorkspacePlanJson(readFileSync(join(fixture,'workspace.json')));
const selections=['core','services','client'].map(moduleId=>({moduleId,snapshot:parseManifest(readFileSync(join(fixture,moduleId+'.json')))}));
const bytes=v=>Buffer.from(JSON.stringify(v));
const pairs=selections.flatMap(({moduleId})=>[moduleId,join(fixture,moduleId+'.json')]);
function stage(){
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-bundle-')));
  return {dir,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
const run=(f,args)=>spawnSync(process.execPath,[cli,...args],{cwd:f.dir,encoding:'utf8',timeout:10000});
async function session(entry,fn){
  const client=new Client({name:'workspace-bundle-test',version:'1.0.0'});
  try{await client.connect(new StdioClientTransport(entry));await fn(client);}
  finally{await client.close();}
}
function launch(f,path){
  const preview=run(f,['--workspace-bundle-host-config',path]);assert.equal(preview.status,0,preview.stderr);
  const entry=JSON.parse(preview.stdout).mcpServers['simcontext-workspace'];
  assert.deepEqual(entry,{command:process.execPath,args:[cli,'--workspace-bundle',path]});
  return entry;
}

test('portable bundle preserves exact plan pins and graph; independent of selection order',()=>{
  const output=serializeWorkspaceBundle(plan,selections),expected=serializeWorkspaceBundle(plan,[...selections].reverse());
  assert.equal(output,expected);
  const data=parseWorkspaceBundle(Buffer.from(output));
  assert.equal(data.verifiedLive,false);
  assert.deepEqual(data.view.capabilities,WORKSPACE_TOOL_NAMES);
  assert.equal(data.view.summary({}).selectedResources,46);
  assert.equal(data.bundleId,JSON.parse(output).bundleId);
  assert.deepEqual(data.view.impact({resourceId:'core/storage'}).impact.rows.filter(r=>r.relation==='direct-dependent').map(r=>r.qualifiedId),['services/inventory']);
  assert.ok(!output.includes(fixture));
  const reordered=JSON.parse(output);reordered.modules.reverse();
  assert.equal(parseWorkspaceBundle(bytes(reordered)).bundleId,data.bundleId);
});

test('bundle CLI exports exclusively, relocates and opens actual stdio + inspector with only one local input',{timeout:30000},async()=>{
  const f=stage();
  try{
    const out=join(f.dir,'bundle Việt.json');
    const args=['--export-workspace-bundle',join(fixture,'workspace.json'),out,...pairs];
    assert.equal(run(f,args).status,0);
    const saved=readFileSync(out);
    assert.equal(run(f,args).status,1);
    assert.deepEqual(readFileSync(out),saved);
    const folder=join(f.dir,'relocated');mkdirSync(folder);
    const moved=join(folder,'context.json');renameSync(out,moved);
    const report=run(f,['--check-workspace-bundle',moved]);assert.equal(report.status,0,report.stderr);
    const check=JSON.parse(report.stdout);
    assert.equal(check.graph.totalResources,46);assert.equal(check.verifiedLive,false);
    const html=join(f.dir,'report.html'),inspect=['--inspect-workspace-bundle',moved,html];
    assert.equal(run(f,inspect).status,0);
    assert.equal(run(f,inspect).status,1);
    const raw=readFileSync(html,'utf8');
    assert.ok(raw.includes('core/storage'));assert.ok(!raw.includes(f.dir));
    await session(launch(f,moved),async client=>{
      assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES].sort());
      // Once startup has completed, even removing input cannot alter the loaded snapshot.
      rmSync(moved);
      const result=await client.callTool({name:'get_workspace_summary',arguments:{}});
      assert.equal(result.isError??false,false);
      assert.equal(WorkspaceOutputs.get_workspace_summary.parse(result.structuredContent).selectedResources,46);
    });
  }finally{f.cleanup();}
});

test('malformed, changed, wrong binding, non-JSON and over-budget bundle is refused before output',()=>{
  const f=stage();
  try{
    const valid=JSON.parse(serializeWorkspaceBundle(plan,selections));
    const variants=[
      {...valid,command:'ignored'},
      {...valid,bundleVersion:2},
      {...valid,bundleId:'sha256:'+'0'.repeat(64)},
      {...valid,modules:valid.modules.slice(1)},
      {...valid,modules:[valid.modules[0],valid.modules[0],valid.modules[2]]},
      {...valid,modules:valid.modules.map((m,i)=>i===0?{...m,manifest:valid.modules[1].manifest}:m)},
      {...valid,plan:{...valid.plan,links:[]}},
      {...valid,navigation:[{moduleId:'core',inventory:{},index:{}}]},
    ];
    for(const variant of variants)assert.throws(()=>parseWorkspaceBundle(bytes(variant)),/Invalid reviewed workspace bundle/);
    assert.throws(()=>parseWorkspaceBundle(Buffer.from([0xff])),/Invalid/);
    assert.throws(()=>parseWorkspaceBundle(Buffer.alloc(MAX_WORKSPACE_BUNDLE_BYTES+1,32)),/Invalid/);
    const bad=join(f.dir,'invalid.json'),html=join(f.dir,'no-report.html');writeFileSync(bad,bytes(variants[6]));
    assert.equal(run(f,['--check-workspace-bundle',bad]).status,1);
    assert.equal(run(f,['--inspect-workspace-bundle',bad,html]).status,1);assert.equal(existsSync(html),false);
    assert.equal(run(f,['--workspace-bundle-host-config',bad]).status,1);
  }finally{f.cleanup();}
});

test('explicit reviewed source coverage and line metadata survives bundle without source files',{timeout:30000},async()=>{
  const f=stage();
  try{
    const navigation=[],navArgs=[];
    for(const moduleId of ['services','client']){
      const snapshot=selections.find(s=>s.moduleId===moduleId).snapshot;
      const root=realpathSync.native(join(fixture,'navigation',moduleId));
      const reviewed=JSON.parse(readFileSync(join(root,'source-files.json'),'utf8'));
      const inventory=await captureSourceInventory(snapshot,root,reviewed),index=await captureSourceNavigation(snapshot,root,inventory);
      navigation.push({moduleId,inventory,index});
      const inv=join(f.dir,moduleId+'-inventory.json'),idx=join(f.dir,moduleId+'-index.json');
      writeFileSync(inv,bytes(inventory));writeFileSync(idx,bytes(index));
      navArgs.push('--module-source',moduleId,inv,idx);
    }
    const bundle=join(f.dir,'indexed.json');
    const exported=run(f,['--export-workspace-bundle',join(fixture,'workspace.json'),bundle,...pairs,...navArgs]);
    assert.equal(exported.status,0,exported.stderr);
    const content=readFileSync(bundle,'utf8');
    assert.equal(content,serializeWorkspaceBundle(plan,selections,navigation));
    assert.ok(!content.includes(fixture));
    assert.ok(!content.includes(f.dir));
    assert.throws(()=>serializeWorkspaceBundle(plan,selections,[{...navigation[0],index:navigation[1].index}]));
    // Original selected index files are unnecessary after exporting the bundle.
    for(const p of navArgs.filter(p=>p.endsWith('.json')))rmSync(p);
    await session(launch(f,bundle),async client=>{
      assert.ok((await client.listTools()).tools.some(t=>t.name==='search_workspace_declarations'));
      const result=await client.callTool({name:'search_workspace_declarations',arguments:{query:'DockInventory.reserveItem'}});
      const data=WorkspaceOutputs.search_workspace_declarations.parse(result.structuredContent);
      assert.deepEqual(data.rows.map(r=>[r.qualifiedResourceId,r.startLine,r.endLine]),[['client/inventory',6,8],['services/inventory',4,8]]);
      assert.equal(data.verifiedLive,false);assert.equal(data.indexedModules,2);
    });
    const html=join(f.dir,'index.html');assert.equal(run(f,['--inspect-workspace-bundle',bundle,html]).status,0);
    const htmlData=JSON.parse(readFileSync(html,'utf8').match(/<script type="application\/json" id="workspace-data">([\s\S]*?)<\/script>/)[1]);
    assert.deepEqual(htmlData.sourceNavigation.bindings.map(b=>b.moduleId),['client','services']);
  }finally{f.cleanup();}
});

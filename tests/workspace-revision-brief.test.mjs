import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,realpathSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,parseWorkspacePlanJson,serializeWorkspaceBundle,compareWorkspaceBundles,createWorkspaceRevisionBrief,captureSourceInventory,captureSourceNavigation,WorkspaceOutputs,WORKSPACE_TOOL_NAMES,TOOL_NAMES,countTokens} from '../dist/index.js';
const fixture=fileURLToPath(new URL('../examples/workspace-map/',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const plan=parseWorkspacePlanJson(readFileSync(join(fixture,'workspace.json')));
const selections=['core','services','client'].map(moduleId=>({moduleId,snapshot:parseManifest(readFileSync(join(fixture,moduleId+'.json')))}));
const tool='get_workspace_revision_brief';
const bundle=(p=plan,s=selections,n=[])=>Buffer.from(serializeWorkspaceBundle(p,s,n));
const stage=()=>realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-revision-brief-')));
const run=(args,cwd)=>spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8',timeout:10000});
async function session(args,cwd,fn){
  const c=new Client({name:'workspace-revision-brief-test',version:'1.0.0'});
  try{await c.connect(new StdioClientTransport({command:process.execPath,args:[cli,...args],cwd}));await fn(c);}
  finally{await c.close();}
}
async function query(c,args={}){
  const r=await c.callTool({name:tool,arguments:args});
  assert.equal(r.isError??false,false,r.content[0]?.text);
  const data=WorkspaceOutputs[tool].parse(r.structuredContent);
  assert.deepEqual(JSON.parse(r.content[0].text),data);
  const payload=JSON.stringify(data.rows);
  assert.equal(data.projectedBytes,Buffer.byteLength(payload,'utf8'));assert.equal(data.exactTokens,countTokens(payload));
  assert.equal(data.returnedRows,data.rows.length);assert.equal(data.truncated,data.returnedRows<data.matchedRows);
  assert.equal(data.budgetTruncated,data.returnedRows<data.availableSampleRows);assert.equal(data.comparisonTruncated,data.availableSampleRows<data.matchedRows);
  return data;
}

test('optional baseline capability is absent by default and preserves single-manifest and pair modes',{timeout:30000},async()=>{
  const dir=stage();
  try{
    const current=join(dir,'current.json');writeFileSync(current,bundle());
    await session(['--workspace-bundle',current],dir,async c=>{
      assert.deepEqual((await c.listTools()).tools.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES].sort());
    });
    await session(['--workspace',join(fixture,'workspace.json'),...selections.flatMap(s=>[s.moduleId,join(fixture,s.moduleId+'.json')])],dir,async c=>{
      assert.deepEqual((await c.listTools()).tools.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES].sort());
    });
    await session(['--manifest',join(fixture,'core.json')],dir,async c=>{
      assert.deepEqual((await c.listTools()).tools.map(t=>t.name).sort(),[...TOOL_NAMES].sort());
    });
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('real method-only change appears through startup-selected baseline, exact source coverage and bounded MCP rows',{timeout:30000},async()=>{
  const dir=stage();
  try{
    const navigation=[];
    for(const moduleId of ['services','client']){
      const root=join(dir,moduleId);mkdirSync(root);
      const reviewed=JSON.parse(readFileSync(join(fixture,'navigation',moduleId,'source-files.json'),'utf8'));
      for(const f of reviewed.files){const dest=join(root,f.path);mkdirSync(dirname(dest),{recursive:true});copyFileSync(join(fixture,'navigation',moduleId,f.path),dest);}
      const snapshot=selections.find(s=>s.moduleId===moduleId).snapshot;
      const inventory=await captureSourceInventory(snapshot,root,reviewed),index=await captureSourceNavigation(snapshot,root,inventory);
      navigation.push({moduleId,root,reviewed,snapshot,inventory,index});
    }
    const nav=navigation.map(({moduleId,inventory,index})=>({moduleId,inventory,index}));
    const before=join(dir,'before Việt.json'),after=join(dir,'after Việt.json');writeFileSync(before,bundle(plan,selections,nav));
    const service=navigation[0],path=join(service.root,service.reviewed.files[0].path),body=readFileSync(path,'utf8'),edited=body.replace('return true;','return false;');
    assert.notEqual(edited,body);writeFileSync(path,edited);
    const inventory=await captureSourceInventory(service.snapshot,service.root,service.reviewed),index=await captureSourceNavigation(service.snapshot,service.root,inventory);
    writeFileSync(after,bundle(plan,selections,[{moduleId:'services',inventory,index},nav[1]]));
    const expected=compareWorkspaceBundles(readFileSync(before),readFileSync(after));
    for(const n of navigation)rmSync(n.root,{recursive:true,force:true});
    const preview=run(['--workspace-bundle-host-config',after,'--baseline',before],dir);
    assert.equal(preview.status,0,preview.stderr);
    const entry=JSON.parse(preview.stdout).mcpServers['simcontext-workspace'];
    assert.deepEqual(entry,{command:process.execPath,args:[cli,'--workspace-bundle',after,'--baseline',before]});
    const args=entry.args.slice(1);
    await session(args,dir,async c=>{
      assert.deepEqual((await c.listTools()).tools.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES,'search_workspace_declarations',tool].sort());
      // Both selected artifacts are loaded already; deleting them cannot refresh the session.
      rmSync(before);rmSync(after);
      const roots=await query(c,{category:'roots'});
      assert.deepEqual(roots.rows,[{kind:'root',qualifiedId:'services/inventory'}]);
      assert.equal(roots.beforePlanId,roots.afterPlanId);assert.notEqual(roots.beforeBundleId,roots.afterBundleId);
      assert.equal(roots.beforeBundleId,expected.beforeBundleId);assert.equal(roots.afterBundleId,expected.afterBundleId);
      assert.equal(roots.rootCount,1);assert.equal(roots.verifiedLive,false);
      const impact=await query(c,{category:'after-impact'});
      assert.equal(impact.matchedRows,expected.impact.after.totalAffected);
      assert.ok(impact.rows.some(r=>r.qualifiedId==='client/inventory'&&r.relation==='direct-dependent'&&r.side==='after'));
      const source=await query(c,{category:'source',maxRows:32,maxBytes:8192,maxTokens:2048});
      assert.equal(source.matchedRows,46);assert.equal(source.availableSampleRows,26);assert.equal(source.comparisonTruncated,true);
      assert.deepEqual(source.sourceCoverage.groups.filter(g=>g.count>0),[{status:'changed',count:1},{status:'matching-selected',count:1},{status:'uncovered-both',count:44}]);
      assert.ok(source.rows.some(r=>r.qualifiedId==='services/inventory'&&r.status==='changed'&&r.contentChanged===1));
      assert.ok(source.rows.some(r=>r.qualifiedId==='client/inventory'&&r.status==='matching-selected'));
      const tight=await query(c,{category:'source',maxRows:1,maxBytes:128,maxTokens:32});
      assert.equal(tight.matchedRows,46);assert.equal(tight.budgetTruncated,true);assert.ok(tight.returnedRows<=1&&tight.projectedBytes<=128&&tight.exactTokens<=32);
      assert.ok(!JSON.stringify(tight).includes(dir));assert.ok(!JSON.stringify(source).includes('return false;'));
      const denied=await c.callTool({name:tool,arguments:{path:'../secret.json'}});assert.equal(denied.isError,true);
      assert.deepEqual(await query(c,{category:'roots'}),roots);
    });
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('invalid graph withholds only that side, malformed baseline and wrong workspace refuse before preview/startup',{timeout:30000},async()=>{
  const dir=stage();
  try{
    const before=join(dir,'before.json'),after=join(dir,'after.json'),bad=join(dir,'bad.json');writeFileSync(before,bundle());
    const invalid=structuredClone(plan);invalid.links.push({...invalid.links[0]});writeFileSync(after,bundle(invalid));
    await session(['--workspace-bundle',after,'--baseline',before],dir,async c=>{
      const r=await query(c,{category:'after-impact'});assert.equal(r.graph.afterValid,false);assert.equal(r.afterImpact,null);
      assert.equal(r.matchedRows,0);assert.deepEqual(r.rows,[]);assert.notEqual(r.beforeImpact,null);
    });
    for(const raw of [Buffer.from('invalid'),bundle({...plan,workspace:{...plan.workspace,id:'other'}})]){
      writeFileSync(bad,raw);
      for(const flag of ['--workspace-bundle-host-config','--workspace-bundle']){
        const refused=run([flag,after,'--baseline',bad],dir);assert.equal(refused.status,1,refused.stderr);assert.equal(refused.stdout,'');
      }
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('large change set reports complete category counts distinct from comparison and projection caps',()=>{
  const before=bundle();
  const changed=selections.map(({moduleId,snapshot})=>({moduleId,snapshot:parseManifest(Buffer.from(JSON.stringify({...snapshot.manifest,
    resources:snapshot.manifest.resources.map(r=>({...r,version:'changed'}))})))}));
  const repinned={...plan,modules:changed.map(s=>({id:s.moduleId,projectId:s.snapshot.manifest.project.id,snapshotId:s.snapshot.snapshotId}))};
  const brief=createWorkspaceRevisionBrief(before,bundle(repinned,changed));
  const roots=brief({category:'roots',maxRows:32,maxBytes:8192,maxTokens:2048});
  assert.equal(roots.matchedRows,46);assert.equal(roots.availableSampleRows,24);assert.equal(roots.returnedRows,24);
  assert.equal(roots.comparisonTruncated,true);assert.equal(roots.budgetTruncated,false);
  const tiny=brief({category:'roots',maxRows:1,maxBytes:128,maxTokens:32});
  assert.equal(tiny.matchedRows,46);assert.equal(tiny.availableSampleRows,24);assert.equal(tiny.budgetTruncated,true);
  assert.equal(tiny.returnedRows,1);assert.equal(tiny.rootCount,46);assert.equal(tiny.resources.modified,46);
  const all=brief();assert.equal(all.matchedRows,92);assert.equal(all.availableSampleRows,48);
  assert.throws(()=>brief({category:'unexpected'}));
});

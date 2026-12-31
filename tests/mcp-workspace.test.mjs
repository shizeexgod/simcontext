import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,parseWorkspacePlanJson,createWorkspaceView,checkWorkspacePlan,analyzeWorkspaceImpact,WorkspaceOutputs,WORKSPACE_TOOL_NAMES,WORKSPACE_CONTRACT_VERSION,TOOL_NAMES,countTokens} from '../dist/index.js';
const fixture=fileURLToPath(new URL('../examples/workspace-map/',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const plan=parseWorkspacePlanJson(readFileSync(join(fixture,'workspace.json')));
const selections=['core','services','client'].map(moduleId=>({moduleId,snapshot:parseManifest(readFileSync(join(fixture,moduleId+'.json')))}));
const bytes=v=>Buffer.from(JSON.stringify(v));
const clone=structuredClone;
const run=(dir,args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:10000});
const planId=checkWorkspacePlan(plan,selections).workspacePlanId;
function stage(){
  const dir=mkdtempSync(join(tmpdir(),'simcontext-workspace-mcp-'));
  const planPath=join(dir,'reviewed workspace Việt.json');
  writeFileSync(planPath,bytes(plan));
  const pairs=selections.flatMap(({moduleId,snapshot})=>{
    const path=join(dir,moduleId+' reviewed.json');writeFileSync(path,bytes(snapshot.manifest));return [moduleId,path];
  });
  return {dir,planPath,pairs,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
const workspaceArgs=f=>['--workspace',f.planPath,...f.pairs];
async function session(f,args,fn,mode='auto'){
  const client=new Client({name:'reviewed-workspace-test',version:'1.0.0'},{versionNegotiation:{mode}});
  try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,...args],cwd:f.dir}));
    await fn(client);
  }finally{await client.close();}
}
async function call(client,name,args={}){
  const result=await client.callTool({name,arguments:args});
  assert.equal(result.isError??false,false,result.content[0]?.text);
  const parsed=WorkspaceOutputs[name].parse(result.structuredContent);
  assert.deepEqual(JSON.parse(result.content[0].text),parsed);
  assert.equal(parsed.verifiedLive,false);
  assert.equal(parsed.source,'reviewed-workspace');
  assert.equal(parsed.contractVersion,WORKSPACE_CONTRACT_VERSION);
  return parsed;
}
function budget(result,maxRows,maxBytes,maxTokens){
  const payload=JSON.stringify(result.rows);
  assert.equal(result.projectedBytes,Buffer.byteLength(payload,'utf8'));
  assert.equal(result.exactTokens,countTokens(payload));
  assert.equal(result.returnedRows,result.rows.length);
  assert.equal(result.truncated,result.returnedRows<result.matchedRows);
  assert.ok(result.rows.length<=maxRows&&result.projectedBytes<=maxBytes&&result.exactTokens<=maxTokens);
}

test('separate reviewed workspace session advertises only workspace tools; default and pinned v1 clients unchanged',{timeout:30000},async()=>{
  const f=stage();
  try{
    const preview=run(f.dir,['--workspace-host-config',f.planPath,...f.pairs]);assert.equal(preview.status,0,preview.stderr);
    const entry=JSON.parse(preview.stdout).mcpServers['simcontext-workspace'];
    assert.deepEqual(entry,{command:process.execPath,args:[cli,...workspaceArgs(f)]});
    await session(f,entry.args.slice(1),async client=>{
      const listed=(await client.listTools()).tools;
      assert.deepEqual(listed.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES].sort());
      assert.ok(listed.every(t=>t.annotations.readOnlyHint&&t.annotations.openWorldHint===false));
      const summary=await call(client,'get_workspace_summary');
      assert.equal(summary.workspacePlanId,planId);assert.equal(summary.graphValid,true);
      assert.equal(summary.selectedModules,3);assert.equal(summary.selectedResources,46);
      assert.equal(summary.health.loadableResources,46);assert.equal(summary.health.blockedResources,0);
      assert.equal(summary.matchedRows,3);
      assert.deepEqual(summary.rows.map(x=>x.id),['client','core','services']);
      for(const row of summary.rows)assert.equal(row.snapshotId,plan.modules.find(m=>m.id===row.id).snapshotId);
      budget(summary,12,4096,700);
      assert.ok(!JSON.stringify(summary).includes(f.dir));
      assert.ok(!JSON.stringify(summary).includes('Authored example'));
      assert.ok(!Object.hasOwn(summary,'loadOrder'));
    },'legacy');
    for(const args of [['--demo'],['--manifest',f.pairs[1]]])await session(f,args,async client=>{
      assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...TOOL_NAMES].sort());
    });
  }finally{f.cleanup();}
});

test('actual MCP exact qualified navigation and known cross-module impact under independent projection budgets',{timeout:30000},async()=>{
  const f=stage();
  try{
    await session(f,workspaceArgs(f),async client=>{
      const summary=await call(client,'get_workspace_summary',{maxRows:1,maxBytes:4096,maxTokens:700});
      assert.equal(summary.returnedRows,1);assert.equal(summary.truncated,true);
      budget(summary,1,4096,700);
      const duplicate=await call(client,'search_workspace_resources',{query:'inventory'});
      assert.deepEqual(duplicate.rows.map(r=>r.qualifiedId),['client/inventory','services/inventory']);
      const filtered=await call(client,'search_workspace_resources',{query:'inventory',moduleIds:['services']});
      assert.deepEqual(filtered.rows.map(r=>r.qualifiedId),['services/inventory']);
      const exact=await call(client,'search_workspace_resources',{query:'CORE/STORAGE'});
      assert.equal(exact.rows[0].qualifiedId,'core/storage');
      const overlap=await call(client,'search_workspace_resources',{query:'core',maxRows:3,maxBytes:8192,maxTokens:2048});
      assert.deepEqual(overlap.rows.map(r=>r.qualifiedId),['client/core','core/core','services/core']);
      budget(overlap,3,8192,2048);
      const narrow=await call(client,'search_workspace_resources',{query:'core',maxRows:32,maxBytes:128,maxTokens:2048});
      budget(narrow,32,128,2048);assert.ok(narrow.truncated);
      const tokens=await call(client,'search_workspace_resources',{query:'core',maxRows:32,maxBytes:8192,maxTokens:32});
      budget(tokens,32,8192,32);assert.ok(tokens.truncated);
      const impact=await call(client,'analyze_workspace_impact',{resourceId:'core/storage',maxRows:32,maxBytes:8192,maxTokens:2048});
      assert.equal(impact.graphValid,true);assert.equal(impact.workspacePlanId,planId);
      const actual=analyzeWorkspaceImpact(plan,selections,'core/storage').impact;
      assert.deepEqual(impact.impact.totals,{directPrerequisites:1,transitivePrerequisites:6,directDependents:1,transitiveDependents:6});
      assert.deepEqual(impact.impact.rows.filter(r=>r.relation==='direct-dependent').map(r=>r.qualifiedId),actual.directlyAffected);
      assert.deepEqual(impact.impact.rows.filter(r=>r.relation==='transitive-dependent').map(r=>r.qualifiedId),actual.transitivelyAffected);
      assert.equal(impact.impact.returnedRows,14);budget(impact.impact,32,8192,2048);
      const clientJobs=await call(client,'analyze_workspace_impact',{resourceId:'client/jobs',maxRows:32,maxBytes:8192,maxTokens:2048});
      const servicesJobs=await call(client,'analyze_workspace_impact',{resourceId:'services/jobs',maxRows:32,maxBytes:8192,maxTokens:2048});
      assert.equal(clientJobs.impact.totals.directDependents,0);
      assert.equal(clientJobs.impact.totals.transitiveDependents,0);
      assert.deepEqual(servicesJobs.impact.rows.filter(r=>r.relation==='direct-dependent').map(r=>r.qualifiedId),['client/jobs','services/tutorial']);
      assert.ok(impact.impact.rows.some(r=>r.relation==='direct-dependent'&&r.qualifiedId==='services/inventory'));
      assert.ok(impact.impact.rows.some(r=>r.relation==='transitive-dependent'&&r.qualifiedId==='client/inventory'));
      const limited=await call(client,'analyze_workspace_impact',{resourceId:'core/storage',maxRows:2,maxBytes:8192,maxTokens:2048});
      assert.deepEqual(limited.impact.totals,impact.impact.totals);
      assert.deepEqual(limited.impact.rows.map(r=>r.relation),['direct-prerequisite','direct-dependent']);
      assert.equal(limited.impact.matchedRows,14);budget(limited.impact,2,8192,2048);
      const byteLimited=await call(client,'analyze_workspace_impact',{resourceId:'core/storage',maxRows:32,maxBytes:128,maxTokens:2048});
      budget(byteLimited.impact,32,128,2048);assert.ok(byteLimited.impact.truncated);
      const tokenLimited=await call(client,'analyze_workspace_impact',{resourceId:'core/storage',maxRows:32,maxBytes:8192,maxTokens:32});
      budget(tokenLimited.impact,32,8192,32);assert.ok(tokenLimited.impact.truncated);
      for(const [tool,args] of [
        ['search_workspace_resources',{query:'core',moduleIds:['unknown']}],
        ['search_workspace_resources',{query:'core',path:f.planPath}],
        ['search_workspace_resources',{query:'core',moduleIds:['core','core']}],
        ['analyze_workspace_impact',{resourceId:'core'}],
        ['analyze_workspace_impact',{resourceId:'jobs'}],
        ['analyze_workspace_impact',{resourceId:'core/missing'}],
        ['analyze_workspace_impact',{resourceId:'core/storage',maxBytes:8193}],
        ['get_workspace_summary',{maxTokens:2049}],
      ]){
        const invalid=await client.callTool({name:tool,arguments:args});
        assert.equal(invalid.isError,true);
        assert.ok(!JSON.stringify(invalid).includes(f.planPath));
      }
      // Selected artifacts are only read at startup; later removal does not alter the lookup.
      rmSync(f.planPath);for(const path of f.pairs.filter((_,i)=>i%2===1))rmSync(path);
      assert.deepEqual(await call(client,'search_workspace_resources',{query:'inventory'}),duplicate);
      assert.deepEqual(await call(client,'analyze_workspace_impact',{resourceId:'core/storage',maxRows:32,maxBytes:8192,maxTokens:2048}),impact);
    });
    assert.equal(run(f.dir,['--workspace-host-config',f.planPath,...f.pairs]).status,1);
  }finally{f.cleanup();}
});

test('invalid reviewed graph remains inspectable but impact null; malformed pin or selection refuses startup',{timeout:30000},async()=>{
  const f=stage();
  try{
    const invalid=clone(plan);invalid.links.push({consumer:{moduleId:'core',resourceId:'core'},prerequisite:{moduleId:'client',resourceId:'core'}});
    writeFileSync(f.planPath,bytes(invalid));
    await session(f,workspaceArgs(f),async client=>{
      const summary=await call(client,'get_workspace_summary');
      assert.equal(summary.graphValid,false);assert.equal(summary.health.cycleCount,1);assert.equal(summary.health.blockedResources,46);
      assert.equal((await call(client,'search_workspace_resources',{query:'core/core'})).rows[0].blocked,true);
      const impact=await call(client,'analyze_workspace_impact',{resourceId:'core/storage'});
      assert.equal(impact.graphValid,false);assert.equal(impact.impact,null);assert.equal(impact.health.cycleCount,1);
    });
    const wrong=clone(plan);wrong.modules[0].snapshotId='sha256:'+'0'.repeat(64);
    writeFileSync(f.planPath,bytes(wrong));
    for(const command of ['--workspace','--workspace-host-config']){
      const rejected=run(f.dir,[command,f.planPath,...f.pairs]);
      assert.equal(rejected.status,1,rejected.stderr);assert.equal(rejected.stdout,'');
      assert.ok(!rejected.stderr.includes(f.dir));
    }
    writeFileSync(f.planPath,bytes(plan));
    for(const args of [['--workspace-host-config',f.planPath,...f.pairs.slice(0,4)],['--workspace-host-config',f.planPath,'core',f.pairs[3],...f.pairs.slice(2)]]){
      const rejected=run(f.dir,args);assert.equal(rejected.status,1,rejected.stderr);assert.equal(rejected.stdout,'');
    }
  }finally{f.cleanup();}
});

test('in-process workspace view clones caller artifacts and returns new validated rows',()=>{
  const raw=clone(plan),selected=clone(selections),view=createWorkspaceView(raw,selected);
  const before=view.summary();
  raw.modules[0].projectId='changed';selected[0].snapshot.manifest.resources[0].id='changed';
  const summary=view.summary();
  assert.deepEqual(summary,before);
  summary.rows[0].id='mutated';
  assert.deepEqual(view.summary(),before);
  const found=view.search({query:'core/storage'});found.rows[0].resourceId='mutated';
  assert.equal(view.search({query:'core/storage'}).rows[0].resourceId,'storage');
});

test('maximum reviewed workspace retains exact health and match counts without exposing an oversized graph dump',()=>{
  const p={workspaceVersion:1,workspace:{id:'bounded-mcp-workspace',example:true},modules:[],links:[]},selected=[];
  for(let i=0;i<4;i++){
    const m=clone(selections[0].snapshot.manifest);m.project.id='bounded-'+i;
    m.resources=Array.from({length:32},(_,j)=>({id:'resource-'+j,kind:'shared',version:'1',description:'Not returned',dependencies:Array.from({length:10},(_,k)=>'absent-'+k)}));
    m.config.resources=m.resources.map(r=>r.id);
    const snapshot=parseManifest(bytes(m)),id='module-'+i;
    p.modules.push({id,projectId:m.project.id,snapshotId:snapshot.snapshotId});selected.push({moduleId:id,snapshot});
  }
  const view=createWorkspaceView(p,selected),summary=view.summary();
  assert.equal(summary.selectedResources,128);assert.equal(summary.health.missingDependencyCount,1280);
  assert.equal(summary.health.blockedResources,128);assert.equal(summary.graphValid,false);
  const matches=view.search({query:'resource',maxRows:32,maxBytes:8192,maxTokens:2048});
  assert.equal(matches.matchedRows,128);assert.equal(matches.truncated,true);
  budget(matches,32,8192,2048);
  assert.ok(Buffer.byteLength(JSON.stringify(matches),'utf8')<10_000);
  assert.equal(view.impact({resourceId:'module-0/resource-0'}).impact,null);
  assert.ok(!JSON.stringify(matches).includes('Not returned'));
});

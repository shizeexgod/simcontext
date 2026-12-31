import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,captureSourceInventory,captureSourceNavigation,searchSourceNavigation,captureHandoff,SnapshotAdapter,Outputs,TOOL_NAMES,OPTIONAL_TOOL_NAMES,countTokens} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const fixture=fileURLToPath(new URL('../examples/source-navigation/',import.meta.url));
const snapshot=parseManifest(readFileSync(new URL('../examples/harbor-project.json',import.meta.url)));
const selection=JSON.parse(readFileSync(join(fixture,'source-files.json'),'utf8'));
const bytes=v=>Buffer.from(JSON.stringify(v));
const tool='search_source_declarations';
const run=(dir,args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:10000});
function stage(){
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-mcp-source-nav-')));
  const original=join(dir,'reviewed root Việt');mkdirSync(original);
  const root=realpathSync.native(original);
  for(const f of selection.files){const dest=join(root,f.path);mkdirSync(dirname(dest),{recursive:true});copyFileSync(join(fixture,f.path),dest);}
  const manifest=join(dir,'context Việt.json'),inventory=join(dir,'inventory Việt.json'),index=join(dir,'index Việt.json');
  writeFileSync(manifest,bytes(snapshot.manifest));
  return {dir,root,manifest,inventory,index,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
async function artifacts(f,files=selection){
  const inventory=await captureSourceInventory(snapshot,f.root,files),index=await captureSourceNavigation(snapshot,f.root,inventory);
  return {inventory,index};
}
function writeArtifacts(f,data){writeFileSync(f.inventory,bytes(data.inventory));writeFileSync(f.index,bytes(data.index));}
async function session(f,args,fn,mode='auto'){
  const client=new Client({name:'reviewed-source-navigation-test',version:'1.0.0'},{versionNegotiation:{mode}});
  try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,...args],cwd:f.dir}));
    await fn(client);
  }finally{await client.close();}
}
async function query(client,args){
  const result=await client.callTool({name:tool,arguments:args});
  assert.equal(result.isError??false,false,result.content[0]?.text);
  const parsed=Outputs.search_source_declarations.parse(result.structuredContent);
  assert.deepEqual(JSON.parse(result.content[0].text),parsed);
  assert.equal(parsed.snapshotId,snapshot.snapshotId);
  return parsed.data;
}
const navArgs=f=>['--source-navigation',f.inventory,f.index];

test('legacy and absent-artifact sessions retain original capabilities; direct SDK refuses unavailable navigation',{timeout:30000},async()=>{
  const f=stage();
  try{
    assert.deepEqual(OPTIONAL_TOOL_NAMES,[tool]);
    const adapter=new SnapshotAdapter(snapshot);
    assert.deepEqual(adapter.capabilities,TOOL_NAMES);
    await assert.rejects(adapter.invoke(tool,{query:'addItem',maxResults:8,maxBytes:4096,maxTokens:700},new AbortController().signal));
    for(const args of [['--demo'],['--manifest',f.manifest]])await session(f,args,async client=>{
      assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...TOOL_NAMES].sort());
      // An absent tool is not advertised; hosts may raise protocol errors or return an error result.
      try {const result=await client.callTool({name:tool,arguments:{query:'addItem'}});assert.equal(result.isError,true);}
      catch(error){assert.match(String(error),/tool|invalid|not found/i);}
    });
  }finally{f.cleanup();}
});

test('explicit startup artifacts advertise one new read-only tool; query returns known method span and filtered results',{timeout:30000},async()=>{
  const f=stage();
  try{
    const data=await artifacts(f);writeArtifacts(f,data);
    const preview=run(f.dir,['--host-config',f.manifest,...navArgs(f)]);
    assert.equal(preview.status,0,preview.stderr);
    const entry=JSON.parse(preview.stdout).mcpServers.simcontext;
    assert.deepEqual(entry,{command:process.execPath,args:[cli,'--manifest',f.manifest,...navArgs(f)]});
    await session(f,entry.args.slice(1),async client=>{
      const listed=(await client.listTools()).tools;
      assert.deepEqual(listed.map(t=>t.name).sort(),[...TOOL_NAMES,tool].sort());
      assert.equal(listed.find(t=>t.name===tool).annotations.readOnlyHint,true);
      const info=Outputs.get_project_info.parse((await client.callTool({name:'get_project_info',arguments:{}})).structuredContent).data;
      assert.deepEqual(info.capabilities,[...TOOL_NAMES,tool]);
      const found=await query(client,{query:'HarborInventory.addItem',resourceIds:['inventory']});
      assert.equal(found.verifiedLive,false);
      assert.equal(found.indexId,data.index.indexId);assert.equal(found.inventoryId,data.inventory.inventoryId);
      assert.deepEqual(found.matches,searchSourceNavigation(snapshot,data.inventory,data.index,'HarborInventory.addItem').matches);
      assert.deepEqual([found.matches[0].path,found.matches[0].startLine,found.matches[0].endLine],['src/inventory.ts',19,24]);
      assert.equal((await query(client,{query:'addItem',resourceIds:['jobs']})).matched,0);
      assert.equal((await query(client,{query:'startJob',resourceIds:['jobs']})).matches[0].language,'javascript');
      assert.equal((await query(client,{query:'ƯỚCLƯỢNG'.normalize('NFD')})).matches[0].name,'ƯớcLượng');
      const serialized=JSON.stringify(found);
      assert.ok(!serialized.includes(f.root));assert.ok(!serialized.includes('return true'));
      for(const payload of [{query:'addItem',path:f.inventory},{query:'addItem',resourceIds:['unknown']},{query:'addItem',resourceIds:['inventory','inventory']},{query:'addItem',maxBytes:8193},{query:'addItem',maxTokens:2049}]){
        const invalid=await client.callTool({name:tool,arguments:payload});
        assert.equal(invalid.isError,true);
        assert.ok(!JSON.stringify(invalid).includes(f.inventory));
      }
      const brief=Outputs.get_agent_briefing.parse((await client.callTool({name:'get_agent_briefing',arguments:{}})).structuredContent).data;
      assert.equal(Object.hasOwn(brief,'handoff'),false);
      assert.equal(Object.hasOwn(brief,'sourceNavigation'),false);
      // No re-open of selected artifacts or source even after their removal.
      rmSync(f.root,{recursive:true,force:true});writeFileSync(f.inventory,'{}');writeFileSync(f.index,'{}');
      assert.deepEqual(await query(client,{query:'HarborInventory.addItem',resourceIds:['inventory']}),found);
    },'legacy');
    assert.equal(run(f.dir,['--host-config',f.manifest,...navArgs(f)]).status,1);
  }finally{f.cleanup();}
});

test('whole declaration results obey exact independent byte, token and count caps',{timeout:30000},async()=>{
  const f=stage();
  try{
    const src=join(f.root,'src','inventory.ts');
    writeFileSync(src,Array.from({length:30},(_,i)=>'export function tìmKiếm'+i+'() { return '+i+'; }').join('\n'));
    const data=await artifacts(f);writeArtifacts(f,data);
    await session(f,['--manifest',f.manifest,...navArgs(f)],async client=>{
      const base={query:'tìmkiếm',resourceIds:['inventory']};
      const wide=await query(client,{...base,maxResults:20,maxBytes:8192,maxTokens:2048});
      assert.equal(wide.matched,30);assert.equal(wide.returned,20);
      const count=await query(client,{...base,maxResults:2,maxBytes:8192,maxTokens:2048});
      assert.equal(count.returned,2);
      const byteLimited=await query(client,{...base,maxResults:20,maxBytes:128,maxTokens:2048});
      assert.equal(byteLimited.returned,0);
      const tokenLimited=await query(client,{...base,maxResults:20,maxBytes:8192,maxTokens:32});
      assert.equal(tokenLimited.returned,0);
      for(const [result,maxBytes,maxTokens] of [[wide,8192,2048],[count,8192,2048],[byteLimited,128,2048],[tokenLimited,8192,32]]){
        const payload=JSON.stringify(result.matches);
        assert.equal(result.projectedBytes,Buffer.byteLength(payload,'utf8'));
        assert.equal(result.exactTokens,countTokens(payload));
        assert.ok(result.projectedBytes<=maxBytes&&result.exactTokens<=maxTokens);
      }
    });
  }finally{f.cleanup();}
});

test('snapshot lookup clones artifacts and malformed, mismatched, incomplete or stale inventory pair refused at startup',{timeout:30000},async()=>{
  const f=stage();
  try{
    const original=await artifacts(f);writeArtifacts(f,original);
    const adapter=new SnapshotAdapter(snapshot,'local-manifest',{sourceNavigation:{...original}});
    const request={query:'addItem',maxBytes:4096,maxResults:8,maxTokens:700};
    const found=await adapter.invoke(tool,request,new AbortController().signal);
    const tampered=structuredClone(original);tampered.index.files[0].symbols[0].name='modified';
    original.index.files[0].symbols[0].name='changed-after-adapter';
    original.inventory.files[0].path='different.ts';
    assert.deepEqual(await adapter.invoke(tool,request,new AbortController().signal),found);
    const valid=await artifacts(f);
    for(const bad of [{...valid,index:tampered.index},{...valid,index:{}},{...valid,inventory:{}},{...valid,inventory:{...valid.inventory,complete:false}}]){
      writeArtifacts(f,bad);
      for(const command of ['--manifest','--host-config']){
        const invalid=run(f.dir,[command,f.manifest,...navArgs(f)]);
        assert.equal(invalid.status,1,invalid.stderr);assert.equal(invalid.stdout,'');
        assert.ok(!invalid.stderr.includes(f.root));
      }
    }
    // A newly captured inventory from changed source bytes is internally valid, but old index is now mismatched.
    writeFileSync(join(f.root,'src','inventory.ts'),'export function updated() {}');
    const current=await captureSourceInventory(snapshot,f.root,selection);
    writeArtifacts(f,{inventory:current,index:valid.index});
    assert.equal(run(f.dir,['--host-config',f.manifest,...navArgs(f)]).status,1);
    const other=structuredClone(snapshot.manifest);other.project.name='Changed metadata';
    writeFileSync(f.manifest,bytes(other));writeArtifacts(f,valid);
    assert.equal(run(f.dir,['--host-config',f.manifest,...navArgs(f)]).status,1);
  }finally{f.cleanup();}
});

test('combined source-aware handoff and navigation require consistent current inventory; legacy handoff still works',{timeout:30000},async()=>{
  const f=stage();
  try{
    const data=await artifacts(f);writeArtifacts(f,data);
    const reviewed={reviewedNotesVersion:1,project:selection.project,notes:[{id:'inventory-note',kind:'decision',title:'Review inventory',summary:'Check selected inventory methods.',resourceIds:['inventory']}]};
    const handoff=join(f.dir,'reviewed handoff.json');
    writeFileSync(handoff,bytes(captureHandoff(snapshot,reviewed,data.inventory)));
    const args=['--manifest',f.manifest,'--handoff',handoff,'--source-inventory',f.inventory,...navArgs(f)];
    const preview=run(f.dir,['--host-config',...args.slice(1)]);
    assert.equal(preview.status,0,preview.stderr);
    assert.deepEqual(JSON.parse(preview.stdout).mcpServers.simcontext.args,[cli,...args]);
    await session(f,args,async client=>{
      assert.equal((await query(client,{query:'addItem'})).matches[0].name,'addItem');
      const result=Outputs.get_agent_briefing.parse((await client.callTool({name:'get_agent_briefing',arguments:{handoff:{}}})).structuredContent).data.handoff;
      assert.equal(result.counts.fresh,1);
      assert.equal(result.sourceEvidence.currentInventoryId,data.inventory.inventoryId);
    });
    const alternate=await captureSourceInventory(snapshot,f.root,{...selection,files:[selection.files[0]]});
    const alternatePath=join(f.dir,'other-inventory.json');writeFileSync(alternatePath,bytes(alternate));
    const mismatch=run(f.dir,['--host-config',f.manifest,'--handoff',handoff,'--source-inventory',alternatePath,...navArgs(f)]);
    assert.equal(mismatch.status,1,mismatch.stderr);assert.equal(mismatch.stdout,'');
    writeFileSync(handoff,bytes(captureHandoff(snapshot,reviewed)));
    await session(f,['--manifest',f.manifest,'--handoff',handoff,...navArgs(f)],async client=>{
      const result=Outputs.get_agent_briefing.parse((await client.callTool({name:'get_agent_briefing',arguments:{handoff:{}}})).structuredContent).data.handoff;
      assert.equal(result.evidence,'reviewed-snapshot-metadata-only');assert.equal(result.counts.fresh,1);
      assert.equal((await query(client,{query:'addItem'})).returned,1);
    });
  }finally{f.cleanup();}
});

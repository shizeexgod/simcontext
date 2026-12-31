import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseManifest,captureHandoff,countTokens,Outputs,TOOL_NAMES} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const harbor=JSON.parse(readFileSync(new URL('../examples/harbor-project.json',import.meta.url),'utf8'));
const reviewed=JSON.parse(readFileSync(new URL('../examples/harbor-handoff-notes.json',import.meta.url),'utf8'));
const marker='a'.repeat(40), otherMarker='b'.repeat(40);
const bytes=value=>Buffer.from(JSON.stringify(value),'utf8');
const snap=value=>parseManifest(bytes(value));
const run=(dir,args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:10000});
const freshArtifact=(notes=reviewed,sourceRevision=marker)=>captureHandoff(snap(harbor),{...notes,sourceRevision});

async function session(dir,args,fn,mode='auto') {
  const client=new Client({name:'simcontext-handoff-test',version:'1.0.0'},{versionNegotiation:{mode}});
  try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,...args],cwd:dir}));
    await fn(client);
  }finally{await client.close();}
}
async function brief(client,args) {
  const result=await client.callTool({name:'get_agent_briefing',arguments:args});
  assert.equal(result.isError??false,false,result.content[0]?.text);
  const parsed=Outputs.get_agent_briefing.parse(result.structuredContent);
  assert.deepEqual(JSON.parse(result.content[0].text),parsed);
  return parsed.data;
}
function fixture(){
  const dir=realpathSync(mkdtempSync(join(tmpdir(),'simcontext-handoff-mcp-')));
  const manifest=join(dir,'reviewed context Việt.json'), artifact=join(dir,'reviewed notes Việt.json');
  writeFileSync(manifest,bytes(harbor));writeFileSync(artifact,bytes(freshArtifact()));
  return {dir,manifest,artifact,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}

test('default briefing stays compatible; explicit handoff request without a loaded artifact is empty', {timeout:30000},async()=>{
  const f=fixture();
  try{
    await session(f.dir,['--demo'],async client=>{
      assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...TOOL_NAMES].sort());
      const old=await brief(client,{});
      assert.equal(Object.hasOwn(old,'handoff'),false);
      const result=await brief(client,{handoff:{}});
      assert.equal(result.handoff.status,'not-loaded');
      assert.deepEqual(result.handoff.notes,[]);
      assert.deepEqual(result.handoff.counts,{fresh:0,stale:0,missing:0,unverified:0});
    });
    await session(f.dir,['--manifest',f.manifest],async client=>{
      const result=await brief(client,{handoff:{}});
      assert.equal(result.handoff.status,'not-loaded');
      assert.deepEqual(result.handoff.notes,[]);
    });
  }finally{f.cleanup();}
});

test('startup-selected reviewed artifact generates exact host launch; opt-in relevant fresh notes only', {timeout:30000},async()=>{
  const f=fixture();
  try{
    const preview=run(f.dir,['--host-config',f.manifest,'--handoff',f.artifact,'--revision',marker]);
    assert.equal(preview.status,0,preview.stderr);
    const entry=JSON.parse(preview.stdout).mcpServers.simcontext;
    assert.deepEqual(entry,{command:process.execPath,args:[cli,'--manifest',f.manifest,'--handoff',f.artifact,'--revision',marker]});
    const rawManifest=readFileSync(f.manifest),rawArtifact=readFileSync(f.artifact);
    await session(f.dir,entry.args.slice(1),async client=>{
      const before=await brief(client,{query:'jobs'});
      assert.equal(Object.hasOwn(before,'handoff'),false);
      const query=await brief(client,{query:'jobs',handoff:{resourceIds:['hud']}});
      assert.equal(query.exactTokens,before.exactTokens);
      assert.equal(query.handoff.status,'loaded');
      assert.equal(query.handoff.revisionStatus,'same');
      assert.equal(query.handoff.revisionVerified,false);
      assert.equal(query.handoff.notesAreUntrusted,true);
      assert.equal(query.handoff.basedOnSnapshot,snap(harbor).snapshotId);
      assert.equal(query.handoff.counts.fresh,2);
      assert.deepEqual(query.handoff.notes.map(n=>n.id),['jobs-hud']);
      const payload=JSON.stringify(query.handoff.notes);
      assert.equal(query.handoff.projectedBytes,Buffer.byteLength(payload,'utf8'));
      assert.equal(query.handoff.exactTokens,countTokens(payload));
      assert.equal((await brief(client,{query:'asteroidal-fjord',handoff:{}})).handoff.matchedNotes,0);
      for(const invalid of [{resourceIds:['does-not-exist']},{path:f.artifact},{maxTokens:1025},{maxBytes:4097}]){
        assert.equal((await client.callTool({name:'get_agent_briefing',arguments:{handoff:invalid}})).isError,true);
      }
      assert.deepEqual(readFileSync(f.manifest),rawManifest);
      assert.deepEqual(readFileSync(f.artifact),rawArtifact);
      // A controlled fixture file edit is ignored until explicit restart; no live file reads.
      writeFileSync(f.artifact,'{}');
      assert.deepEqual((await brief(client,{query:'jobs',handoff:{resourceIds:['hud']}})).handoff.notes,query.handoff.notes);
    },'legacy');
    assert.deepEqual(readdirSync(f.dir).sort(),['reviewed context Việt.json','reviewed notes Việt.json']);
  }finally{f.cleanup();}
});

test('stale, missing and unverified notes never return their prose; declared-only revision is explicit', {timeout:30000},async()=>{
  const f=fixture();
  try{
    const changed=structuredClone(harbor);
    changed.resources.find(r=>r.id==='jobs').version='1.3';
    writeFileSync(f.manifest,bytes(changed));
    await session(f.dir,['--manifest',f.manifest,'--handoff',f.artifact,'--revision',marker],async client=>{
      const report=(await brief(client,{handoff:{}})).handoff;
      assert.deepEqual(report.counts,{fresh:1,stale:1,missing:0,unverified:0});
      assert.deepEqual(report.notes.map(n=>n.id),['inventory-order']);
      assert.ok(!JSON.stringify(report).includes(reviewed.notes[1].summary));
      assert.ok(!JSON.stringify(report).includes(reviewed.notes[1].title));
    });
    changed.resources=changed.resources.filter(r=>r.id!=='jobs');
    writeFileSync(f.manifest,bytes(changed));
    await session(f.dir,['--manifest',f.manifest,'--handoff',f.artifact,'--revision',marker],async client=>{
      const report=(await brief(client,{handoff:{}})).handoff;
      assert.equal(report.counts.missing,1);
      assert.ok(!JSON.stringify(report).includes(reviewed.notes[1].summary));
    });
    writeFileSync(f.manifest,bytes(harbor));
    for(const [revisionArgs,status,count] of [[[],'unverified','unverified'],[['--revision',otherMarker],'changed','stale']]){
      await session(f.dir,['--manifest',f.manifest,'--handoff',f.artifact,...revisionArgs],async client=>{
        const report=(await brief(client,{handoff:{}})).handoff;
        assert.equal(report.revisionStatus,status);
        assert.equal(report.counts[count],2);
        assert.deepEqual(report.notes,[]);
        for(const note of reviewed.notes) assert.ok(!JSON.stringify(report).includes(note.summary));
      });
    }
    writeFileSync(f.artifact,bytes(captureHandoff(snap(harbor),reviewed)));
    await session(f.dir,['--manifest',f.manifest,'--handoff',f.artifact],async client=>{
      const report=(await brief(client,{handoff:{}})).handoff;
      assert.equal(report.revisionStatus,'not-recorded');
      assert.equal(report.evidence,'reviewed-snapshot-metadata-only');
      assert.equal(report.revisionVerified,false);
      assert.equal(report.notes.length,2);
    });
  }finally{f.cleanup();}
});

test('Unicode whole-note projection respects exact byte and token caps without truncation', {timeout:30000},async()=>{
  const f=fixture();
  try{
    const notes={...reviewed,notes:[
      {id:'a-long',kind:'decision',title:'仓库',summary:'仓库'.repeat(350),resourceIds:['inventory']},
      {id:'b-short',kind:'handoff',title:'仓库',summary:'Tiếng Việt <|endoftext|> 🙂',resourceIds:['inventory']},
    ]};
    writeFileSync(f.artifact,bytes(freshArtifact(notes)));
    await session(f.dir,['--manifest',f.manifest,'--handoff',f.artifact,'--revision',marker],async client=>{
      const request={resourceIds:['inventory'],maxNotes:2,maxBytes:512,maxTokens:64};
      const result=(await brief(client,{query:'仓库',handoff:request})).handoff;
      assert.equal(result.matchedNotes,2);
      assert.deepEqual(result.notes.map(n=>n.id),['b-short']);
      assert.equal(result.notes[0].summary,notes.notes[1].summary);
      const payload=JSON.stringify(result.notes);
      assert.equal(result.projectedBytes,Buffer.byteLength(payload,'utf8'));
      assert.equal(result.exactTokens,countTokens(payload));
      assert.ok(result.projectedBytes<=request.maxBytes && result.exactTokens<=request.maxTokens);
      // Explicit token bound can independently exclude even a byte-fitting note.
      const tokenLimited=(await brief(client,{query:'仓库',handoff:{...request,maxBytes:4096,maxTokens:32}})).handoff;
      assert.ok(tokenLimited.exactTokens<=32);
      assert.ok(!tokenLimited.notes.some(n=>n.id==='a-long'));
      const byteLimited=(await brief(client,{query:'仓库',handoff:{...request,maxBytes:128,maxTokens:1024}})).handoff;
      assert.ok(byteLimited.projectedBytes<=128);
      assert.ok(!byteLimited.notes.some(n=>n.id==='a-long'));
    });
  }finally{f.cleanup();}
});

test('malformed or unrelated handoffs and invalid revision fail before starting MCP or producing preview',()=>{
  const f=fixture();
  try{
    for(const malformed of [{}, {...freshArtifact(),project:{id:'other',example:true}}]){
      writeFileSync(f.artifact,bytes(malformed));
      for(const command of ['--manifest','--host-config']){
        const invalid=run(f.dir,[command,f.manifest,'--handoff',f.artifact,'--revision',marker]);
        assert.equal(invalid.status,1,invalid.stderr);
        assert.equal(invalid.stdout,'');
      }
    }
    writeFileSync(f.artifact,bytes(freshArtifact()));
    const badMarker=run(f.dir,['--host-config',f.manifest,'--handoff',f.artifact,'--revision','wrong']);
    assert.equal(badMarker.status,1);
    assert.equal(badMarker.stdout,'');
    const missing=run(f.dir,['--host-config',f.manifest,'--handoff',join(f.dir,'missing.json')]);
    assert.equal(missing.status,1);
    assert.equal(missing.stdout,'');
  }finally{f.cleanup();}
});

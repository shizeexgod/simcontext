import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,readFile,writeFile,symlink,rm,mkdir,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {SnapshotAdapter,parseManifest,loadManifest,MAX_MANIFEST_BYTES,analyzeGraph,Inputs,TOOL_NAMES,Outputs,exportObsidianVault} from '../dist/index.js';

const sample = fileURLToPath(new URL('../examples/harbor-project.json',import.meta.url));
const bytes=await readFile(sample);
const fixture=()=>JSON.parse(bytes.toString());
const encode=x=>Buffer.from(JSON.stringify(x));
const cli = fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const invoke = async (a,n,i={})=>a.invoke(n,Inputs[n].parse(i),new AbortController().signal);

test('local file snapshot is distinguished from demo; derived graph matches actual selected data',async()=>{
  const a=new SnapshotAdapter(await loadManifest(sample));
  const p=await invoke(a,'get_project_info');
  assert.equal(p.source,'local-manifest');assert.equal(p.example,true);assert.equal(p.data.id,'harbor-sample');
  assert.equal(p.data.resources.length,4);
  const g=await invoke(a,'analyze_resource_graph');
  assert.equal(g.snapshotId,p.snapshotId);
  assert.deepEqual(g.data.loadOrder,['core','inventory','jobs','hud']);
  assert.equal(g.data.valid,true);
  assert.equal((await invoke(a,'validate_project_config')).data.valid,true);
  assert.equal((await invoke(a,'get_dev_status')).data.live,false);
});
test('validated snapshot identity is stable across JSON whitespace and rejects a changed input',()=>{
  const a=parseManifest(bytes);
  const b=parseManifest(encode(fixture()));
  assert.equal(a.snapshotId,b.snapshotId);
  b.manifest.project.name='tampered example';
  assert.throws(()=>new SnapshotAdapter(b),/identity/);
  assert.equal(new SnapshotAdapter(a).descriptor.snapshotId,a.snapshotId);
});
test('manifest policies and graph drive validation, not demo limits',async()=>{
  const a=new SnapshotAdapter(parseManifest(bytes));
  const v=await invoke(a,'validate_project_config',{config:{name:'new',tickRate:11,maxPlayers:80,resources:['hud']}});
  assert.deepEqual(v.data.issues.map(i=>i.code),['TICK_RANGE','PLAYERS_RANGE','MISSING_DEPENDENCY']);
  assert.ok(v.data.issues.some(i=>i.message.includes('15 and 40')));
});
test('graph detects exact cycle components, self loops, missing and duplicate edges; unrelated nodes stay loadable',()=>{
  const resource=(id,dependencies)=>({id,dependencies,kind:'shared',version:'1.0',description:''});
  const rows=[resource('ok',[]),resource('a',['b']),resource('b',['a']),resource('self',['self']),resource('downstream',['a']),resource('missing',['absent']),resource('duplicate',['ok','ok'])];
  const g=analyzeGraph(rows);
  assert.equal(g.valid,false);
  assert.deepEqual(g.cycles,[['a','b'],['self']]);
  assert.deepEqual(g.missing,[{resourceId:'missing',dependencyId:'absent'}]);
  assert.deepEqual(g.duplicates,[{resourceId:'duplicate',dependencyId:'ok'}]);
  assert.deepEqual(g.loadOrder,['ok','duplicate']); // duplicate edge is reported; no actual loads occur
  assert.deepEqual(g.blocked,['a','b','downstream','missing','self']);
  assert.deepEqual(analyzeGraph(rows.toReversed()),g);
});
test('diagnostics derived from selected manifest catch broken graphs; no fabricated timestamps',async()=>{
  const f=fixture();f.resources[0].dependencies=['hud'];
  const a=new SnapshotAdapter(parseManifest(encode(f)));
  const g=await invoke(a,'analyze_resource_graph');
  assert.equal(g.data.valid,false);
  assert.ok(g.data.cycles.length);
  const d=await invoke(a,'get_diagnostics',{level:'error'});
  assert.ok(d.data.entries.some(e=>e.code==='GRAPH_CYCLE'));
  assert.ok(d.data.entries.every(e=>e.timestamp===null));
});
test('search respects Unicode canonical equivalence, all-term ranking and language',async()=>{
  const a=new SnapshotAdapter(parseManifest(bytes));
  const needle='Tiếng Việt';
  const nfc=await invoke(a,'search_sdk_docs',{query:needle,language:'vi'});
  const nfd=await invoke(a,'search_sdk_docs',{query:needle.normalize('NFD'),language:'vi'});
  assert.deepEqual(nfc.data,nfd.data);
  assert.equal(nfc.data.matches.length,1);
  assert.equal((await invoke(a,'search_sdk_docs',{query:'dependencies graph',language:'fr'})).data.matches.length,0);
  assert.deepEqual((await invoke(a,'search_sdk_docs',{query:'jobs inventory',language:'en'})).data.matches.map(d=>d.id),['inventory','jobs']);
  assert.equal((await invoke(a,'search_sdk_docs',{query:'job resource',language:'en',limit:1})).data.matches[0].id,'jobs');
});
test('strict manifest: invalid UTF8, version, unknown fields, duplicate IDs, size and control characters are rejected',()=>{
  const bad=[{...fixture(),manifestVersion:2},{...fixture(),token:'test-only'}, {...fixture(),resources:[fixture().resources[0],fixture().resources[0]]}];
  const f=fixture();f.project.name='bad\u0000name';bad.push(f);
  const range=fixture();range.policy.tickRate={min:30,max:10};bad.push(range);
  for(const x of bad) assert.throws(()=>parseManifest(encode(x)));
  assert.throws(()=>parseManifest(Buffer.alloc(MAX_MANIFEST_BYTES+1,65)));
  assert.throws(()=>parseManifest(Buffer.from([0xff])));
});
test('startup file selection rejects non-json, directories, symlinks and oversized files',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'simcontext-manifest-test-'));
  try{
    const good=join(dir,'chosen.json');await writeFile(good,bytes);
    const link=join(dir,'link.json');await symlink(good,link);
    const directory=join(dir,'directory.json');await mkdir(directory);
    const large=join(dir,'large.json');await writeFile(large,Buffer.alloc(MAX_MANIFEST_BYTES+1,65));
    for(const file of [join(dir,'no.txt'),link,directory,large]) await assert.rejects(()=>loadManifest(file));
    assert.equal((await loadManifest(good)).manifest.project.id,'harbor-sample');
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('snapshot remains stable after user changes local file until explicit restart',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'simcontext-manifest-test-'));
  try{
    const f=join(dir,'project.json');await writeFile(f,bytes);
    const a=new SnapshotAdapter(await loadManifest(f));
    const one=await invoke(a,'get_project_info');
    const m=fixture();m.project.name='Changed local export';await writeFile(f,encode(m));
    assert.deepEqual(await invoke(a,'get_project_info'),one);
    const two=await invoke(new SnapshotAdapter(await loadManifest(f)),'get_project_info');
    assert.notEqual(two.snapshotId,one.snapshotId);assert.equal(two.data.name,'Changed local export');
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('standalone local check command reports validity, exits without launching MCP',()=>{
  const output=execFileSync(process.execPath,[cli,'--check-manifest',sample],{encoding:'utf8'});
  const result=JSON.parse(output);assert.equal(result.valid,true); assert.equal(result.graph.resourceCount,4);
  const bad=spawnSync(process.execPath,[cli,'--workspace',sample],{encoding:'utf8'});
  assert.equal(bad.status,2);assert.equal(bad.stdout,'');
});
for(const mode of ['auto','legacy']){
  test('official client selects local manifest and calls every tool ('+mode+')',{timeout:15000},async()=>{
    const client=new Client({name:'local-manifest-test',version:'1.0.0'},{versionNegotiation:{mode}});
    const transport=new StdioClientTransport({command:process.execPath,args:[cli,'--manifest',sample],env:{PATH:process.env.PATH??''}});
    try{
      await client.connect(transport);
      assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...TOOL_NAMES].sort());
      const args={get_project_info:{},search_sdk_docs:{query:'inventory'},inspect_resource:{resourceId:'jobs'},validate_project_config:{},get_dev_status:{},get_diagnostics:{},analyze_resource_graph:{}, get_adaptive_context:{query:"inventory"}, analyze_impact:{resourceId:"core"}, get_agent_briefing:{}};
      let snapshotId;
      for(const name of TOOL_NAMES){
        const result=await client.callTool({name,arguments:args[name]});
        assert.equal(result.isError??false,false,name);
        const output=Outputs[name].parse(result.structuredContent);assert.equal(output.source,'local-manifest');assert.equal(output.example,true);
        snapshotId??=output.snapshotId;assert.equal(output.snapshotId,snapshotId);
      }
      const invalid=await client.callTool({name:'get_project_info',arguments:{path:sample}});
      assert.equal(invalid.isError,true);assert.ok(!JSON.stringify(invalid).includes(sample));
    }finally{await client.close();}
  });
}

// Shared with the installed-tarball smoke via scripts/check-package.mjs.
test('CLI accepts explicit and default export destinations and rejects unsupported extra arguments', async () => {
  const dir=await mkdtemp(join(tmpdir(),'simcontext-cli-export-'));
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:15000});
  try {
    const vault=join(dir,'custom vault');
    const explicit=run('--obsidian',sample,vault);
    assert.equal(explicit.status,0,explicit.stderr);
    assert.match(await readFile(join(vault,'SimContext.md'),'utf8'),/Static SimContext snapshot/);
    assert.ok(JSON.parse(await readFile(join(vault,'Resource Graph.canvas'),'utf8')).nodes.length>0);
    const html=join(dir,'custom inspector.html');
    const inspect=run('--inspect',sample,html);
    assert.equal(inspect.status,0,inspect.stderr);
    assert.match(await readFile(html,'utf8'),/<svg/);
    assert.equal(run('--obsidian',sample).status,0);
    assert.equal(run('--inspect',sample).status,0);
    assert.match(await readFile(join(dir,'obsidian-vault','SimContext.md'),'utf8'),/Static SimContext snapshot/);
    assert.match(await readFile(join(dir,'inspector.html'),'utf8'),/<svg/);
    for(const args of [
      ['--obsidian',sample,join(dir,'reject'),'unexpected'],
      ['--inspect',sample,join(dir,'reject.html'),'unexpected'],
      ['--check-manifest',sample,'unexpected'],
      ['--manifest',sample,'unexpected'],
      ['--obsidian',sample,''],
    ]) assert.equal(run(...args).status,2,args[0]);
    assert.ok(!(await readdir(dir)).some(n=>n.startsWith('reject')));
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('export protects existing vault configuration, other files, and inspector output', async () => {
  const dir=await mkdtemp(join(tmpdir(),'simcontext-cli-protect-'));
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:15000});
  try {
    const vault=join(dir,'existing vault');
    await mkdir(join(vault,'.obsidian'),{recursive:true});
    const original={
      'app.json':'{"original":"app"}',
      'appearance.json':'{"original":"appearance"}',
      'graph.json':'{"original":"graph"}',
    };
    for(const [name,body] of Object.entries(original)) await writeFile(join(vault,'.obsidian',name),body);
    await writeFile(join(vault,'Personal.md'),'personal note');
    const before=(await readdir(vault)).sort();
    const cliResult=run('--obsidian',sample,vault);
    assert.equal(cliResult.status,1,cliResult.stderr);
    assert.match(cliResult.stderr,/new or empty directory/);
    assert.throws(()=>exportObsidianVault(parseManifest(bytes).manifest,vault),/new or empty directory/);
    assert.deepEqual((await readdir(vault)).sort(),before);
    for(const [name,body] of Object.entries(original)) assert.equal(await readFile(join(vault,'.obsidian',name),'utf8'),body);
    assert.equal(await readFile(join(vault,'Personal.md'),'utf8'),'personal note');
    const existingFile=join(dir,'existing.html');
    await writeFile(existingFile,'original html');
    const inspector=run('--inspect',sample,existingFile);
    assert.equal(inspector.status,1);
    assert.match(inspector.stderr,/already exists/);
    assert.equal(await readFile(existingFile,'utf8'),'original html');
    const empty=join(dir,'empty');
    await mkdir(empty);
    assert.equal(run('--obsidian',sample,empty).status,0);
    const first=await readFile(join(empty,'SimContext.md'),'utf8');
    assert.equal(run('--obsidian',sample,empty).status,1);
    assert.equal(await readFile(join(empty,'SimContext.md'),'utf8'),first);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('Obsidian export refuses a directory symlink or Windows junction, including trailing separator', async () => {
  const dir=await mkdtemp(join(tmpdir(),'simcontext-vault-link-'));
  try {
    const target=join(dir,'target');
    const link=join(dir,'link');
    await mkdir(target);
    await symlink(target,link,process.platform==='win32'?'junction':'dir');
    const manifest=parseManifest(bytes).manifest;
    assert.throws(()=>exportObsidianVault(manifest,link),/new or empty directory/);
    assert.throws(()=>exportObsidianVault(manifest,link+'/'),/new or empty directory/);
    assert.deepEqual(await readdir(target),[]);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('CLI version and help exit promptly without starting a session',()=>{
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:10000});
  const version=run('--version');assert.equal(version.status,0,version.stderr);
  assert.match(version.stdout.trim(),/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  assert.equal(run('-v').stdout,version.stdout);
  const help=run('--help');assert.equal(help.status,0,help.stderr);assert.match(help.stdout,/Usage: simcontext/);
  assert.ok(help.stdout.includes('--workspace-task-declarations'));assert.ok(help.stdout.includes('--index-source'));
  assert.equal(run('-h').stdout,help.stdout);
  assert.equal(run('--version','--demo').status,2);
});

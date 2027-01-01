import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,cpSync,realpathSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {captureUnityAssetRevision,prepareUnityContext,createGuardedUnityContext,Outputs} from '../dist/index.js';
const example=new URL('../examples/unity-reviewed/',import.meta.url);
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const reviewed=readFileSync(new URL('reviewed-export.json',example));
const metadata=()=>JSON.parse(reviewed);
const bytes=v=>Buffer.from(JSON.stringify(v));
const exec=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:20000});
const withProject=fn=>async()=>{const temp=mkdtempSync(join(tmpdir(),'simcontext-unity-guard-')),root=realpathSync.native(temp);
  try{cpSync(fileURLToPath(new URL('Assets/',example)),join(root,'Assets'),{recursive:true});return await fn(root);}
  finally{rmSync(temp,{recursive:true,force:true});}};
const readJson=p=>JSON.parse(readFileSync(p,'utf8'));
async function initial(root,selection=reviewed){
  const exportPath=join(root,'reviewed.json'),baselinePath=join(root,'revision.json');
  const baseline=await captureUnityAssetRevision(root,selection);
  writeFileSync(exportPath,selection);writeFileSync(baselinePath,JSON.stringify(baseline));
  return {exportPath,baselinePath,baseline};
}
test('guarded host config starts actual official MCP only with exact fresh asset and C# artifacts',withProject(async root=>{
  const {exportPath,baselinePath,baseline}=await initial(root);
  const out=join(root,'prepared');
  await prepareUnityContext(root,reviewed,out);
  const navigation=['--source-navigation',join(out,'inventory.json'),join(out,'index.json')];
  const preview=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,...navigation]);
  assert.equal(preview.status,0,preview.stderr);
  const config=JSON.parse(preview.stdout);assert.deepEqual(Object.keys(config),['mcpServers']);
  const endpoint=config.mcpServers['simcontext-unity'];
  assert.deepEqual(endpoint.args,[cli,'--guarded-unity',root,exportPath,baselinePath,...navigation]);
  const checked=await createGuardedUnityContext(root,reviewed,baseline,{sourceNavigation:{inventory:readJson(navigation[1]),index:readJson(navigation[2])}});
  assert.equal(checked.report.verifiedEditor,false);assert.equal(checked.report.verifiedLive,false);
  assert.equal(checked.report.sourceNavigation,true);
  const c=new Client({name:'guarded-unity-fixture',version:'1.0.0'});
  try{
    await c.connect(new StdioClientTransport(endpoint));
    const result=await c.callTool({name:'search_source_declarations',arguments:{query:'Movement.ReadWalkSpeed'}});
    assert.equal(result.isError??false,false);
    const data=Outputs.search_source_declarations.parse(result.structuredContent).data;
    assert.equal(data.matches[0].path,'Assets/Scripts/Movement.cs');
    assert.equal(data.matches[0].startLine,7);assert.equal(data.verifiedLive,false);
    // After startup the MCP is immutable. Only a new explicit launch checks local bytes.
    appendFileSync(join(root,metadata().assets[1].path),'\n');
    const stale=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,...navigation]);
    assert.equal(stale.status,1);assert.equal(stale.stdout,'');assert.match(stale.stderr,/Review|review/i);
    const denied=exec(['--guarded-unity',root,exportPath,baselinePath,...navigation]);assert.equal(denied.status,1);assert.equal(denied.stdout,'');
    const existing=await c.callTool({name:'search_source_declarations',arguments:{query:'Movement.ReadWalkSpeed'}});
    assert.deepEqual(Outputs.search_source_declarations.parse(existing.structuredContent).data.matches,data.matches);
  }finally{await c.close();}
}));
test('a valid index of different script bytes cannot be reused with a restored asset revision',withProject(async root=>{
  const {exportPath,baselinePath}=await initial(root);
  const path=join(root,metadata().assets[3].path),original=readFileSync(path);
  appendFileSync(path,'\n// modified fixture\n');
  await prepareUnityContext(root,reviewed,join(root,'new-index'));
  writeFileSync(path,original);  // exact old bytes restored
  const nav=['--source-navigation',join(root,'new-index','inventory.json'),join(root,'new-index','index.json')];
  const preview=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,...nav]);
  assert.equal(preview.status,1);assert.equal(preview.stdout,'');assert.match(preview.stderr,/does not match the reviewed asset revision/);
  const correct=exec(['--guarded-unity-host-config',root,exportPath,baselinePath]);
  assert.equal(correct.status,0,correct.stderr);
}));
test('partial graph is explicit opt-in, missing GUID is preserved through MCP, cycles never allowed',withProject(async root=>{
  const selected=metadata();selected.assets.splice(1,1);
  const {exportPath,baselinePath}=await initial(root,bytes(selected));
  const denied=exec(['--guarded-unity-host-config',root,exportPath,baselinePath]);
  assert.equal(denied.status,1);assert.match(denied.stderr,/incomplete or cyclic/);assert.equal(denied.stdout,'');
  const allowed=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,'--allow-partial']);
  assert.equal(allowed.status,0,allowed.stderr);
  const c=new Client({name:'partial-guarded-unity',version:'1.0.0'});
  try{
    await c.connect(new StdioClientTransport(JSON.parse(allowed.stdout).mcpServers['simcontext-unity']));
    const result=await c.callTool({name:'analyze_resource_graph',arguments:{}});
    const graph=Outputs.analyze_resource_graph.parse(result.structuredContent).data;
    assert.equal(graph.valid,false);assert.equal(graph.missing.length,2);
  }finally{await c.close();}
  const cyclic=metadata();cyclic.assets[3].directDependencies=[cyclic.assets[0].guid];
  const cycle=await captureUnityAssetRevision(root,bytes(cyclic));
  await assert.rejects(()=>createGuardedUnityContext(root,bytes(cyclic),cycle,{allowPartial:true}),/cyclic/);
  // A partial graph can never excuse changed local files.
  appendFileSync(join(root,selected.assets[0].path),'\n');
  const stale=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,'--allow-partial']);
  assert.equal(stale.status,1);assert.equal(stale.stdout,'');
}));
test('guarded CLI refuses arbitrary flags, duplicate navigation, and changed metadata before starting',withProject(async root=>{
  const {exportPath,baselinePath}=await initial(root);
  for(const options of [['--extra'],['--allow-partial','--allow-partial'],['--source-navigation','one.json']]){
    const preview=exec(['--guarded-unity-host-config',root,exportPath,baselinePath,...options]);
    assert.equal(preview.status,1);assert.equal(preview.stdout,'');
  }
  const changed=metadata();changed.project.name='different reviewed label';writeFileSync(exportPath,bytes(changed));
  const preview=exec(['--guarded-unity-host-config',root,exportPath,baselinePath]);assert.equal(preview.status,1);
  assert.equal(preview.stdout,'');
}));

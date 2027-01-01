import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {cpSync,mkdtempSync,rmSync,realpathSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {Outputs} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const fixture=fileURLToPath(new URL('../examples/unity-reviewed/mirror-basic-context/',import.meta.url));
test('official MCP client resolves independent Mirror C# declaration from only relocated portable artifacts',{timeout:30000},async()=>{
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-mirror-mcp-'))),context=join(dir,'context');
  const client=new Client({name:'mirror-static-context',version:'1'});
  try{
    cpSync(fixture,context,{recursive:true});
    assert.equal(existsSync(join(context,'Assets')),false);
    const manifest=join(context,'manifest.json'),inventory=join(context,'inventory.json'),index=join(context,'index.json');
    const preview=spawnSync(process.execPath,[cli,'--host-config',manifest,'--source-navigation',inventory,index],{cwd:dir,encoding:'utf8',timeout:10000});
    assert.equal(preview.status,0,preview.stderr);
    const config=JSON.parse(preview.stdout).mcpServers.simcontext;
    await client.connect(new StdioClientTransport({...config,cwd:dir}));
    const tools=(await client.listTools()).tools;
    const nav=tools.find(t=>t.name==='search_source_declarations');
    assert.equal(nav.annotations.readOnlyHint,true);assert.equal(nav.annotations.openWorldHint,false);
    const result=await client.callTool({name:'search_source_declarations',arguments:{query:'OnStartClient'}});
    assert.equal(result.isError??false,false);
    const found=Outputs.search_source_declarations.parse(result.structuredContent).data;
    assert.equal(found.verifiedLive,false);assert.equal(found.indexId,'sha256:f61636603408db62a0598126769ab2b65d0f59c1119d69b90d05a7a003935784');
    assert.deepEqual(found.matches.map(r=>[r.container,r.name,r.startLine,r.endLine]),[['Player','OnStartClient',124,139]]);
    // The tool is usable even for deliberately partial metadata; graph
    // validity must remain explicit, not inferred by declaration lookup.
    const graph=await client.callTool({name:'analyze_resource_graph',arguments:{}});
    assert.equal(graph.isError??false,false);
    assert.ok(JSON.stringify(graph.structuredContent).includes('22f1fa3a0aff72b46a371f667bb4fb30'));
  }finally{await client.close();rmSync(dir,{recursive:true,force:true});}
});

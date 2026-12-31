import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {isAbsolute, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {Outputs, TOOL_NAMES} from '../dist/index.js';

const cli = fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const exporter = fileURLToPath(new URL('../examples/node-multiplayer/export-manifest.mjs',import.meta.url));
const run = (args, cwd) => spawnSync(process.execPath,args,{cwd,encoding:'utf8',timeout:10000});

test('generated host configuration launches the reviewed Node example via actual MCP stdio', {timeout:30000}, async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(),'simcontext-host-')));
  const client = new Client({name:'simcontext-host-preview-test',version:'1.0.0'});
  try {
    const exampleDir = join(dir,'project with spaces Việt');
    const hostDir = join(dir,'separate host cwd');
    mkdirSync(exampleDir);
    mkdirSync(hostDir);
    const path = join(exampleDir,'reviewed context.json');
    const generated = run([exporter,path],exampleDir);
    assert.equal(generated.status,0,generated.stderr);
    const before = readFileSync(path);
    const config = run([cli,'--host-config','reviewed context.json'],exampleDir);
    assert.equal(config.status,0,config.stderr);
    const preview = JSON.parse(config.stdout);
    const entry = preview.mcpServers.simcontext;
    assert.deepEqual(entry,{command:process.execPath,args:[cli,'--manifest',path]});
    assert.ok(isAbsolute(entry.command));
    assert.ok(entry.args.every((arg,i)=>i===1||isAbsolute(arg)));
    // The preview is used as-is; another working directory must not select another manifest.
    await client.connect(new StdioClientTransport({...entry,cwd:hostDir}));
    assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...TOOL_NAMES].sort());
    async function call(name,args) {
      const response = await client.callTool({name,arguments:args});
      assert.equal(response.isError??false,false,name);
      const parsed = Outputs[name].parse(response.structuredContent);
      assert.equal(parsed.source,'local-manifest');
      assert.equal(parsed.example,true);
      return parsed;
    }
    const info = await call('get_project_info',{});
    assert.equal(info.data.id,'node-rooms');
    assert.equal(info.data.resources.length,5);
    assert.match(info.snapshotId,/^sha256:[a-f0-9]{64}$/);
    const graph = await call('analyze_resource_graph',{});
    assert.equal(graph.snapshotId,info.snapshotId);
    assert.equal(graph.data.valid,true);
    assert.deepEqual(graph.data.loadOrder,['core','auth','rooms','state','client']);
    const impact = await call('analyze_impact',{resourceId:'rooms'});
    assert.equal(impact.snapshotId,info.snapshotId);
    assert.deepEqual(impact.data.directlyAffected,['state']);
    assert.deepEqual(impact.data.transitivelyAffected,['client']);
    const context = await call('get_adaptive_context',{query:'rooms',language:'en',maxResources:3,maxDocs:1,maxBytes:2048});
    assert.equal(context.snapshotId,info.snapshotId);
    assert.ok(context.data.selectedResources.includes('rooms'));
    assert.equal(context.data.selectedDocs[0]?.id,'rooms');
    const status = await call('get_dev_status',{});
    assert.equal(status.data.live,false);
    assert.deepEqual(readFileSync(path),before);
    assert.deepEqual(readdirSync(exampleDir),['reviewed context.json']);
    assert.deepEqual(readdirSync(hostDir),[]);
  } finally {
    await client.close();
    rmSync(dir,{recursive:true,force:true});
  }
});

test('host preview refuses invalid or missing manifests and unexpected arguments without emitting config', () => {
  const dir = mkdtempSync(join(tmpdir(),'simcontext-host-invalid-'));
  try {
    writeFileSync(join(dir,'bad.json'),'{}');
    for (const args of [['--host-config','bad.json'],['--host-config','missing.json'],['--host-config','bad.json','extra']]) {
      const result = run([cli,...args],dir);
      assert.notEqual(result.status,0);
      assert.equal(result.stdout,'');
      assert.ok(result.stderr);
    }
    assert.deepEqual(readdirSync(dir),['bad.json']);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync,readFileSync,readdirSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {verifyUnityNativeFixture,UNITY_NATIVE_FIXTURE,Outputs} from '../dist/index.js';
const example=new URL('../examples/unity-editor/',import.meta.url);
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const runner=new URL('native-acceptance/run.mjs',example);
const version='6000.0.1f1';
const ids=Object.fromEntries(Object.keys(UNITY_NATIVE_FIXTURE).map((k,i)=>[k,(i+1).toString(16).repeat(32)]));
const asset=(k,type,deps)=>({guid:ids[k],path:UNITY_NATIVE_FIXTURE[k],type,directDependencies:deps.map(d=>ids[d])});
function full(){const fixture=JSON.parse(readFileSync(new URL('synthetic-editor-capture.json',example),'utf8'));
  fixture.editorVersion=version;fixture.reviewedExport.project={id:'unity-native-acceptance',name:'Synthetic oracle fixture',sdkVersion:version,example:true};
  fixture.reviewedExport.assets=[asset('script','script',[]),asset('root','scriptable-object',['script','middle']),
    asset('middle','scriptable-object',['script','leaf']),asset('leaf','scriptable-object',['script']),asset('decoy','scriptable-object',['script'])];
  return fixture;
}
const partial=f=>({...f,reviewedExport:{...f.reviewedExport,assets:f.reviewedExport.assets.filter(a=>a.guid!==ids.leaf)}});
const bytes=x=>Buffer.from(JSON.stringify(x));
test('native fixture oracle accepts authored direct graph and exact partial edge, never claims Editor execution',()=>{
  const f=full();const report=verifyUnityNativeFixture(bytes(f),bytes(partial(f)),version);
  assert.equal(report.verifiedEditor,false);assert.equal(report.verifiedLive,false);
  assert.equal(report.selectedAssets,5);assert.equal(report.partialSelectedAssets,4);
  assert.deepEqual(report.requiredDirectEdges,[{consumer:ids.root,prerequisite:ids.middle},{consumer:ids.middle,prerequisite:ids.leaf}]);
  assert.deepEqual(report.missingReferences,[{resourceId:'unity-'+ids.middle,dependencyId:'unity-'+ids.leaf}]);
});
test('oracle rejects recursive closure, missing decoy, altered partial edge, GUID and version',()=>{
  for(const mutate of [f=>f.reviewedExport.assets[1].directDependencies.push(ids.leaf),
    f=>f.reviewedExport.assets.pop(),f=>f.reviewedExport.assets[2].directDependencies=[],
    f=>f.reviewedExport.assets[1].directDependencies.push(ids.decoy),f=>f.reviewedExport.assets[0].type='asset']){
    const f=full();mutate(f);assert.throws(()=>verifyUnityNativeFixture(bytes(f),bytes(partial(f)),version),/Unity fixture/);
  }
  const f=full(),p=partial(structuredClone(f));p.reviewedExport.assets[2].directDependencies=[];
  assert.throws(()=>verifyUnityNativeFixture(bytes(f),bytes(p),version),/partial capture changed/);
  const moved=partial(structuredClone(f));moved.reviewedExport.assets[0].path='Assets/Other.cs';
  assert.throws(()=>verifyUnityNativeFixture(bytes(f),bytes(moved),version),/partial capture changed/);
  assert.throws(()=>verifyUnityNativeFixture(bytes(f),bytes(partial(f)),'6000.0.2f1'),/wrong Editor version/);
});
test('portable prepared project is minimal and isolated; runner refuses bad options or existing destination',async()=>{
  const {parseArgs,prepareProject}=await import(runner.href);
  const root=mkdtempSync(join(tmpdir(),'unity-native-fixture-test-'));
  try{
    assert.throws(()=>parseArgs(['--unity','Unity','--version',version,'--output',root]));
    assert.throws(()=>parseArgs(['--unity',process.execPath,'--version','2021.0.1f1','--output',root]));
    assert.throws(()=>parseArgs(['--unity',process.execPath,'--version',version,'--version',version]));
    assert.equal(parseArgs(['--output',root,'--version',version,'--unity',process.execPath]).version,version);
    prepareProject(root,version,'synthetic-marker');
    assert.deepEqual(JSON.parse(readFileSync(join(root,'Packages','manifest.json'),'utf8')),{dependencies:{}});
    assert.equal(readFileSync(join(root,'ProjectSettings','ProjectVersion.txt'),'utf8'),'m_EditorVersion: '+version+'\n');
    assert.equal(readFileSync(join(root,'simcontext-native-fixture.marker'),'utf8'),'synthetic-marker');
    assert.deepEqual(readdirSync(join(root,'Assets','SimContextNativeFixture')).sort(),['AcceptanceNode.cs','Editor']);
    assert.deepEqual(readdirSync(join(root,'Assets','SimContextNativeFixture','Editor')).sort(),['AcceptanceBatch.cs','SimContextCaptureWindow.cs']);
    assert.throws(()=>prepareProject(root,version,'other'),/empty/);
    // Existing output fails before executable launch. No fake Editor is run.
    const denied=spawnSync(process.execPath,[fileURLToPath(runner),'--unity',process.execPath,'--version',version,'--output',root],{encoding:'utf8',timeout:10000});
    assert.equal(denied.status,1);assert.ok(!existsSync(join(root,'native-report.json')));
  }finally{rmSync(root,{recursive:true,force:true});}
});
test('fixture oracle output round-trips selected missing GUID via official MCP client (synthetic captures)',async()=>{
  const root=mkdtempSync(join(tmpdir(),'unity-native-oracle-mcp-'));
  const file=join(root,'manifest.json'),f=full();
  const report=verifyUnityNativeFixture(bytes(f),bytes(partial(f)),version);
  const c=new Client({name:'native-fixture-oracle-test',version:'1.0.0'});
  try{
    writeFileSync(file,JSON.stringify(report.partialManifest));
    await c.connect(new StdioClientTransport({command:process.execPath,args:[cli,'--manifest',file]}));
    const result=await c.callTool({name:'analyze_resource_graph',arguments:{}});
    assert.equal(result.isError??false,false);
    assert.deepEqual(Outputs.analyze_resource_graph.parse(result.structuredContent).data.missing,report.missingReferences);
  }finally{await c.close();rmSync(root,{recursive:true,force:true});}
});

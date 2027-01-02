import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync,readFileSync,readdirSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {verifyUnityNativeFixture,UNITY_NATIVE_FIXTURE,verifyUnityNativeSceneFixture,UNITY_NATIVE_SCENE_FIXTURE,UNITY_NATIVE_MOVED_PREFAB,Outputs} from '../dist/index.js';
const example=new URL('../examples/unity-editor/',import.meta.url);
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const runner=new URL('native-acceptance/run.mjs',example);
const version='6000.0.1f1';
const packageSource=fileURLToPath(new URL('com.flov.simcontext/',example));
const packageFiles=['CHANGELOG.md','CHANGELOG.md.meta','Editor.meta','Editor/FloV.SimContext.Editor.asmdef',
  'Editor/FloV.SimContext.Editor.asmdef.meta','Editor/SimContextCaptureWindow.cs',
  'Editor/SimContextCaptureWindow.cs.meta','LICENSE.md','LICENSE.md.meta','README.md','README.md.meta','package.json','package.json.meta'];
function listFiles(directory,prefix=''){
  return readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
    assert.ok(entry.isFile()||entry.isDirectory(),'Unexpected package entry: '+entry.name);
    const path=prefix+entry.name;
    return entry.isDirectory()?listFiles(join(directory,entry.name),path+'/'):[path];
  }).sort();
}
function assertEmbeddedPackage(root){
  const destination=join(root,'Packages','com.flov.simcontext');
  assert.deepEqual(listFiles(destination),packageFiles);
  for(const file of packageFiles)
    assert.deepEqual(readFileSync(join(destination,file)),readFileSync(join(packageSource,file)),file);
}
test('local UPM package is an Editor-only preview with a single bridge and stable asset metadata',()=>{
  assert.deepEqual(listFiles(packageSource),packageFiles);
  const manifest=JSON.parse(readFileSync(join(packageSource,'package.json'),'utf8'));
  assert.equal(manifest.name,'com.flov.simcontext');
  assert.match(manifest.version,/^0\.\d+\.\d+-preview\.\d+$/);
  assert.equal(manifest.unity,'6000.0');
  assert.equal(manifest.license,'MIT');
  assert.deepEqual(manifest.dependencies,{});
  const asm=JSON.parse(readFileSync(join(packageSource,'Editor','FloV.SimContext.Editor.asmdef'),'utf8'));
  assert.equal(asm.name,'FloV.SimContext.Editor');
  assert.deepEqual(asm.includePlatforms,['Editor']);
  assert.deepEqual(asm.excludePlatforms,[]);
  assert.deepEqual(asm.references,[]);
  assert.equal(asm.autoReferenced,true);
  assert.equal(asm.allowUnsafeCode,false);
  assert.equal(asm.noEngineReferences,false);
  const guids=packageFiles.filter(f=>f.endsWith('.meta')).map(f=>{
    const text=readFileSync(join(packageSource,f),'utf8');
    const match=/^guid: ([0-9a-f]{32})$/m.exec(text);
    assert.ok(match,f);assert.ok(text.startsWith('fileFormatVersion: 2\n'));
    return match[1];
  });
  assert.equal(new Set(guids).size,guids.length);
  assert.match(readFileSync(join(packageSource,'LICENSE.md'),'utf8'),/MIT License/);
});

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
    assert.deepEqual(readdirSync(join(root,'Assets','SimContextNativeFixture','Editor')).sort(),['AcceptanceBatch.cs']);
    assertEmbeddedPackage(root);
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


const sceneIds=Object.fromEntries(Object.keys(UNITY_NATIVE_SCENE_FIXTURE).map((key,i)=>[key,(i+1).toString(16).repeat(32)]));
const sceneAsset=(key,type,deps)=>({guid:sceneIds[key],path:UNITY_NATIVE_SCENE_FIXTURE[key],type,directDependencies:deps.map(dep=>sceneIds[dep])});
function sceneCaptures(){
  const before=full();
  before.reviewedExport.project.id='unity-native-scene-acceptance';
  before.reviewedExport.assets=[sceneAsset('nodeScript','script',[]),sceneAsset('componentScript','script',['nodeScript']),
    sceneAsset('value','scriptable-object',['nodeScript']),sceneAsset('decoy','scriptable-object',['nodeScript']),
    sceneAsset('prefab','prefab',['componentScript','value']),sceneAsset('scene','scene',['prefab','value'])];
  const omitted=structuredClone(before);omitted.reviewedExport.assets=omitted.reviewedExport.assets.filter(a=>a.guid!==sceneIds.value);
  const moved=structuredClone(before);moved.reviewedExport.assets.find(a=>a.guid===sceneIds.prefab).path=UNITY_NATIVE_MOVED_PREFAB;
  return [before,omitted,moved];
}
test('scene/prefab oracle requires authored references, exact missing edges and preserved moved GUID, never claims an Editor run',()=>{
  const captures=sceneCaptures();
  const report=verifyUnityNativeSceneFixture(...captures.map(bytes),version);
  assert.equal(report.verifiedEditor,false);assert.equal(report.verifiedLive,false);assert.equal(report.selectedAssets,6);assert.equal(report.partialSelectedAssets,5);
  assert.deepEqual(report.requiredDirectEdges,[{consumer:sceneIds.scene,prerequisite:sceneIds.prefab},
    {consumer:sceneIds.prefab,prerequisite:sceneIds.componentScript},{consumer:sceneIds.prefab,prerequisite:sceneIds.value}]);
  assert.deepEqual(report.missingReferences,[{resourceId:'unity-'+sceneIds.prefab,dependencyId:'unity-'+sceneIds.value},
    {resourceId:'unity-'+sceneIds.scene,dependencyId:'unity-'+sceneIds.value}]);
  assert.deepEqual(report.movedPrefab,{guid:sceneIds.prefab,before:UNITY_NATIVE_SCENE_FIXTURE.prefab,after:UNITY_NATIVE_MOVED_PREFAB});
  assert.notEqual(report.fullSnapshotId,report.movedSnapshotId);
  assert.deepEqual(report.moveDiff.resources.modified,[{id:'unity-'+sceneIds.prefab,fields:['description'],addedDependencies:[],removedDependencies:[]}]);
  assert.deepEqual(report.moveDiff.impact.affected,['unity-'+sceneIds.scene]);
  for(const mutate of [
    c=>{c[0].reviewedExport.assets.at(-1).directDependencies=[];},
    c=>{c[0].reviewedExport.assets.find(a=>a.guid===sceneIds.prefab).directDependencies=[sceneIds.componentScript];},
    c=>{c[0].reviewedExport.assets.at(-1).directDependencies.push(sceneIds.decoy);},
    c=>{c[1].reviewedExport.assets.at(-1).directDependencies=[sceneIds.prefab];},
    c=>{c[2].reviewedExport.assets.find(a=>a.guid===sceneIds.prefab).guid='f'.repeat(32);},
    c=>{c[2].reviewedExport.assets.find(a=>a.guid===sceneIds.prefab).path='Assets/Wrong.prefab';},
    c=>{c[2].reviewedExport.assets.at(-1).directDependencies=[sceneIds.prefab];},
    c=>{c[2].reviewedExport.config.name='different';},
    c=>{c[2].editorVersion='6000.0.2f1';},
  ]){
    const broken=sceneCaptures();mutate(broken);assert.throws(()=>verifyUnityNativeSceneFixture(...broken.map(bytes),version));
  }
});
test('second fixture prepares only authored files and portable scene graph round-trips through real MCP; existing destination refuses',async()=>{
  const runner=new URL('native-acceptance/run-scene.mjs',example);
  const {prepareSceneProject}=await import(runner.href);
  const {cliCheck}=await import(new URL('native-acceptance/run.mjs',example).href);
  const root=mkdtempSync(join(tmpdir(),'unity-scene-fixture-test-'));
  const c=new Client({name:'unity-scene-oracle-test',version:'1.0.0'});
  try{
    prepareSceneProject(root,version,'synthetic-marker');
    assert.deepEqual(readdirSync(join(root,'Assets','SimContextNativeFixture')).sort(),['AcceptanceNode.cs','Editor','SceneAcceptanceComponent.cs']);
    assert.deepEqual(readdirSync(join(root,'Assets','SimContextNativeFixture','Editor')).sort(),['AcceptanceBatch.cs','SceneAcceptanceBatch.cs']);
    assertEmbeddedPackage(root);
    const denied=spawnSync(process.execPath,[fileURLToPath(runner),'--unity',process.execPath,'--version',version,'--output',root],{encoding:'utf8',timeout:10000});
    assert.equal(denied.status,1);assert.equal(existsSync(join(root,'native-scene-report.json')),false); // no fake Editor launched
    const captures=sceneCaptures(),report=verifyUnityNativeSceneFixture(...captures.map(bytes),version),file=join(root,'manifest.json');
    const manifests=[report.fullManifest,report.partialManifest,report.movedManifest];
    for(let i=0;i<captures.length;i++){
      const capture=join(root,'capture-'+i+'.json'),portable=join(root,'reviewed-'+i+'.json'),manifest=join(root,'manifest-'+i+'.json');
      const expected=i===1?2:0;writeFileSync(capture,bytes(captures[i]));
      assert.equal(cliCheck(['--check-unity-editor-capture',capture],expected).graphValid,i!==1);
      writeFileSync(portable,JSON.stringify(cliCheck(['--extract-unity-editor-export',capture],expected)));
      const imported=cliCheck(['--import-unity',portable],expected);
      assert.deepEqual(imported,manifests[i]);writeFileSync(manifest,JSON.stringify(imported));
    }
    assert.deepEqual(cliCheck(['--diff',join(root,'manifest-0.json'),join(root,'manifest-2.json')],0),report.moveDiff);
    writeFileSync(file,JSON.stringify(report.partialManifest));
    await c.connect(new StdioClientTransport({command:process.execPath,args:[cli,'--manifest',file]}));
    const result=await c.callTool({name:'analyze_resource_graph',arguments:{}});
    assert.equal(result.isError??false,false);
    assert.deepEqual(Outputs.analyze_resource_graph.parse(result.structuredContent).data.missing,report.missingReferences);
  }finally{await c.close();rmSync(root,{recursive:true,force:true});}
});

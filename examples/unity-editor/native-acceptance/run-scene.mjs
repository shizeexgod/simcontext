// SPDX-License-Identifier: MIT
// Explicit authored scene/prefab/move acceptance; never installs or licenses Unity.
import {mkdirSync,mkdtempSync,copyFileSync,writeFileSync,readFileSync,realpathSync,statSync,lstatSync,rmSync,unlinkSync,appendFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {parseArgs,prepareProject,cliCheck} from './run.mjs';
import {verifyUnityNativeSceneFixture,UNITY_NATIVE_MOVED_PREFAB,Outputs} from '../../../dist/index.js';

const here=dirname(fileURLToPath(import.meta.url));
export function prepareSceneProject(project,version,token){
  prepareProject(project,version,token);
  const fixture=join(project,'Assets','SimContextNativeFixture');
  copyFileSync(join(here,'SceneAcceptanceComponent.cs'),join(fixture,'SceneAcceptanceComponent.cs'));
  copyFileSync(join(here,'SceneAcceptanceBatch.cs'),join(fixture,'Editor','SceneAcceptanceBatch.cs'));
}
const writeJson=(path,data)=>writeFileSync(path,JSON.stringify(data,null,2)+'\n',{encoding:'utf8',flag:'wx'});
const cli=fileURLToPath(new URL('../../../dist/cli/index.js',import.meta.url));
const readJson=path=>JSON.parse(readFileSync(path,'utf8'));

// Keep the actual Editor launch separate from portable post-capture checks.
async function loadProtocolClient(){
  try{
    const {Client}=await import('@modelcontextprotocol/client');
    const {StdioClientTransport}=await import('@modelcontextprotocol/client/stdio');
    return {Client,StdioClientTransport};
  }catch{
    throw new Error('Scene acceptance requires the local optional MCP client @modelcontextprotocol/client@2.6.0.');
  }
}
export async function verifyGuardedSceneContext(project,output,capture,oracle,token){
  // This mutation control is only for the fresh authored fixture, not external projects.
  const root=realpathSync.native(project),marker=join(root,'simcontext-native-fixture.marker');
  if(!token||lstatSync(marker).isSymbolicLink()||readFileSync(marker,'utf8')!==token)
    throw new Error('Guarded scene acceptance requires the isolated fixture marker.');
  const {Client,StdioClientTransport}=await loadProtocolClient();
  const kit=join(realpathSync.native(output),'scene-moved-guarded');
  const preparation=cliCheck(['--prepare-unity-editor-context',root,capture,kit],0);
  if(preparation.captureId!==oracle.movedCaptureId||preparation.snapshotId!==oracle.movedSnapshotId||
    preparation.selectedAssets!==oracle.selectedAssets||preparation.checkedFiles!==oracle.selectedAssets*2||
    preparation.graphValid!==true||preparation.missingReferences!==0||preparation.hostConfigured!==false)
    throw new Error('Guarded preparation and moved fixture oracle disagree.');
  const previewPath=join(kit,'MCP-preview.json');
  const expected={command:process.execPath,args:[cli,'--guarded-unity',root,join(kit,'reviewed-export.json'),join(kit,'revision.json')]};
  const endpoint=readJson(previewPath).mcpServers?.['simcontext-unity'];
  if(JSON.stringify(endpoint)!==JSON.stringify(expected))throw new Error('Guarded preview does not match the local expected command.');
  const edge=oracle.requiredDirectEdges[0],prefab='unity-'+edge.prerequisite,scene='unity-'+edge.consumer;
  const client=new Client({name:'simcontext-native-scene-acceptance',version:'1.0.0'});
  try{
    await client.connect(new StdioClientTransport(expected));
    const graph=await client.callTool({name:'analyze_resource_graph',arguments:{}});
    const result=await client.callTool({name:'analyze_impact',arguments:{resourceId:prefab}});
    const observedGraph=Outputs.analyze_resource_graph.parse(graph.structuredContent);
    const observedImpact=Outputs.analyze_impact.parse(result.structuredContent);
    if(graph.isError||result.isError||observedGraph.snapshotId!==oracle.movedSnapshotId||
      observedImpact.snapshotId!==oracle.movedSnapshotId||!observedGraph.data.valid||
      observedGraph.data.resourceCount!==oracle.selectedAssets||
      observedImpact.data.changed!==prefab||!observedImpact.data.directlyAffected.includes(scene))
      throw new Error('Guarded MCP did not return the known scene consumer for the moved prefab.');
    // The output preview itself must not be retained after the disposable project is deleted.
    // Change only the fixture's moved prefab metadata; restore exact bytes even after a failure.
    const changed=join(root,UNITY_NATIVE_MOVED_PREFAB+'.meta');
    if(lstatSync(changed).isSymbolicLink()||realpathSync.native(changed)!==changed)
      throw new Error('Fixture meta must be a canonical local file.');
    const original=readFileSync(changed);
    try{
      appendFileSync(changed,'\n# SimContext acceptance: disposable revision drift\n');
      const denied=spawnSync(expected.command,expected.args,{input:'',encoding:'utf8',timeout:20000,maxBuffer:2*1024*1024});
      if(denied.error||denied.status!==1||denied.stdout!==''||!/review|stale|revision/i.test(denied.stderr))
        throw new Error('Fresh guarded startup did not refuse the changed fixture metadata.');
      const frozen=await client.callTool({name:'analyze_impact',arguments:{resourceId:prefab}});
      if(frozen.isError||JSON.stringify(Outputs.analyze_impact.parse(frozen.structuredContent))!==JSON.stringify(observedImpact))
        throw new Error('Already-open guarded context changed unexpectedly.');
    }finally{writeFileSync(changed,original);}
    const restored=cliCheck(['--guarded-unity-host-config',root,join(kit,'reviewed-export.json'),join(kit,'revision.json')],0);
    if(JSON.stringify(restored.mcpServers?.['simcontext-unity'])!==JSON.stringify(expected))
      throw new Error('Restoring exact fixture bytes did not recover fresh guarded startup.');
    unlinkSync(previewPath);
    return {schema:'simcontext-unity-scene-guarded-loop/v1',verifiedEditor:false,verifiedLive:false,
      evidence:'selected-byte-guard-and-local-mcp-protocol',captureId:preparation.captureId,
      snapshotId:preparation.snapshotId,revisionId:preparation.revisionId,selectedAssets:preparation.selectedAssets,
      checkedFiles:preparation.checkedFiles,knownConsumer:{prefab,scene},
      staleStartupExitCode:1,existingSessionFrozen:true,restoredPreviewMatches:true,ephemeralPreviewRemoved:true};
  }finally{await client.close();}
}
export async function runScene(args){
  const opt=parseArgs(args),unity=realpathSync(opt.unity),output=resolve(opt.output);
  if(!statSync(unity).isFile())throw new Error('Select the trusted installed Unity executable, not a folder or Hub.');
  // Fail on missing local optional dependencies before launching the Editor.
  await loadProtocolClient();cliCheck(['--doctor','--require','unity-text'],0);
  mkdirSync(output);
  const project=mkdtempSync(join(tmpdir(),'simcontext-unity-scene-')),token=randomBytes(32).toString('hex');
  let completed=false;
  try{
    prepareSceneProject(project,opt.version,token);
    const result=spawnSync(unity,['-batchmode','-nographics','-quit','-projectPath',project,'-executeMethod',
      'SimContext.NativeAcceptance.SceneAcceptanceBatch.Run','-logFile',join(output,'editor.log')],{
      env:{...process.env,SIMCONTEXT_UNITY_FIXTURE_TOKEN:token,SIMCONTEXT_UNITY_FIXTURE_OUTPUT:output,SIMCONTEXT_UNITY_FIXTURE_VERSION:opt.version},
      stdio:'ignore',timeout:300000,windowsHide:true,
    });
    if(result.error||result.status!==0)throw new Error('Editor did not complete; inspect the local editor.log. No native pass.');
    const paths=['scene-full','scene-partial','scene-moved'].map(name=>join(output,name+'.json'));
    const oracle=verifyUnityNativeSceneFixture(...paths.map(path=>readFileSync(path)),opt.version);
    const cases=[{name:'scene-full',exit:0,id:oracle.fullCaptureId,manifest:oracle.fullManifest},
      {name:'scene-partial',exit:2,id:oracle.partialCaptureId,manifest:oracle.partialManifest},
      {name:'scene-moved',exit:0,id:oracle.movedCaptureId,manifest:oracle.movedManifest}];
    for(const c of cases){
      const capture=join(output,c.name+'.json'),report=cliCheck(['--check-unity-editor-capture',capture],c.exit);
      if(report.captureId!==c.id)throw new Error('CLI and scene fixture oracle disagree.');
      const reviewed=join(output,c.name+'-reviewed.json');
      writeJson(reviewed,cliCheck(['--extract-unity-editor-export',capture],c.exit));
      const manifest=cliCheck(['--import-unity',reviewed],c.exit);
      if(JSON.stringify(manifest)!==JSON.stringify(c.manifest))throw new Error('Installed importer and scene fixture oracle disagree.');
      writeJson(join(output,c.name+'-manifest.json'),manifest);
    }
    const diff=cliCheck(['--diff',join(output,'scene-full-manifest.json'),join(output,'scene-moved-manifest.json')],0);
    if(JSON.stringify(diff)!==JSON.stringify(oracle.moveDiff))throw new Error('Installed revision diff and scene fixture oracle disagree.');
    writeJson(join(output,'scene-move-diff.json'),diff);
    const guarded=await verifyGuardedSceneContext(project,output,paths[2],oracle,token);
    writeJson(join(output,'scene-guarded-loop.json'),guarded);
    const {fullManifest,partialManifest,movedManifest,...evidence}=oracle;
    writeJson(join(output,'native-scene-report.json'),{...evidence,observedLocalEditorProcess:true,editorExitCode:0,
      completeImportExitCode:0,partialImportExitCode:2,movedImportExitCode:0,guardedLoop:guarded,note:'Local process observed; not signed or externally attested.'});
    completed=true;console.log('Unity native scene fixture passed: scene/prefab refs, omission, GUID-preserving move guarded context, local MCP and stale startup refusal.');
  }finally{
    if(completed)rmSync(project,{recursive:true,force:true});
    else console.error('Native scene acceptance not passed. Local diagnostic project retained at: '+project);
  }
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{await runScene(process.argv.slice(2));}catch(e){console.error(e instanceof Error?e.message:'Unity native scene acceptance failed.');process.exitCode=1;}
}

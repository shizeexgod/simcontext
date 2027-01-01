// SPDX-License-Identifier: MIT
// Explicit authored scene/prefab/move acceptance; never installs or licenses Unity.
import {mkdirSync,mkdtempSync,copyFileSync,writeFileSync,readFileSync,realpathSync,statSync,rmSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {parseArgs,prepareProject,cliCheck} from './run.mjs';
import {verifyUnityNativeSceneFixture} from '../../../dist/index.js';

const here=dirname(fileURLToPath(import.meta.url));
export function prepareSceneProject(project,version,token){
  prepareProject(project,version,token);
  const fixture=join(project,'Assets','SimContextNativeFixture');
  copyFileSync(join(here,'SceneAcceptanceComponent.cs'),join(fixture,'SceneAcceptanceComponent.cs'));
  copyFileSync(join(here,'SceneAcceptanceBatch.cs'),join(fixture,'Editor','SceneAcceptanceBatch.cs'));
}
const writeJson=(path,data)=>writeFileSync(path,JSON.stringify(data,null,2)+'\n',{encoding:'utf8',flag:'wx'});
export function runScene(args){
  const opt=parseArgs(args),unity=realpathSync(opt.unity),output=resolve(opt.output);
  if(!statSync(unity).isFile())throw new Error('Select the trusted installed Unity executable, not a folder or Hub.');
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
    const {fullManifest,partialManifest,movedManifest,...evidence}=oracle;
    writeJson(join(output,'native-scene-report.json'),{...evidence,observedLocalEditorProcess:true,editorExitCode:0,
      completeImportExitCode:0,partialImportExitCode:2,movedImportExitCode:0,note:'Local process observed; not signed or externally attested.'});
    completed=true;console.log('Unity native scene fixture passed: scene/prefab refs, omission, GUID-preserving move and installed CLI.');
  }finally{
    if(completed)rmSync(project,{recursive:true,force:true});
    else console.error('Native scene acceptance not passed. Local diagnostic project retained at: '+project);
  }
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{runScene(process.argv.slice(2));}catch(e){console.error(e instanceof Error?e.message:'Unity native scene acceptance failed.');process.exitCode=1;}
}

// SPDX-License-Identifier: MIT
// Explicit, opt-in native acceptance. Never downloads or licenses Unity.
import {mkdirSync,mkdtempSync,copyFileSync,cpSync,writeFileSync,readFileSync,realpathSync,statSync,existsSync,rmSync,readdirSync} from 'node:fs';
import {join,resolve,isAbsolute,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {verifyUnityNativeFixture} from '../../../dist/index.js';

const here=dirname(fileURLToPath(import.meta.url));
const cli=fileURLToPath(new URL('../../../dist/cli/index.js',import.meta.url));
export function parseArgs(args){
  const flags={};
  if(args.length!==6)throw new Error('Usage: node run.mjs --unity /absolute/Unity --version 6000.x.yf1 --output /new/local/directory');
  for(let i=0;i<args.length;i+=2){
    const key=args[i],value=args[i+1];
    if(!['--unity','--version','--output'].includes(key)||!value||Object.hasOwn(flags,key))throw new Error('Choose exactly one Editor, version and new output.');
    flags[key]=value;
  }
  if(!isAbsolute(flags['--unity'])||!isAbsolute(flags['--output'])||
    !/^6000\.\d+\.\d+[abfp]\d+(?:[a-zA-Z]\d+)?$/.test(flags['--version']))throw new Error('Use absolute paths and the exact Unity 6 Editor version.');
  return {unity:flags['--unity'],version:flags['--version'],output:flags['--output']};
}
export function prepareProject(project,version,token){
  if(!statSync(project).isDirectory()||readdirSync(project).length!==0)throw new Error("Fixture project directory must be empty.");
  mkdirSync(join(project,'Assets','SimContextNativeFixture','Editor'),{recursive:true});
  mkdirSync(join(project,'Packages'));mkdirSync(join(project,'ProjectSettings'));
  writeFileSync(join(project,'Packages','manifest.json'),'{"dependencies":{}}\n',{flag:'wx'});
  writeFileSync(join(project,'ProjectSettings','ProjectVersion.txt'),'m_EditorVersion: '+version+'\n',{flag:'wx'});
  writeFileSync(join(project,'simcontext-native-fixture.marker'),token,{flag:'wx'});
  copyFileSync(join(here,'AcceptanceNode.cs'),join(project,'Assets','SimContextNativeFixture','AcceptanceNode.cs'));
  copyFileSync(join(here,'AcceptanceBatch.cs'),join(project,'Assets','SimContextNativeFixture','Editor','AcceptanceBatch.cs'));
  // Exercise the actual shipped local package, not a second copied bridge.
  cpSync(join(here,'..','com.flov.simcontext'),join(project,'Packages','com.flov.simcontext'),{recursive:true,errorOnExist:true,force:false});
}
const writeJson=(path,data)=>writeFileSync(path,JSON.stringify(data,null,2)+'\n',{encoding:'utf8',flag:'wx'});
export function cliCheck(args,expected){
  const result=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:20000,maxBuffer:2*1024*1024});
  if(result.error||result.status!==expected)throw new Error('Installed CLI check failed: '+args[0]+' (expected '+expected+', received '+result.status+')');
  return JSON.parse(result.stdout);
}
export function run(args){
  const opt=parseArgs(args),unity=realpathSync(opt.unity),output=resolve(opt.output);
  if(!statSync(unity).isFile())throw new Error('Select the trusted installed Unity executable, not a folder or Hub.');
  // mkdir without recursive means existing output and missing parents are both refused.
  mkdirSync(output);
  const project=mkdtempSync(join(tmpdir(),'simcontext-unity-native-')),token=randomBytes(32).toString('hex');
  let completed=false;
  try{
    prepareProject(project,opt.version,token);
    const result=spawnSync(unity,['-batchmode','-nographics','-quit','-projectPath',project,'-executeMethod',
      'SimContext.NativeAcceptance.AcceptanceBatch.Run','-logFile',join(output,'editor.log')],{
      env:{...process.env,SIMCONTEXT_UNITY_FIXTURE_TOKEN:token,SIMCONTEXT_UNITY_FIXTURE_OUTPUT:output,SIMCONTEXT_UNITY_FIXTURE_VERSION:opt.version},
      stdio:'ignore',timeout:300000,windowsHide:true,
    });
    if(result.error||result.status!==0)throw new Error('Editor did not complete; inspect the local editor.log. No native pass.');
    const full=join(output,'full.json'),partial=join(output,'partial.json');
    if(!existsSync(full)||!existsSync(partial))throw new Error('Editor did not produce both captures. No native pass.');
    const oracle=verifyUnityNativeFixture(readFileSync(full),readFileSync(partial),opt.version);
    const fullCheck=cliCheck(['--check-unity-editor-capture',full],0),partialCheck=cliCheck(['--check-unity-editor-capture',partial],2);
    if(fullCheck.captureId!==oracle.fullCaptureId||partialCheck.captureId!==oracle.partialCaptureId)
      throw new Error('CLI and fixture oracle disagree.');
    const fullExport=join(output,'full-reviewed.json'),partialExport=join(output,'partial-reviewed.json');
    writeJson(fullExport,cliCheck(['--extract-unity-editor-export',full],0));writeJson(partialExport,cliCheck(['--extract-unity-editor-export',partial],2));
    const fullManifest=cliCheck(['--import-unity',fullExport],0),partialManifest=cliCheck(['--import-unity',partialExport],2);
    if(JSON.stringify(fullManifest)!==JSON.stringify(oracle.fullManifest)||JSON.stringify(partialManifest)!==JSON.stringify(oracle.partialManifest))
      throw new Error('Installed importer and fixture oracle disagree.');
    writeJson(join(output,'full-manifest.json'),fullManifest);writeJson(join(output,'partial-manifest.json'),partialManifest);
    const {fullManifest:_,partialManifest:__,...evidence}=oracle;
    writeJson(join(output,'native-report.json'),{...evidence,observedLocalEditorProcess:true,editorExitCode:0,
      completeImportExitCode:0,partialImportExitCode:2,note:'Local process observed; not signed or externally attested.'});
    completed=true;
    console.log('Unity native fixture passed: direct edges, explicit omitted Leaf, installed CLI round-trip.');
  }finally{
    if(completed)rmSync(project,{recursive:true,force:true});
    else console.error('Native acceptance not passed. Local diagnostic project retained at: '+project);
  }
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{run(process.argv.slice(2));}catch(e){console.error(e instanceof Error?e.message:'Unity native acceptance failed.');process.exitCode=1;}
}

import {mkdirSync,mkdtempSync,realpathSync,lstatSync,writeFileSync,rmSync} from 'node:fs';
import {join,resolve,relative,isAbsolute,sep,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {parseManifest,readExplicitJson} from '../../project/manifest.js';
import {analyzeGraph} from '../../project/graph.js';
import {captureSourceInventory} from '../../source/inventory.js';
import {exportReviewedGodot,parseReviewedGodotSelection,GodotExportError} from './native.js';

const encode=(value:unknown)=>Buffer.from(JSON.stringify(value),'utf8');
/** Create a frozen, ready-to-guard native Godot context from the exact reviewed
 * selection. Verify selected bytes on both sides of the engine enumeration.
 * Does not scan the project, run gameplay or infer script dependencies. */
export async function prepareGodotContext(root:string,selectionFile:string,outputDirectory:string){
  const project=resolve(root),dest=resolve(outputDirectory);
  if(realpathSync.native(project)!==project||!lstatSync(project).isDirectory())throw new GodotExportError('Choose the canonical trusted Godot project directory.');
  const local=relative(project,dest);
  if(local===''||local!=='..'&&!local.startsWith('..'+sep)&&!isAbsolute(local)||realpathSync.native(dirname(dest))!==dirname(dest))
    throw new GodotExportError('Choose a new canonical output directory outside the project.');
  try{lstatSync(dest);throw new GodotExportError('Output already exists. Choose a new directory.');}
  catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  const bytes=await readExplicitJson(selectionFile),chosen=parseReviewedGodotSelection(bytes);
  const {selectionVersion:_,resources,...metadata}=chosen;
  const preview=parseManifest(encode({manifestVersion:1,...metadata,resources:resources.map(({path:__,...r})=>({...r,dependencies:'dependencies' in r?[...r.dependencies].sort():[]}))}));
  const sorted=[...resources].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  let configId='project-config';
  for(let i=1;sorted.some(r=>r.id===configId);i++)configId='project-config-'+i;
  // project.godot is an explicit documented extra file, mapped to the first reviewed
  // resource only for the generic inventory contract, not a semantic dependency.
  const files=[...sorted.map(r=>({id:r.id,resourceId:r.id,path:r.path})),{id:configId,resourceId:sorted[0]!.id,path:'project.godot'}];
  const fileSelection={sourceFilesVersion:1 as const,project:{id:chosen.project.id,example:chosen.project.example},files};
  const before=await captureSourceInventory(preview,project,{...fileSelection,snapshotId:preview.snapshotId});
  if(!before.complete)throw new GodotExportError('Missing selected Godot resource or project.godot.');
  const temp=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-godot-prepare-')));
  try{
    const frozen=join(temp,'selection.json');writeFileSync(frozen,bytes,{flag:'wx'});
    const exported=await exportReviewedGodot(project,frozen,join(temp,'native-context.json'));
    const snapshot=parseManifest(encode(exported.manifest));
    const sourceFiles={...fileSelection,snapshotId:snapshot.snapshotId};
    const inventory=await captureSourceInventory(snapshot,project,sourceFiles);
    const prior=new Map(before.files.map(f=>[f.id,f]));
    if(!inventory.complete||before.files.length!==inventory.files.length||inventory.files.some(f=>{
      const old=prior.get(f.id);return !old||old.path!==f.path||old.resourceId!==f.resourceId||old.digest!==f.digest||old.bytes!==f.bytes;
    }))throw new GodotExportError('Selected Godot file bytes changed during metadata preparation. Repeat on a stable reviewed copy.');
    const graph=analyzeGraph(snapshot.manifest.resources);
    if(!graph.valid)throw new GodotExportError('Reviewed Godot dependency graph is invalid. Resolve it before context preparation.');
    const report={schema:'simcontext-godot-prepared-context/v1' as const,evidence:'local-native-metadata-and-selected-byte-fingerprints' as const,
      verifiedLive:false as const,snapshotId:snapshot.snapshotId,inventoryId:inventory.inventoryId,
      selectedResources:resources.length,selectedFiles:inventory.files.length,projectFileIncluded:true,
      graphValid:graph.valid,...(exported.report?{nativeMetadata:exported.report}:{})};
    const outputs={'manifest.json':snapshot.manifest,'source-files.json':sourceFiles,'inventory.json':inventory,'preparation.json':report};
    mkdirSync(dest);
    for(const [name,value] of Object.entries(outputs))writeFileSync(join(dest,name),JSON.stringify(value,null,2)+'\n',{encoding:'utf8',flag:'wx'});
    return report;
  }finally{rmSync(temp,{recursive:true,force:true});}
}

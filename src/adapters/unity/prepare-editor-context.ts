import {lstatSync,mkdirSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseUnityEditorCapture} from './editor-capture.js';
import {captureUnityAssetRevision,validateUnityAssetRevision} from './asset-revision.js';
import {createUnitySourceSelection} from './prepare-context.js';
import {createGuardedUnityContext} from './guarded-context.js';
import {captureSourceInventory} from '../../source/inventory.js';
import {captureSourceNavigation} from '../../source/navigation.js';

export interface UnityEditorPreparationOptions {index?:boolean;allowPartial?:boolean}
const inside=(root:string,path:string)=>{
  const local=relative(root,path);
  return local===''||(!isAbsolute(local)&&local!=='..'&&!local.startsWith('..'+sep));
};
/** Consume a user-selected Editor envelope, validate matching local asset/meta
 * bytes and produce an exclusive ready-to-review guarded startup kit.
 * The envelope is not proof of actual Editor execution. */
export async function prepareUnityEditorContext(root:string,captureBytes:Uint8Array,outDirectory:string,
  options:UnityEditorPreparationOptions={}){
  const owned=Buffer.from(captureBytes),capture=parseUnityEditorCapture(owned);
  const index=options.index===true,allowPartial=options.allowPartial===true;
  const project=resolve(root),out=resolve(outDirectory);
  const checkDestination=()=>{
    if(realpathSync.native(project)!==project||!lstatSync(project).isDirectory()||
      realpathSync.native(dirname(out))!==dirname(out)||inside(project,out))
      throw new Error('Choose canonical project root and new output outside the project.');
    try{lstatSync(out);throw new Error('Choose a new output directory.');}
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  };
  checkDestination();
  const originalReviewed=Buffer.from(JSON.stringify(capture.reviewedExport),'utf8');
  const baseline=await captureUnityAssetRevision(project,originalReviewed);
  const {selected}=validateUnityAssetRevision(baseline);
  const reviewed=Buffer.from(JSON.stringify(selected.reviewedExport),'utf8');
  if(selected.snapshot.snapshotId!==capture.report.snapshotId)throw new Error('Reviewed capture snapshot and byte inventory disagree.');
  let navigation:undefined|{inventory:Awaited<ReturnType<typeof captureSourceInventory>>;index:Awaited<ReturnType<typeof captureSourceNavigation>>};
  let sourceFiles:undefined|ReturnType<typeof createUnitySourceSelection>['sourceFiles'];
  if(index){
    const selection=createUnitySourceSelection(reviewed);sourceFiles=selection.sourceFiles;
    const inventory=await captureSourceInventory(selection.snapshot,project,sourceFiles);
    const declarationIndex=await captureSourceNavigation(selection.snapshot,project,inventory);
    navigation={inventory,index:declarationIndex};
  }
  // Verify again after optional syntax capture, not only at its start.
  const guarded=await createGuardedUnityContext(project,reviewed,baseline,{allowPartial,...(navigation?{sourceNavigation:navigation}:{})});
  const report={schema:'simcontext-unity-editor-preparation/v1' as const,
    evidence:'declared-editor-envelope-and-selected-local-byte-check' as const,verifiedEditor:false as const,verifiedLive:false as const,
    editorVersion:capture.editorVersion,captureId:capture.report.captureId,snapshotId:guarded.report.snapshotId,revisionId:baseline.revisionId,
    selectedAssets:capture.report.selectedAssets,checkedFiles:baseline.inventory.files.length,graphValid:guarded.report.graphValid,
    missingReferences:guarded.report.missingReferences,partialAllowed:allowPartial,indexedScripts:navigation?.inventory.files.length??0,
    indexedDeclarations:navigation?.index.files.reduce((n,f)=>n+f.symbols.length,0)??0,hostConfigured:false as const,
    files:{capture:'editor-capture.json',reviewed:'reviewed-export.json',manifest:'manifest.json',revision:'revision.json',
      preview:'MCP-preview.json',...(navigation?{selection:'source-files.json',inventory:'inventory.json',index:'index.json'}:{})}};
  const cli=fileURLToPath(new URL('../../cli/index.js',import.meta.url));
  const preview={mcpServers:{'simcontext-unity':{command:process.execPath,args:[cli,'--guarded-unity',project,
    join(out,'reviewed-export.json'),join(out,'revision.json'),...(allowPartial?['--allow-partial']:[]),
    ...(navigation?['--source-navigation',join(out,'inventory.json'),join(out,'index.json')]:[])]}}};
  checkDestination();mkdirSync(out);
  const write=(file:string,data:unknown)=>writeFileSync(join(out,file),JSON.stringify(data,null,2)+'\n',{encoding:'utf8',flag:'wx'});
  // Preserve exact envelope bytes to make captureId independently reproducible.
  writeFileSync(join(out,'editor-capture.json'),owned,{flag:'wx'});
  write('reviewed-export.json',selected.reviewedExport);write('manifest.json',selected.snapshot.manifest);
  write('revision.json',baseline);write('MCP-preview.json',preview);
  if(navigation){write('source-files.json',sourceFiles);write('inventory.json',navigation.inventory);write('index.json',navigation.index);}
  write('preparation.json',report);return report;
}

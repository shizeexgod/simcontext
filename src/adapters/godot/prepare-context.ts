import {mkdirSync,mkdtempSync,realpathSync,lstatSync,writeFileSync,rmSync} from 'node:fs';
import {join,resolve,relative,isAbsolute,sep,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {parseManifest,readExplicitJson,type Snapshot} from '../../project/manifest.js';
import {compareSnapshots} from '../../project/diff.js';
import {analyzeImpact} from '../../project/impact.js';
import {analyzeGraph} from '../../project/graph.js';
import {captureSourceInventory,inventoryForSnapshot,parseSourceInventoryJson,type SourceInventory} from '../../source/inventory.js';
import {captureSourceNavigation,refreshSourceNavigation,parseSourceNavigationJson} from '../../source/navigation.js';
import {exportReviewedGodot,parseReviewedGodotSelection,GodotExportError} from './native.js';

export interface GodotPreparationOptions {
  indexCSharp?:boolean;
  /** Explicit trusted prior prepared artifacts. Identities are consistency checks, not signatures. */
  previous?:{snapshot:Snapshot;inventory:unknown;navigation?:{inventory:unknown;index:unknown}};
}
const inside=(root:string,path:string)=>{
  const local=relative(root,path);
  return local===''||(!isAbsolute(local)&&local!=='..'&&!local.startsWith('..'+sep));
};
export async function loadGodotPreviousContext(directory:string,root:string,outputDirectory:string):Promise<NonNullable<GodotPreparationOptions['previous']>>{
  const prior=resolve(directory),project=resolve(root),out=resolve(outputDirectory);
  if(realpathSync.native(prior)!==prior||!lstatSync(prior).isDirectory()||inside(project,prior)||inside(prior,out))
    throw new GodotExportError('Choose a canonical previous context outside the project and a separate new output directory.');
  const exists=(name:string)=>{
    try{lstatSync(join(prior,name));return true;}
    catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return false;throw error;}
  };
  const hasInventory=exists('navigation-inventory.json'),hasIndex=exists('navigation-index.json');
  if(hasInventory!==hasIndex)throw new GodotExportError('Previous C# navigation requires both inventory and index.');
  return {snapshot:parseManifest(await readExplicitJson(join(prior,'manifest.json'))),
    inventory:parseSourceInventoryJson(await readExplicitJson(join(prior,'inventory.json'))),
    ...(hasInventory?{navigation:{inventory:parseSourceInventoryJson(await readExplicitJson(join(prior,'navigation-inventory.json'))),
      index:parseSourceNavigationJson(await readExplicitJson(join(prior,'navigation-index.json')))}}:{})};
}
/** Compare by reviewed resource and path. Inventory bookkeeping IDs may shift
 * when adjacent UID files are added; that is not evidence of an asset move. */
function comparePrepared(before:Snapshot,old:SourceInventory,after:Snapshot,current:SourceInventory){
  const metadata=compareSnapshots(before,after);
  const side=(inventory:SourceInventory,id:string)=>inventory.files.filter(f=>f.resourceId===id&&f.path!=='project.godot')
    .map(({path,bytes,digest})=>({path,bytes,digest})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  const ids=[...new Set([...before.manifest.resources.map(r=>r.id),...after.manifest.resources.map(r=>r.id)])].sort();
  const rows=ids.map(resourceId=>{
    const a=side(old,resourceId),b=side(current,resourceId),left=new Map(a.map(f=>[f.path,f])),right=new Map(b.map(f=>[f.path,f]));
    const added=b.filter(f=>!left.has(f.path)).map(f=>f.path),removed=a.filter(f=>!right.has(f.path)).map(f=>f.path);
    const changed=b.filter(f=>{const prior=left.get(f.path);return prior&&(prior.digest!==f.digest||prior.bytes!==f.bytes);}).map(f=>f.path);
    return {resourceId,added,removed,changed};
  }).filter(r=>r.added.length||r.removed.length||r.changed.length);
  const previousConfig=old.files.find(f=>f.path==='project.godot')!,nextConfig=current.files.find(f=>f.path==='project.godot')!;
  const projectConfigChanged=previousConfig.digest!==nextConfig.digest||previousConfig.bytes!==nextConfig.bytes;
  const roots=[...new Set([...rows.map(r=>r.resourceId),...metadata.impact.roots])].sort();
  const affected=[...new Set(roots.flatMap(id=>[...analyzeImpact(before.manifest.resources,id).allAffected,
    ...analyzeImpact(after.manifest.resources,id).allAffected]))].filter(id=>!roots.includes(id)).sort();
  return {schema:'simcontext-godot-context-comparison/v1' as const,evidence:'reviewed-native-metadata-and-selected-file-revisions' as const,
    verifiedLive:false as const,beforeSnapshotId:before.snapshotId,afterSnapshotId:after.snapshotId,
    beforeInventoryId:old.inventoryId,afterInventoryId:current.inventoryId,metadata,rows,
    projectConfigChanged,impact:{scope:'reviewed-declared-resource-graph-only' as const,roots,affected,
      configurationImpactUnclassified:projectConfigChanged}};
}
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value),'utf8');
/** Create a frozen, ready-to-guard native Godot context from the exact reviewed
 * selection. Verify selected bytes on both sides of the engine enumeration.
 * Does not scan the project, run gameplay or infer script dependencies. */
export async function prepareGodotContext(root:string,selectionFile:string,outputDirectory:string,options:GodotPreparationOptions={}){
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
  const previous=options.previous===undefined?undefined:structuredClone(options.previous);
  const prior=previous?inventoryForSnapshot(previous.snapshot,previous.inventory):undefined;
  if(prior&&(!analyzeGraph(previous!.snapshot.manifest.resources).valid||prior.project.id!==chosen.project.id||
    prior.project.example!==chosen.project.example||!prior.files.some(f=>f.path==='project.godot')||
    previous!.snapshot.manifest.resources.some(r=>!prior.files.some(f=>f.resourceId===r.id&&f.path!=='project.godot'))))
    throw new GodotExportError('Previous context must be complete and belong to the same reviewed project.');
  const priorNavigation=prior&&previous?.navigation?inventoryForSnapshot(previous.snapshot,previous.navigation.inventory):undefined;
  if(priorNavigation&&(priorNavigation.files.some(f=>!f.path.endsWith('.cs')||
    !prior!.files.some(p=>p.path===f.path&&p.id===f.id&&p.resourceId===f.resourceId&&p.digest===f.digest&&p.bytes===f.bytes))||
    prior!.files.filter(f=>f.path.endsWith('.cs')).length!==priorNavigation.files.length))
    throw new GodotExportError('Previous C# inventory does not match its full selected bytes.');
  const indexCSharp=options.indexCSharp===true||!!priorNavigation;
  const sorted=[...resources].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  let configId='project-config';
  for(let i=1;sorted.some(r=>r.id===configId);i++)configId='project-config-'+i;
  // project.godot is an explicit documented extra file, mapped to the first reviewed
  // resource only for the generic inventory contract, not a semantic dependency.
  const files=[...sorted.map(r=>({id:r.id,resourceId:r.id,path:r.path})),{id:configId,resourceId:sorted[0]!.id,path:'project.godot'}];
  const scripts=files.filter(f=>f.path.endsWith('.cs'));
  const uidMissing:string[]=[],uidSidecars:{id:string,resourceId:string,path:string}[]=[];
  const usedIds=new Set(files.map(f=>f.id));let uidSequence=1;
  // Adjacent existing script UID files are explicitly scoped by selected paths,
  // never discovered via project scanning. Absent sidecars are reported, not
  // promised absent from later revisions.
  for(const r of sorted.filter(r=>/\.(?:gd|cs)$/.test(r.path))){
    const path=r.path+'.uid';let present=true;
    try{lstatSync(join(project,...path.split('/')));}
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;present=false;}
    if(!present){uidMissing.push(r.id);continue;}
    let id:string;do{id='script-uid-'+uidSequence++;}while(usedIds.has(id));usedIds.add(id);
    uidSidecars.push({id,resourceId:r.id,path});
  }
  files.push(...uidSidecars);
  if(indexCSharp&&!scripts.length)throw new GodotExportError('Select reviewed C# script resources before enabling --index-csharp.');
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
    const beforeById=new Map(before.files.map(f=>[f.id,f]));
    if(!inventory.complete||before.files.length!==inventory.files.length||inventory.files.some(f=>{
      const old=beforeById.get(f.id);return !old||old.path!==f.path||old.resourceId!==f.resourceId||old.digest!==f.digest||old.bytes!==f.bytes;
    }))throw new GodotExportError('Selected Godot file bytes changed during metadata preparation. Repeat on a stable reviewed copy.');
    const graph=analyzeGraph(snapshot.manifest.resources);
    if(!graph.valid)throw new GodotExportError('Reviewed Godot dependency graph is invalid. Resolve it before context preparation.');
    let navigation:undefined|{sourceFiles:typeof sourceFiles,inventory:Awaited<ReturnType<typeof captureSourceInventory>>,index:Awaited<ReturnType<typeof captureSourceNavigation>>};
    let refresh:undefined|Awaited<ReturnType<typeof refreshSourceNavigation>>['report'];
    if(indexCSharp){
      const selection={...sourceFiles,files:scripts};
      const reviewed=await captureSourceInventory(snapshot,project,selection);
      const byId=new Map(inventory.files.map(f=>[f.id,f]));
      if(!reviewed.complete||reviewed.files.some(f=>{
        const original=byId.get(f.id);
        return !original||original.path!==f.path||original.resourceId!==f.resourceId||original.bytes!==f.bytes||original.digest!==f.digest;
      }))throw new GodotExportError('Selected C# bytes changed during preparation. Repeat on a stable reviewed copy.');
      const updated=priorNavigation&&previous?.navigation?await refreshSourceNavigation(previous.snapshot,priorNavigation,previous.navigation.index,
        snapshot,project,reviewed):undefined;
      const index=updated?.index??await captureSourceNavigation(snapshot,project,reviewed);
      refresh=updated?.report;
      navigation={sourceFiles:selection,inventory:reviewed,index};
    }
    const final=await captureSourceInventory(snapshot,project,sourceFiles);
    if(!final.complete||final.inventoryId!==inventory.inventoryId)
      throw new GodotExportError('Selected Godot bytes changed before publishing prepared context. Repeat on a stable reviewed copy.');
    for(const id of uidMissing){
      const path=sorted.find(r=>r.id===id)!.path+'.uid';
      try{lstatSync(join(project,...path.split('/')));throw new GodotExportError('A selected script UID sidecar appeared during preparation. Repeat on a stable reviewed copy.');}
      catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    }
    const comparison=previous&&prior?comparePrepared(previous.snapshot,prior,snapshot,inventory):undefined;
    const report={schema:'simcontext-godot-prepared-context/v1' as const,evidence:'local-native-metadata-and-selected-byte-fingerprints' as const,
      verifiedLive:false as const,snapshotId:snapshot.snapshotId,inventoryId:inventory.inventoryId,
      selectedResources:resources.length,selectedFiles:inventory.files.length,projectFileIncluded:true,engineVersion:exported.engineVersion,scriptUidSidecars:uidSidecars.length,scriptUidNotPresent:uidMissing,
      graphValid:graph.valid,...(comparison?{refresh:{beforeInventoryId:comparison.beforeInventoryId,changedResources:comparison.impact.roots.length,
        affectedResources:comparison.impact.affected.length,projectConfigChanged:comparison.projectConfigChanged,navigation:refresh??null}}:{}),...(exported.report?{nativeMetadata:exported.report}:{}),
      ...(navigation?{sourceNavigation:{language:'csharp',inventoryId:navigation.inventory.inventoryId,indexId:navigation.index.indexId,
        indexedFiles:navigation.inventory.files.length,indexedDeclarations:navigation.index.files.reduce((n,f)=>n+f.symbols.length,0)}}:{})};
    const cli=fileURLToPath(new URL('../../cli/index.js',import.meta.url));
    const hostPreview={mcpServers:{'simcontext-godot':{command:process.execPath,args:[cli,'--guarded-godot-context',project,dest]}}};
    const outputs={'MCP-preview.json':hostPreview,'manifest.json':snapshot.manifest,'source-files.json':sourceFiles,'inventory.json':inventory,'preparation.json':report,...(comparison?{'comparison.json':comparison}:{}),
      ...(navigation?{'navigation-source-files.json':navigation.sourceFiles,'navigation-inventory.json':navigation.inventory,'navigation-index.json':navigation.index}:{})};
    mkdirSync(dest);
    for(const [name,value] of Object.entries(outputs))writeFileSync(join(dest,name),JSON.stringify(value,null,2)+'\n',{encoding:'utf8',flag:'wx'});
    return report;
  }finally{rmSync(temp,{recursive:true,force:true});}
}

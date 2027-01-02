import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {z} from 'zod';
import {ResourceId,ReviewedRelativePath} from '../../contracts/index.js';
import {parseManifest,readExplicitJson,MAX_MANIFEST_BYTES} from '../../project/manifest.js';
import {analyzeGraph} from '../../project/graph.js';
import {analyzeImpact} from '../../project/impact.js';
import {captureSourceInventory,inventoryForSnapshot,parseSourceInventoryJson} from '../../source/inventory.js';
import {checkGuardedManifest,createGuardedManifestContext} from '../guarded.js';
import {parseUnrealExport,parseUnrealReviewedMetadata,unrealPackageResourceId} from './reviewed-export.js';

const hash=(bytes:Uint8Array)=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
const bytes=(v:unknown)=>Buffer.from(JSON.stringify(v),'utf8');
const identity=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const Selection=z.strictObject({unrealPackageFilesVersion:z.literal(1),project:z.strictObject({id:ResourceId,example:z.boolean()}),
  packages:z.array(z.strictObject({packageName:z.string().min(4).max(150),
    primary:ReviewedRelativePath,companions:z.array(ReviewedRelativePath).max(3)})).min(1).max(32)});
const Revision=z.strictObject({unrealPreparedRevisionVersion:z.literal(1),metadataDigest:identity,selectionDigest:identity,
  snapshotId:identity,inventoryId:identity,revisionId:identity});
const companionSuffixes=['.uexp','.ubulk','.uptnl'] as const;
const inside=(root:string,path:string)=>{const r=relative(root,path);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep));};
const exists=(path:string)=>{try{lstatSync(path);return true;}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return false;throw error;}};
const canonicalDirectory=(path:string)=>realpathSync.native(path)===path&&lstatSync(path).isDirectory();

/** Bind owner-reviewed on-disk paths to reviewed /Game identities. No asset
 * file read follows directly from a registry name without an explicit path. */
function describe(metadataBytes:Uint8Array,selectionBytes:Uint8Array){
  if(!selectionBytes.length||selectionBytes.length>MAX_MANIFEST_BYTES)throw new Error('Reviewed package files selection exceeds the JSON bound.');
  const metadata=parseUnrealReviewedMetadata(metadataBytes),imported=parseUnrealExport(metadataBytes);
  const selection=Selection.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(selectionBytes)));
  if(selection.project.id!==metadata.project.id||selection.project.example!==metadata.project.example||
    selection.packages.length!==metadata.packages.length||new Set(selection.packages.map(p=>p.packageName.toLowerCase())).size!==selection.packages.length)
    throw new Error('Choose one explicit matching file selection for every reviewed Unreal package.');
  const snapshot=parseManifest(bytes(imported.manifest));
  if(!analyzeGraph(snapshot.manifest.resources).valid)throw new Error('Resolve reviewed hard dependency blockers before preparing a guarded Unreal kit.');
  const files:{id:string;resourceId:string;path:string}[]=[],absent:{resourceId:string;path:string}[]=[];
  for(const item of selection.packages){
    const declared=metadata.packages.find(p=>p.packageName.toLowerCase()===item.packageName.toLowerCase());
    if(!declared)throw new Error('Unknown reviewed Unreal package.');
    const resourceId=unrealPackageResourceId(declared.packageName),stem='Content/'+declared.packageName.slice(6);
    const extension=declared.type==='map'?'.umap':'.uasset';
    if(item.primary!==stem+extension)throw new Error('Explicit Unreal primary file must match its reviewed /Game identity under Content.');
    if(new Set(item.companions).size!==item.companions.length||item.companions.some(p=>!companionSuffixes.some(ext=>p===stem+ext)))
      throw new Error('Select only exact neighboring supported package companions.');
    files.push({id:resourceId,resourceId,path:item.primary});
    for(const suffix of companionSuffixes){
      const path=stem+suffix;
      if(item.companions.includes(path))files.push({id:'file-'+hash(Buffer.from(path)).slice(7,47),resourceId,path});
      else absent.push({resourceId,path});
    }
  }
  files.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  absent.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  const sourceSelection={sourceFilesVersion:1 as const,project:selection.project,snapshotId:snapshot.snapshotId,files};
  return {snapshot,evidence:imported.evidence,sourceSelection,absent};
}
type Description=ReturnType<typeof describe>;
const appeared=(project:string,selected:Description)=>selected.absent.filter(f=>exists(join(project,...f.path.split('/'))));
const revision=(metadata:Uint8Array,selection:Uint8Array,snapshotId:string,inventoryId:string)=>{
  const body={unrealPreparedRevisionVersion:1 as const,metadataDigest:hash(metadata),selectionDigest:hash(selection),snapshotId,inventoryId};
  return {...body,revisionId:hash(bytes(body))};
};

/** Hash only explicit selected small package files; no binary parsing, Editor
 * access, asset loading or project scans. Metadata and file evidence remain distinct. */
export async function prepareUnrealContext(root:string,metadataBytes:Uint8Array,selectionBytes:Uint8Array,outputDirectory:string){
  const project=resolve(root),out=resolve(outputDirectory),metadata=Buffer.from(metadataBytes),selection=Buffer.from(selectionBytes);
  const checkDestination=()=>{
    if(!canonicalDirectory(project)||inside(project,out)||!canonicalDirectory(dirname(out))||exists(out))
      throw new Error('Choose canonical Unreal project and a new output outside it.');
  };
  checkDestination();
  const selected=describe(metadata,selection);
  if(appeared(project,selected).length)throw new Error('An explicitly scoped neighboring package companion exists but was not selected.');
  const inventory=await captureSourceInventory(selected.snapshot,project,selected.sourceSelection);
  if(!inventory.complete||appeared(project,selected).length)throw new Error('Reviewed package files are missing or companion presence has changed.');
  await createGuardedManifestContext(project,selected.snapshot,inventory);
  if(appeared(project,selected).length)throw new Error('Package companion presence changed during preparation.');
  const pinned=revision(metadata,selection,selected.snapshot.snapshotId,inventory.inventoryId);
  const report={schema:'simcontext-unreal-prepared-context/v1' as const,evidence:'reviewed-package-metadata-and-selected-file-fingerprints' as const,
    verifiedEditor:false as const,verifiedLive:false as const,completeEngineGraph:false as const,verifiedPackageFormat:false as const,
    declaredEngineVersion:selected.evidence.declaredEngineVersion,snapshotId:selected.snapshot.snapshotId,revisionId:pinned.revisionId,
    inventoryId:inventory.inventoryId,selectedPackages:selected.evidence.selectedPackages,selectedFiles:inventory.files.length,
    expectedAbsentCompanions:selected.absent.length,hostConfigured:false as const};
  checkDestination();mkdirSync(out);
  const write=(name:string,v:Uint8Array)=>writeFileSync(join(out,name),v,{flag:'wx'});
  const save=(name:string,v:unknown)=>write(name,Buffer.from(JSON.stringify(v,null,2)+'\n'));
  write('reviewed-export.json',metadata);write('reviewed-files.json',selection);
  save('manifest.json',selected.snapshot.manifest);save('source-files.json',selected.sourceSelection);
  save('inventory.json',inventory);save('revision.json',pinned);save('package-evidence.json',selected.evidence);save('preparation.json',report);
  const cli=fileURLToPath(new URL('../../cli/index.js',import.meta.url));
  save('MCP-preview.json',{mcpServers:{'simcontext-unreal':{command:process.execPath,args:[cli,'--guarded-unreal-context',project,out]}}});
  return report;
}
async function loadKit(root:string,directory:string){
  const project=resolve(root),kit=resolve(directory);
  if(!canonicalDirectory(project)||!canonicalDirectory(kit)||inside(project,kit)||inside(kit,project))
    throw new Error('Choose separate canonical Unreal project and context kit directories.');
  const metadata=await readExplicitJson(join(kit,'reviewed-export.json')),selection=await readExplicitJson(join(kit,'reviewed-files.json'));
  const selected=describe(metadata,selection),snapshot=parseManifest(await readExplicitJson(join(kit,'manifest.json')));
  const inventory=inventoryForSnapshot(snapshot,parseSourceInventoryJson(await readExplicitJson(join(kit,'inventory.json'))));
  const expected=selected.sourceSelection.files,actual=inventory.files.map(({id,resourceId,path})=>({id,resourceId,path})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  if(snapshot.snapshotId!==selected.snapshot.snapshotId||JSON.stringify(actual)!==JSON.stringify(expected))throw new Error('Prepared Unreal manifest and selected file mapping disagree.');
  const pinned=Revision.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readExplicitJson(join(kit,'revision.json')))));
  if(JSON.stringify(pinned)!==JSON.stringify(revision(metadata,selection,snapshot.snapshotId,inventory.inventoryId)))
    throw new Error('Prepared Unreal revision identity does not match the exact reviewed artifacts.');
  return {project,selected,inventory,pinned};
}
export async function checkGuardedUnrealContext(root:string,directory:string){
  const kit=await loadKit(root,directory),before=appeared(kit.project,kit.selected);
  const base=await checkGuardedManifest(kit.project,kit.selected.snapshot,kit.inventory);
  const added=[...new Map([...before,...appeared(kit.project,kit.selected)].map(f=>[f.path,f])).values()];
  const review=[...new Set([...(base.reviewResourceIds??[]),...added.flatMap(row=>
    [row.resourceId,...analyzeImpact(kit.selected.snapshot.manifest.resources,row.resourceId).allAffected])])].sort();
  return {schema:'simcontext-guarded-unreal-check/v1' as const,evidence:'reviewed-package-metadata-and-selected-file-fingerprints' as const,
    verifiedEditor:false as const,verifiedLive:false as const,verifiedPackageFormat:false as const,
    revisionId:kit.pinned.revisionId,ready:base.ready&&added.length===0,
    blockers:[...base.blockers,...(added.length?['package-companion-appeared']:[])],changedFiles:base.changedFiles,
    appearedCompanions:added,reviewResourceIds:review};
}
export async function createGuardedUnrealContext(root:string,directory:string,options:{handoff?:{artifact:unknown;sourceRevision?:string}}={}){
  const handoff=options.handoff?structuredClone(options.handoff):undefined;
  const kit=await loadKit(root,directory);
  if(appeared(kit.project,kit.selected).length)throw new Error('A reviewed package companion appeared; prepare a new kit.');
  const guarded=await createGuardedManifestContext(kit.project,kit.selected.snapshot,kit.inventory,handoff?{handoff}:{});
  if(appeared(kit.project,kit.selected).length)throw new Error('A reviewed package companion appeared during startup.');
  return {adapter:guarded.adapter,report:{...guarded.report,schema:'simcontext-unreal-startup-guard/v1' as const,
    verifiedEditor:false as const,verifiedPackageFormat:false as const,revisionId:kit.pinned.revisionId}};
}

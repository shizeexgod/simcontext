import {createHash} from 'node:crypto';
import {z} from 'zod';
import {ReviewedRelativePath} from '../../contracts/index.js';
import {MAX_WORKSPACE_BUNDLE_BYTES,parseManifest} from '../../project/manifest.js';
import {compareSnapshots} from '../../project/diff.js';
import {analyzeImpact} from '../../project/impact.js';
import {inventoryForSnapshot,captureInspectedReviewedInventory,type SourceInventory} from '../../source/inventory.js';
import {parseReviewedUnityMetadata,parseUnityExport} from './reviewed-export.js';
import {loadUnityYamlParser,parseUnityMetaGuid} from './text-capture.js';

const Pin=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const Revision=z.strictObject({unityAssetRevisionVersion:z.literal(1),reviewedExport:z.unknown(),inventory:z.unknown(),revisionId:Pin});
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v),'utf8');
const hash=(v:unknown)=>'sha256:'+createHash('sha256').update(encode(v)).digest('hex');
const byId=<T extends {id:string}>(a:T,b:T)=>a.id<b.id?-1:a.id>b.id?1:0;
const resource=(guid:string)=>'unity-'+guid;
const sorted=(v:Iterable<string>)=>[...new Set(v)].sort();
function selectedAssets(bytes:Uint8Array){
  const metadata=parseReviewedUnityMetadata(bytes);
  // The same reviewed GUID can move; file IDs are derived from it rather than from its name.
  const reviewedExport={...metadata,assets:metadata.assets.map(a=>({...a,directDependencies:[...a.directDependencies].sort()}))
    .sort((a,b)=>a.guid<b.guid?-1:a.guid>b.guid?1:0),
    documentation:[...metadata.documentation].sort((a,b)=>(a.assetGuid+':'+a.language)<(b.assetGuid+':'+b.language)?-1:(a.assetGuid+':'+a.language)>(b.assetGuid+':'+b.language)?1:0)};
  if(reviewedExport.assets.some(a=>!a.path.startsWith('Assets/')||a.path.toLowerCase().endsWith('.meta')||
    !ReviewedRelativePath.safeParse(a.path).success||!ReviewedRelativePath.safeParse(a.path+'.meta').success))
    throw new Error('Byte revision requires explicit portable local Assets/ files, not Packages/ or meta selections.');
  const snapshot=parseManifest(encode(parseUnityExport(encode(reviewedExport))));
  const files=reviewedExport.assets.flatMap(a=>{
    const id=resource(a.guid);
    return [{id:id+'-body',resourceId:id,path:a.path},{id:id+'-meta',resourceId:id,path:a.path+'.meta'}];
  }).sort(byId);
  return {reviewedExport,snapshot,selection:{sourceFilesVersion:1 as const,project:{id:snapshot.manifest.project.id,example:snapshot.manifest.project.example},snapshotId:snapshot.snapshotId,files}};
}
type Selection=ReturnType<typeof selectedAssets>;
type MetaResult={state:'match'|'guid-mismatch'|'invalid-meta'|'missing';observedGuid:string|null};
function body(selection:Selection,inventory:SourceInventory){
  return {unityAssetRevisionVersion:1 as const,reviewedExport:selection.reviewedExport,
    inventory:{...inventory,files:[...inventory.files].sort(byId)}};
}
export function validateUnityAssetRevision(raw:unknown){
  const artifact=Revision.parse(raw),selected=selectedAssets(encode(artifact.reviewedExport));
  const inventory=inventoryForSnapshot(selected.snapshot,artifact.inventory);
  const files=inventory.files.map(({id,resourceId,path})=>({id,resourceId,path})).sort(byId);
  if(JSON.stringify(files)!==JSON.stringify(selected.selection.files)||hash(body(selected,inventory))!==artifact.revisionId)
    throw new Error('Baseline Unity revision does not match the exact reviewed asset selection.');
  return {selected,inventory,revisionId:artifact.revisionId};
}
async function observe(root:string,selected:Selection){
  const parser=await loadUnityYamlParser();
  const expected=new Map(selected.reviewedExport.assets.map(a=>[resource(a.guid),a.guid]));
  const metas=new Map<string,MetaResult>();
  const inventory=await captureInspectedReviewedInventory(selected.snapshot,root,selected.selection,c=>c.id.endsWith('-meta'),(choice,content)=>{
    try{
      const observedGuid=parseUnityMetaGuid(parser,content);
      metas.set(choice.resourceId,{state:observedGuid===expected.get(choice.resourceId)?'match':'guid-mismatch',observedGuid});
    }catch{metas.set(choice.resourceId,{state:'invalid-meta',observedGuid:null});}
  });
  const metaRows=selected.reviewedExport.assets.map(a=>{
    const id=resource(a.guid);
    return {resourceId:id,...(metas.get(id)??{state:'missing' as const,observedGuid:null})};
  });
  return {inventory,metaRows,complete:inventory.complete&&metaRows.every(m=>m.state==='match')};
}
/** Capture only the exact selected asset bytes and adjacent .meta GUIDs. No game/Editor calls. */
export async function captureUnityAssetRevision(root:string,reviewedBytes:Uint8Array){
  const selected=selectedAssets(reviewedBytes),observed=await observe(root,selected);
  if(!observed.complete)throw new Error('Cannot capture complete Unity asset revision: selected file missing or meta GUID invalid/mismatched.');
  const revision=body(selected,observed.inventory);
  return {...revision,revisionId:hash(revision)};
}
export function parseUnityAssetRevisionJson(bytes:Uint8Array):unknown{
  if(!bytes.length||bytes.length>MAX_WORKSPACE_BUNDLE_BYTES)throw new Error('Unity asset revision JSON exceeds limit.');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
/** Check current explicitly reviewed assets against a complete baseline, without
 * enumerating any new path, or emitting source/asset/metadata bodies. */
export async function checkUnityAssetRevision(root:string,reviewedBytes:Uint8Array,rawBaseline:unknown){
  const old=validateUnityAssetRevision(rawBaseline),selected=selectedAssets(reviewedBytes);
  const diff=compareSnapshots(old.selected.snapshot,selected.snapshot);
  const observed=await observe(root,selected);
  const before=new Map(old.selected.reviewedExport.assets.map(a=>[resource(a.guid),a]));
  const after=new Map(selected.reviewedExport.assets.map(a=>[resource(a.guid),a]));
  const originalFiles=new Map(old.inventory.files.map(f=>[f.id,f]));
  const currentFiles=new Map(observed.inventory.files.map(f=>[f.id,f]));
  const currentMetas=new Map(observed.metaRows.map(m=>[m.resourceId,m]));
  const rows=sorted([...before.keys(),...after.keys()]).map(resourceId=>{
    const a=before.get(resourceId),b=after.get(resourceId);
    const bodyBefore=originalFiles.get(resourceId+'-body'),bodyAfter=currentFiles.get(resourceId+'-body');
    const metaBefore=originalFiles.get(resourceId+'-meta'),metaAfter=currentFiles.get(resourceId+'-meta');
    const meta=currentMetas.get(resourceId)??null;
    const fields:string[]=[];
    if(a&&b){
      if(a.path!==b.path)fields.push('path');
      if(a.type!==b.type)fields.push('type');
      if(bodyAfter?.state==='present'&&bodyBefore?.digest!==bodyAfter.digest)fields.push('asset-bytes');
      if(metaAfter?.state==='present'&&metaBefore?.digest!==metaAfter.digest)fields.push('meta-bytes');
      if(JSON.stringify(a.directDependencies)!==JSON.stringify(b.directDependencies))fields.push('direct-dependencies');
    }
    const status=!b?'removed-from-selection':bodyAfter?.state!=='present'||metaAfter?.state!=='present'?'missing-file':
      meta?.state!=='match'?'meta-identity-invalid':!a?'added-to-selection':
      fields.includes('path')?(fields.length===1?'moved':'moved-and-changed'):fields.length?'changed':'unchanged';
    return {resourceId,status,changedFields:fields,beforePath:a?.path??null,afterPath:b?.path??null,
      currentAssetState:bodyAfter?.state??null,currentMetaState:metaAfter?.state??null,metaGuid:meta};
  });
  const roots=sorted([...rows.filter(r=>r.status!=='unchanged').map(r=>r.resourceId),...diff.impact.roots]);
  const impact=roots.map(id=>({resourceId:id,before:analyzeImpact(old.selected.snapshot.manifest.resources,id).allAffected,
    after:analyzeImpact(selected.snapshot.manifest.resources,id).allAffected}));
  const rootSet=new Set(roots);
  return {schema:'simcontext-unity-asset-revision-check/v1' as const,evidence:'selected-local-asset-and-meta-byte-fingerprints' as const,
    verifiedEditor:false as const,verifiedLive:false as const,baselineRevisionId:old.revisionId,
    baselineSnapshotId:old.selected.snapshot.snapshotId,currentSnapshotId:selected.snapshot.snapshotId,
    currentInventoryId:observed.inventory.inventoryId,metadataSnapshotChanged:diff.snapshotChanged,
    currentComplete:observed.complete,allFresh:observed.complete&&!diff.snapshotChanged&&rows.every(r=>r.status==='unchanged'),
    graph:{beforeValid:diff.graph.before.valid,afterValid:diff.graph.after.valid,missingBefore:diff.graph.before.missing,missingAfter:diff.graph.after.missing},
    impact:{scope:'reviewed-declared-asset-graph-only' as const,graphComplete:diff.graph.before.valid&&diff.graph.after.valid,
      roots,affected:sorted(impact.flatMap(i=>[...i.before,...i.after])).filter(id=>!rootSet.has(id)),byResource:impact},rows};
}

import {SnapshotAdapter} from './snapshot.js';
import {analyzeGraph} from '../project/graph.js';
import {analyzeImpact} from '../project/impact.js';
import type {Snapshot} from '../project/manifest.js';
import {inventoryForSnapshot,checkSourceInventory} from '../source/inventory.js';

export class ManifestGuardError extends Error {
  constructor(message:string){super(message);this.name='ManifestGuardError';}
}
/** Inspect exactly the reviewed selection. The graph is the prior reviewed
 * metadata, not a live engine graph; it must be valid to interpret impact. */
function describeBaseline(snapshot:Snapshot,baselineInput:unknown){
  const baseline=inventoryForSnapshot(snapshot,baselineInput);
  const graph=analyzeGraph(snapshot.manifest.resources);
  const covered=new Set(baseline.files.map(f=>f.resourceId));
  const unmapped=snapshot.manifest.resources.map(r=>r.id).filter(id=>!covered.has(id)).sort();
  const files=baseline.files.map(({id,resourceId,path})=>({id,resourceId,path}));
  return {baseline,graph,covered,unmapped,files};
}
async function compareSelectedBytes(root:string,snapshot:Snapshot,description:ReturnType<typeof describeBaseline>){
  const {baseline,files}=description;
  return checkSourceInventory(snapshot,root,{sourceFilesVersion:1,project:baseline.project,snapshotId:snapshot.snapshotId,files},baseline);
}
/** Local preflight suitable for CI or Studio. Does not launch MCP or an engine,
 * modify files, or treat the old dependency graph as a fresh one. Optional
 * declaration navigation is intentionally not part of this check. */
export async function checkGuardedManifest(root:string,snapshot:Snapshot,baselineInput:unknown,
  options:{allowPartialCoverage?:boolean}={}){
  const description=describeBaseline(snapshot,baselineInput);
  const {baseline,graph,covered,unmapped,files}=description;
  const allowPartialCoverage=options.allowPartialCoverage===true;
  const current=await compareSelectedBytes(root,snapshot,description);
  const changedFiles=current.files.filter(f=>f.status!=='unchanged').map(f=>({
    id:f.id,resourceId:f.before!.resourceId,path:f.before!.path,status:f.status
  }));
  const changedResourceIds=current.affectedResourceIds;
  const impact=graph.valid?changedResourceIds.map(id=>analyzeImpact(snapshot.manifest.resources,id)):null;
  const reviewResourceIds=impact?Array.from(new Set([...changedResourceIds,...impact.flatMap(row=>row.allAffected)])).sort():null;
  const blockers:string[]=[];
  if(!graph.valid)blockers.push('invalid-reviewed-graph');
  if(unmapped.length&&!allowPartialCoverage)blockers.push('partial-coverage-not-allowed');
  if(!current.allUnchanged||current.metadataSnapshotChanged)blockers.push('reviewed-files-changed');
  return {
    schema:'simcontext-guarded-manifest-check/v1' as const,
    evidence:'reviewed-selected-file-byte-check' as const,
    snapshotId:snapshot.snapshotId,inventoryId:baseline.inventoryId,currentInventoryId:current.currentInventoryId,
    verifiedLive:false as const,verifiedEngine:false as const,
    ready:blockers.length===0,blockers,graph,
    coverage:{checkedFiles:files.length,coveredResources:covered.size,totalResources:snapshot.manifest.resources.length,
      unmappedResourceIds:unmapped,partialCoverageAllowed:allowPartialCoverage},
    changedFiles,changedResourceIds,impact,reviewResourceIds,
    impactBasis:'prior-reviewed-graph-and-declared-file-bindings' as const,
    navigationChecked:false as const
  };
}
export type GuardedManifestCheck=Awaited<ReturnType<typeof checkGuardedManifest>>;

/** Explicit local file byte check at startup for any reviewed manifest.
 * The returned adapter contains the immutable metadata/index only; no watcher or file tool. */
export async function createGuardedManifestContext(root:string,snapshot:Snapshot,baselineInput:unknown,
  options:{allowPartialCoverage?:boolean;sourceNavigation?:{inventory:unknown;index:unknown};handoff?:{artifact:unknown;sourceRevision?:string}}={}){
  const handoff=options.handoff?structuredClone(options.handoff):undefined;
  // Preserve early metadata/coverage refusal before any local file inspection.
  const description=describeBaseline(snapshot,baselineInput);
  const {baseline,graph,covered,unmapped}=description;
  if(!graph.valid)throw new ManifestGuardError('Reviewed manifest dependency graph is invalid. Resolve it before guarded startup.');
  if(unmapped.length&&!options.allowPartialCoverage)
    throw new ManifestGuardError('Some reviewed resources have no file fingerprint. Review and explicitly allow partial coverage or capture all selected resources.');
  const current=await compareSelectedBytes(root,snapshot,description);
  if(!current.allUnchanged||current.metadataSnapshotChanged)
    throw new ManifestGuardError('Reviewed file bytes changed or disappeared. Check the source inventory and recapture reviewed metadata before restarting.');
  let navigation:typeof options.sourceNavigation;
  if(options.sourceNavigation){
    const inventory=inventoryForSnapshot(snapshot,options.sourceNavigation.inventory);
    const byPath=new Map(baseline.files.map(f=>[f.path,f]));
    for(const file of inventory.files){
      const reviewed=byPath.get(file.path);
      if(!reviewed||reviewed.resourceId!==file.resourceId||reviewed.bytes!==file.bytes||reviewed.digest!==file.digest)
        throw new ManifestGuardError('Static declaration inventory differs from the guarded file revision. Refresh its reviewed index.');
    }
    navigation={inventory,index:options.sourceNavigation.index};
  }
  const adapter=new SnapshotAdapter(snapshot,'local-manifest',navigation||handoff?{...(navigation?{sourceNavigation:navigation}:{}),
    ...(handoff?{handoff:handoff.artifact,sourceInventory:baseline,...(handoff.sourceRevision?{sourceRevision:handoff.sourceRevision}:{}),
      completeHandoffSourceScope:true}:{})}:undefined);
  return {adapter,report:{schema:'simcontext-manifest-startup-guard/v1' as const,evidence:'startup-selected-local-byte-check' as const,
    verifiedLive:false as const,verifiedEngine:false as const,snapshotId:snapshot.snapshotId,inventoryId:baseline.inventoryId,
    checkedFiles:baseline.files.length,coveredResources:covered.size,totalResources:snapshot.manifest.resources.length,
    unmappedResourceIds:unmapped,partialCoverageAllowed:options.allowPartialCoverage===true,
    sourceNavigation:!!navigation,...(handoff?{sourceBoundHandoff:true}:{}),capabilities:adapter.capabilities}};
}

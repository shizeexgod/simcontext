import {SnapshotAdapter} from './snapshot.js';
import {analyzeGraph} from '../project/graph.js';
import type {Snapshot} from '../project/manifest.js';
import {inventoryForSnapshot,checkSourceInventory} from '../source/inventory.js';

export class ManifestGuardError extends Error {
  constructor(message:string){super(message);this.name='ManifestGuardError';}
}
/** Explicit local file byte check at startup for any reviewed manifest.
 * The returned adapter contains the immutable metadata/index only; no watcher or file tool. */
export async function createGuardedManifestContext(root:string,snapshot:Snapshot,baselineInput:unknown,
  options:{allowPartialCoverage?:boolean;sourceNavigation?:{inventory:unknown;index:unknown}}={}){
  const baseline=inventoryForSnapshot(snapshot,baselineInput);
  const graph=analyzeGraph(snapshot.manifest.resources);
  if(!graph.valid)throw new ManifestGuardError('Reviewed manifest dependency graph is invalid. Resolve it before guarded startup.');
  const covered=new Set(baseline.files.map(f=>f.resourceId));
  const unmapped=snapshot.manifest.resources.map(r=>r.id).filter(id=>!covered.has(id)).sort();
  if(unmapped.length&&!options.allowPartialCoverage)
    throw new ManifestGuardError('Some reviewed resources have no file fingerprint. Review and explicitly allow partial coverage or capture all selected resources.');
  const files=baseline.files.map(({id,resourceId,path})=>({id,resourceId,path}));
  const current=await checkSourceInventory(snapshot,root,{sourceFilesVersion:1,project:baseline.project,snapshotId:snapshot.snapshotId,files},baseline);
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
  const adapter=new SnapshotAdapter(snapshot,'local-manifest',navigation?{sourceNavigation:navigation}:undefined);
  return {adapter,report:{schema:'simcontext-manifest-startup-guard/v1' as const,evidence:'startup-selected-local-byte-check' as const,
    verifiedLive:false as const,verifiedEngine:false as const,snapshotId:snapshot.snapshotId,inventoryId:baseline.inventoryId,
    checkedFiles:baseline.files.length,coveredResources:covered.size,totalResources:snapshot.manifest.resources.length,
    unmappedResourceIds:unmapped,partialCoverageAllowed:options.allowPartialCoverage===true,
    sourceNavigation:!!navigation,capabilities:adapter.capabilities}};
}

import {SnapshotAdapter} from '../snapshot.js';
import {analyzeGraph} from '../../project/graph.js';
import {inventoryForSnapshot} from '../../source/inventory.js';
import {checkUnityAssetRevision,validateUnityAssetRevision} from './asset-revision.js';
import {createUnitySourceSelection} from './prepare-context.js';

export class UnityGuardError extends Error {
  constructor(message:string){super(message);this.name='UnityGuardError';}
}
/** The startup caller explicitly chooses every file and the canonical project root.
 * Compare selected bytes once, validate exact static navigation bindings,
 * then construct an ordinary in-memory read-only snapshot adapter. */
export async function createGuardedUnityContext(root:string,reviewedBytes:Uint8Array,baselineInput:unknown,
  options:{allowPartial?:boolean;sourceNavigation?:{inventory:unknown;index:unknown}}={}){
  const baseline=validateUnityAssetRevision(baselineInput);
  const report=await checkUnityAssetRevision(root,reviewedBytes,baselineInput);
  if(!report.allFresh)throw new UnityGuardError('Reviewed Unity assets or metadata changed. Run --check-unity-asset-revision, review changes, and refresh the baseline before starting.');
  const snapshot=baseline.selected.snapshot;
  const graph=analyzeGraph(snapshot.manifest.resources);
  if(!graph.valid&&(!options.allowPartial||graph.cycles.length||graph.duplicates.length))
    throw new UnityGuardError('Reviewed Unity graph is incomplete or cyclic. Resolve missing references or explicitly use --allow-partial for missing references only.');
  let navigation:typeof options.sourceNavigation;
  if(options.sourceNavigation){
    const expected=createUnitySourceSelection(reviewedBytes);
    const inventory=inventoryForSnapshot(snapshot,options.sourceNavigation.inventory);
    if(expected.snapshot.snapshotId!==snapshot.snapshotId||inventory.files.length!==expected.sourceFiles.files.length)
      throw new UnityGuardError('Static C# inventory must cover exactly the reviewed script assets.');
    for(const file of inventory.files){
      const choice=expected.sourceFiles.files.find(f=>f.id===file.id);
      const asset=baseline.inventory.files.find(f=>f.id===file.resourceId+'-body');
      if(!choice||choice.path!==file.path||choice.resourceId!==file.resourceId||!asset||
        asset.resourceId!==file.resourceId||asset.path!==file.path||file.digest!==asset.digest||file.bytes!==asset.bytes)
        throw new UnityGuardError('Static C# inventory does not match the reviewed asset revision. Refresh declaration navigation.');
    }
    navigation={inventory,index:options.sourceNavigation.index};
  }
  // No project root or filesystem callback is stored in the adapter.
  // The regular constructor also validates index identity and inventory binding.
  const adapter=new SnapshotAdapter(snapshot,'local-manifest',navigation?{sourceNavigation:navigation}:undefined);
  return {adapter,report:{schema:'simcontext-unity-startup-guard/v1' as const,
    evidence:'startup-selected-local-byte-check' as const,verifiedLive:false as const,verifiedEditor:false as const,
    revisionId:baseline.revisionId,snapshotId:snapshot.snapshotId,graphValid:graph.valid,
    partialAllowed:options.allowPartial===true,missingReferences:graph.missing.length,
    sourceNavigation:!!navigation,capabilities:adapter.capabilities}};
}

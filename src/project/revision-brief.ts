import {compareWorkspaceBundles,type WorkspaceBundleDiff,type WorkspaceRevisionInventories} from './workspace-diff.js';
import {projectRows} from './workspace.js';
import {WORKSPACE_CONTRACT_VERSION,WorkspaceInputs,WorkspaceOutputs,type WorkspaceOutput} from '../contracts/workspace.js';

type Brief=WorkspaceOutput<'get_workspace_revision_brief'>;
type Row=Brief['rows'][number];
type Category=Brief['category'];
type Impact=WorkspaceBundleDiff['impact']['before'];
const impactCounts=(side:Impact):Brief['beforeImpact']=>side?{presentRoots:side.presentRoots,directCount:side.direct.count,
  transitiveOnlyCount:side.transitiveOnly.count,totalAffected:side.totalAffected}:null;
function impactRows(side:'before'|'after',value:Impact):Row[]{
  if(!value)return [];
  return [
    ...value.direct.rows.map(qualifiedId=>({kind:'impact' as const,side,relation:'direct-dependent' as const,qualifiedId})),
    ...value.transitiveOnly.rows.map(qualifiedId=>({kind:'impact' as const,side,relation:'transitive-dependent' as const,qualifiedId})),
  ];
}
/** Compare once at startup and project only already-bounded safe report rows.
 * The matched count always reflects the complete comparison, not its sample. */
export function createWorkspaceRevisionBrief(before:Uint8Array,after:Uint8Array,inventories?:WorkspaceRevisionInventories){
  const report=compareWorkspaceBundles(before,after,inventories);
  const selectionChanged=new Set(report.inventoryEvidence?.selectionReviewRoots.rows??[]);
  const roots:Row[]=report.impact.roots.rows.map(qualifiedId=>({kind:'root',qualifiedId,
    ...(selectionChanged.has(qualifiedId)?{selectionChanged:true as const}:{})}));
  const beforeRows=impactRows('before',report.impact.before),afterRows=impactRows('after',report.impact.after);
  const sourceRows:Row[]=report.source.groups.flatMap(g=>g.rows.map(({id,status,...counts})=>({kind:'source-evidence' as const,qualifiedId:id,status,...counts})));
  const selections:Record<Category,{count:number;rows:Row[]}>={
    roots:{count:report.impact.roots.count,rows:roots},
    'before-impact':{count:report.impact.before?.totalAffected??0,rows:beforeRows},
    'after-impact':{count:report.impact.after?.totalAffected??0,rows:afterRows},
    source:{count:report.source.commonResources,rows:sourceRows},
    all:{count:report.impact.roots.count+(report.impact.before?.totalAffected??0)+(report.impact.after?.totalAffected??0)+report.source.commonResources,
      // Prioritize changed roots, then current/previous affected dependents, then source status evidence.
      rows:[...roots,...afterRows,...beforeRows,...sourceRows]},
  };
  const sourceCoverage={scope:report.source.scope,commonResources:report.source.commonResources,knownChangedResources:report.source.knownChangedResources,
    contentChangedFiles:report.source.contentChangedFiles,locationChangedFiles:report.source.locationChangedFiles,
    groups:report.source.groups.map(({status,count})=>({status,count}))};
  const metadata={
    source:'reviewed-workspace' as const,contractVersion:WORKSPACE_CONTRACT_VERSION,evidence:'reviewed-workspace-bundle-comparison' as const,verifiedLive:false as const,
    workspace:report.workspace,beforeBundleId:report.beforeBundleId,afterBundleId:report.afterBundleId,beforePlanId:report.beforePlanId,afterPlanId:report.afterPlanId,
    graph:report.graph,resources:{before:report.resources.before,after:report.resources.after,added:report.resources.added.count,
      removed:report.resources.removed.count,modified:report.resources.modified.count},rootCount:report.impact.roots.count,
    beforeImpact:impactCounts(report.impact.before),afterImpact:impactCounts(report.impact.after),sourceCoverage,
    ...(report.inventoryEvidence?{inventoryEvidence:{scope:report.inventoryEvidence.scope,before:report.inventoryEvidence.before,
      after:report.inventoryEvidence.after,selectionReviewRootCount:report.inventoryEvidence.selectionReviewRoots.count,
      selectionChangesAreNotSourceEdits:true as const,verifiedLive:false as const}}:{}),comparisonSampleLimit:24 as const,
  };
  return (input:unknown={}):Brief=>{
    const options=WorkspaceInputs.get_workspace_revision_brief.parse(input);
    const selected=selections[options.category],projection=projectRows(selected.rows,options);
    return WorkspaceOutputs.get_workspace_revision_brief.parse({...metadata,category:options.category,...projection,
      matchedRows:selected.count,availableSampleRows:selected.rows.length,comparisonTruncated:selected.rows.length<selected.count,
      budgetTruncated:projection.returnedRows<selected.rows.length,truncated:projection.returnedRows<selected.count});
  };
}

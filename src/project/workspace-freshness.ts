import {checkGuardedManifest} from '../adapters/guarded.js';
import {inventoryForSnapshot} from '../source/inventory.js';
import {parseWorkspaceBundle} from './workspace-bundle.js';
import {createWorkspaceInspectorModel} from './workspace.js';
import {analyzeImpact} from './impact.js';
import type {ProjectResource} from '../contracts/index.js';

export interface WorkspaceFreshnessSelection {
  moduleId:string;
  root:string;
  inventory:unknown;
}
const sorted=(ids:Iterable<string>)=>[...new Set(ids)].sort();
const MAX_FRESHNESS_REPORT_BYTES=512*1024;

/** Explicit local preflight over each reviewed module. Never discovers files,
 * reads sources through an MCP session, or asserts a live/atomic workspace
 * snapshot. Impact derives solely from the prior reviewed qualified graph. */
async function inspectWorkspaceFreshness(bundle:ReturnType<typeof parseWorkspaceBundle>,selections:readonly WorkspaceFreshnessSelection[],
  options:{allowPartialCoverage?:boolean}){
  const workspace=createWorkspaceInspectorModel(bundle.plan,bundle.selections);
  if(selections.length!==bundle.selections.length||new Set(selections.map(s=>s.moduleId)).size!==selections.length)
    throw new Error('Select one local root and complete inventory for each reviewed module.');
  const selected=new Map(selections.map(s=>[s.moduleId,s]));
  const allowPartialCoverage=options.allowPartialCoverage===true;
  // Resolve and validate every artifact binding before local file inspection.
  const modules=[...bundle.selections].sort((a,b)=>a.moduleId<b.moduleId?-1:a.moduleId>b.moduleId?1:0).map(({moduleId,snapshot})=>{
    const selection=selected.get(moduleId);
    if(!selection||typeof selection.root!=='string'||!selection.root.trim())
      throw new Error('Missing reviewed local module selection.');
    const inventory=inventoryForSnapshot(snapshot,selection.inventory);
    const navigation=bundle.navigation.find(n=>n.moduleId===moduleId);
    let navigationMatches:true|false|null=null;
    if(navigation){
      const nav=inventoryForSnapshot(snapshot,navigation.inventory);
      const byPath=new Map(inventory.files.map(f=>[f.path,f]));
      navigationMatches=nav.files.every(f=>{
        const old=byPath.get(f.path);
        return !!old&&old.resourceId===f.resourceId&&old.bytes===f.bytes&&old.digest===f.digest;
      });
    }
    return {moduleId,snapshot,root:selection.root,inventory,navigationMatches};
  });
  const rows=[];
  for(const module of modules){
    const result=await checkGuardedManifest(module.root,module.snapshot,module.inventory,{allowPartialCoverage});
    const blockers=[...result.blockers];
    if(module.navigationMatches===false)blockers.push('navigation-inventory-mismatch');
    rows.push({
      moduleId:module.moduleId,snapshotId:result.snapshotId,inventoryId:result.inventoryId,
      currentInventoryId:result.currentInventoryId,coverage:result.coverage,blockers,
      navigationMatchesReviewedInventory:module.navigationMatches,
      changedFiles:result.changedFiles.map(file=>({...file,qualifiedId:module.moduleId+'/'+file.resourceId})),
      changedResourceIds:result.changedResourceIds.map(id=>module.moduleId+'/'+id)
    });
  }
  const roots=sorted(rows.flatMap(m=>m.changedResourceIds));
  const graphValid=workspace.report.valid;
  const nodes:ProjectResource[]=workspace.nodes.map(n=>({id:n.id,kind:n.kind,description:'',version:'',dependencies:n.dependencies}));
  const rootSet=new Set(roots),direct=new Set<string>(),transitive=new Set<string>();
  if(graphValid)for(const id of roots){
    const row=analyzeImpact(nodes,id);
    for(const affected of row.directlyAffected)if(!rootSet.has(affected))direct.add(affected);
    for(const affected of row.transitivelyAffected)if(!rootSet.has(affected))transitive.add(affected);
  }
  const transitiveOnly=sorted([...transitive].filter(id=>!direct.has(id)));
  const impact=graphValid?{directlyAffected:sorted(direct),transitivelyAffected:transitiveOnly,
    allAffected:sorted([...direct,...transitiveOnly]),reviewResourceIds:sorted([...roots,...direct,...transitiveOnly])}:null;
  const report={
    schema:'simcontext-workspace-freshness/v1' as const,
    evidence:'explicit-reviewed-module-byte-checks' as const,
    bundleId:bundle.bundleId,workspacePlanId:workspace.report.workspacePlanId,
    verifiedLive:false as const,verifiedEngine:false as const,atomicWorkspaceCheck:false as const,
    ready:graphValid&&rows.every(row=>row.blockers.length===0),
    graphValid,graph:workspace.report.graph,modules:rows,
    coverage:{checkedFiles:rows.reduce((n,r)=>n+r.coverage.checkedFiles,0),
      coveredResources:rows.reduce((n,r)=>n+r.coverage.coveredResources,0),
      totalResources:workspace.report.totalResources,
      partialCoverageAllowed:allowPartialCoverage,
      unmappedQualifiedIds:sorted(rows.flatMap(r=>r.coverage.unmappedResourceIds.map(id=>r.moduleId+'/'+id)))},
    changedResourceIds:roots,impact,
    impactBasis:'prior-reviewed-workspace-graph-and-declared-file-bindings' as const
  };
  if(Buffer.byteLength(JSON.stringify(report,null,2),'utf8')>MAX_FRESHNESS_REPORT_BYTES)
    throw new Error('Reviewed workspace freshness report exceeds its bounded output limit.');
  return report;
}
export async function checkWorkspaceFreshness(bundleBytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[],
  options:{allowPartialCoverage?:boolean}={}){
  return inspectWorkspaceFreshness(parseWorkspaceBundle(bundleBytes),selections,options);
}
export type WorkspaceFreshnessReport=Awaited<ReturnType<typeof checkWorkspaceFreshness>>;

export class WorkspaceFreshnessError extends Error {
  constructor(public readonly report:WorkspaceFreshnessReport){
    super('Reviewed workspace freshness gate failed. Run --check-workspace-freshness for scoped diagnostics.');
    this.name='WorkspaceFreshnessError';
  }
}
/** Parse the bundle exactly once into an owned static view, validate each
 * declared local byte scope and refuse startup on a reported blocker.
 * No source roots or file capabilities are retained by the MCP view. */
export async function createGuardedWorkspaceContext(bundleBytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[],
  options:{allowPartialCoverage?:boolean}={}){
  const bundle=parseWorkspaceBundle(bundleBytes);
  const report=await inspectWorkspaceFreshness(bundle,selections,options);
  if(!report.ready)throw new WorkspaceFreshnessError(report);
  return {bundle,report};
}

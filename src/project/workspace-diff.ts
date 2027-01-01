import {parseWorkspaceBundle} from './workspace-bundle.js';
import {createWorkspaceInspectorModel} from './workspace.js';
import {compareSnapshots} from './diff.js';
import {inventoryForSnapshot,type SourceInventory} from '../source/inventory.js';
import {analyzeImpact} from './impact.js';
import type {ProjectResource} from '../contracts/index.js';

const SAMPLE_LIMIT=24,MAX_REPORT_BYTES=128*1024;
const sorted=(ids:Iterable<string>)=>[...new Set(ids)].sort();
const sample=<T>(rows:readonly T[])=>({count:rows.length,rows:rows.slice(0,SAMPLE_LIMIT),truncated:rows.length>SAMPLE_LIMIT});
const difference=(left:Iterable<string>,right:Iterable<string>)=>{const excluded=new Set(right);return sorted([...left].filter(id=>!excluded.has(id)));};
type Bundle=ReturnType<typeof parseWorkspaceBundle>;
export interface WorkspaceRevisionInventorySelection {moduleId:string;inventory:unknown}
export interface WorkspaceRevisionInventories {
  beforeInventories:readonly WorkspaceRevisionInventorySelection[];
  afterInventories:readonly WorkspaceRevisionInventorySelection[];
}
type SourceStatus='uncovered-both'|'uncovered-before'|'uncovered-after'|'coverage-changed'|'changed'|'matching-selected';
const sourceStatuses:SourceStatus[]=['changed','coverage-changed','matching-selected','uncovered-before','uncovered-after','uncovered-both'];

function resources(bundle:Bundle):ProjectResource[]{
  return createWorkspaceInspectorModel(bundle.plan,bundle.selections).nodes.map(n=>({
    id:n.id,kind:n.kind,description:'',version:'',dependencies:n.dependencies,
  }));
}
function fullInventories(bundle:Bundle,selections:readonly WorkspaceRevisionInventorySelection[]){
  if(!Array.isArray(selections)||selections.length!==bundle.selections.length||
    new Set(selections.map(s=>s.moduleId)).size!==selections.length)
    throw new Error('Choose one complete reviewed inventory per module on both revisions.');
  return bundle.selections.map(({moduleId,snapshot})=>{
    const selection=selections.find(s=>s.moduleId===moduleId);
    if(!selection)throw new Error('Missing reviewed module inventory.');
    const inventory=inventoryForSnapshot(snapshot,selection.inventory);
    if(new Set(inventory.files.map(f=>f.resourceId)).size!==snapshot.manifest.resources.length)
      throw new Error('Full reviewed resource coverage is required on both revisions.');
    const navigation=bundle.navigation.find(n=>n.moduleId===moduleId);
    if(navigation){
      const byPath=new Map(inventory.files.map(f=>[f.path,f]));
      for(const f of inventoryForSnapshot(snapshot,navigation.inventory).files){
        const full=byPath.get(f.path);
        if(!full||full.resourceId!==f.resourceId||full.bytes!==f.bytes||full.digest!==f.digest)
          throw new Error('Full inventory conflicts with its reviewed declaration subset.');
      }
    }
    return {moduleId,inventory};
  });
}
function filesByResource(bundle:Bundle,full?:ReturnType<typeof fullInventories>){
  const map=new Map<string,SourceInventory['files']>();
  const inventories=full??bundle.navigation.map(n=>({moduleId:n.moduleId,
    inventory:inventoryForSnapshot(bundle.selections.find(s=>s.moduleId===n.moduleId)!.snapshot,n.inventory)}));
  for(const n of inventories)for(const file of n.inventory.files){
    const id=n.moduleId+'/'+file.resourceId;
    const files=map.get(id)??[];files.push(file);map.set(id,files);
  }
  return map;
}
function evidence(before:SourceInventory['files'],after:SourceInventory['files']){
  const a=new Map(before.map(f=>[f.id,f])),b=new Map(after.map(f=>[f.id,f]));
  const matched=sorted(a.keys()).filter(id=>b.has(id));
  const beforeOnly=difference(a.keys(),b.keys()).length,afterOnly=difference(b.keys(),a.keys()).length;
  const contentChanged=matched.filter(id=>a.get(id)!.digest!==b.get(id)!.digest||a.get(id)!.bytes!==b.get(id)!.bytes).length;
  const locationChanged=matched.filter(id=>a.get(id)!.path!==b.get(id)!.path).length;
  const status:SourceStatus=!a.size&&!b.size?'uncovered-both':!a.size?'uncovered-before':!b.size?'uncovered-after':
    beforeOnly||afterOnly?'coverage-changed':contentChanged||locationChanged?'changed':'matching-selected';
  return {status,beforeFiles:a.size,afterFiles:b.size,matchedFiles:matched.length,beforeOnly,afterOnly,contentChanged,locationChanged};
}
function edgeCounts(nodes:readonly ProjectResource[]){
  const counts=new Map<string,number>();
  for(const n of nodes)for(const prerequisite of n.dependencies){
    const key=JSON.stringify([n.id,prerequisite]);counts.set(key,(counts.get(key)??0)+1);
  }
  return counts;
}
function affected(nodes:readonly ProjectResource[],roots:readonly string[],valid:boolean){
  if(!valid)return null;
  const ids=new Set(nodes.map(n=>n.id)),rootSet=new Set(roots),present=roots.filter(id=>ids.has(id));
  const direct=new Set<string>(),transitive=new Set<string>();
  for(const root of present){
    const r=analyzeImpact(nodes,root);
    for(const id of r.directlyAffected)if(!rootSet.has(id))direct.add(id);
    for(const id of r.transitivelyAffected)if(!rootSet.has(id))transitive.add(id);
  }
  const directRows=sorted(direct),transitiveRows=difference(transitive,direct);
  return {presentRoots:present.length,direct:sample(directRows),transitiveOnly:sample(transitiveRows),
    totalAffected:directRows.length+transitiveRows.length};
}
/** Compare only explicitly supplied bounded portable bundles. No source files, live graph or Git verification. */
export function compareWorkspaceBundles(beforeBytes:Uint8Array,afterBytes:Uint8Array,inventories?:WorkspaceRevisionInventories){
  const a=parseWorkspaceBundle(beforeBytes),b=parseWorkspaceBundle(afterBytes);
  if(a.plan.workspace.id!==b.plan.workspace.id||a.plan.workspace.example!==b.plan.workspace.example)
    throw new Error('Choose two reviewed bundles of the same workspace and example status.');
  const modulesA=new Map(a.selections.map(s=>[s.moduleId,s.snapshot])),modulesB=new Map(b.selections.map(s=>[s.moduleId,s.snapshot]));
  const addedModules=difference(modulesB.keys(),modulesA.keys()),removedModules=difference(modulesA.keys(),modulesB.keys());
  const commonModules=sorted(modulesA.keys()).filter(id=>modulesB.has(id));
  const metadata=[];
  const modified:{id:string;fields:string[]}[]=[];
  for(const id of commonModules){
    const before=modulesA.get(id)!,after=modulesB.get(id)!;
    if(before.manifest.project.id!==after.manifest.project.id)
      throw new Error('A shared reviewed module ID must retain its project identity.');
    const d=compareSnapshots(before,after);
    for(const r of d.resources.modified)modified.push({id:id+'/'+r.id,fields:r.fields});
    const docs={added:d.documentation.added.length,removed:d.documentation.removed.length,modified:d.documentation.modified.length};
    if(d.snapshotChanged)metadata.push({moduleId:id,beforeSnapshotId:before.snapshotId,afterSnapshotId:after.snapshotId,
      semanticChanges:d.semanticChanges,documentation:docs,projectFields:d.projectFields,configFields:d.configFields,policyFields:d.policyFields});
  }

  const beforeNodes=resources(a),afterNodes=resources(b);
  const beforeIds=beforeNodes.map(n=>n.id),afterIds=afterNodes.map(n=>n.id);
  const addedResources=difference(afterIds,beforeIds),removedResources=difference(beforeIds,afterIds);
  const afterIdSet=new Set(afterIds);
  const commonResources=sorted(beforeIds).filter(id=>afterIdSet.has(id));
  const ea=edgeCounts(beforeNodes),eb=edgeCounts(afterNodes);
  const edges=sorted([...ea.keys(),...eb.keys()]).flatMap(key=>{
    const beforeCount=ea.get(key)??0,afterCount=eb.get(key)??0;
    if(beforeCount===afterCount)return [];
    const [consumer,prerequisite]=JSON.parse(key) as [string,string];
    return [{consumer,prerequisite,crossModule:consumer.split('/')[0]!==prerequisite.split('/')[0],beforeCount,afterCount}];
  });
  // A missing consumer is not in the composed resource graph; compare reviewed cross links separately too.
  const linkCounts=(bundle:Bundle)=>{
    const counts=new Map<string,number>();
    for(const link of bundle.plan.links){
      const key=JSON.stringify([link.consumer.moduleId+'/'+link.consumer.resourceId,link.prerequisite.moduleId+'/'+link.prerequisite.resourceId]);
      counts.set(key,(counts.get(key)??0)+1);
    }
    return counts;
  };
  const la=linkCounts(a),lb=linkCounts(b);
  const links=sorted([...la.keys(),...lb.keys()]).flatMap(key=>{
    const beforeCount=la.get(key)??0,afterCount=lb.get(key)??0;if(beforeCount===afterCount)return [];
    const [consumer,prerequisite]=JSON.parse(key) as [string,string];return [{consumer,prerequisite,beforeCount,afterCount}];
  });
  const fullA=inventories?fullInventories(a,inventories.beforeInventories):undefined;
  const fullB=inventories?fullInventories(b,inventories.afterInventories):undefined;
  const beforeFiles=filesByResource(a,fullA),afterFiles=filesByResource(b,fullB);
  const source=commonResources.map(id=>({id,...evidence(beforeFiles.get(id)??[],afterFiles.get(id)??[])}));
  // Selection changes do not prove source edits, but when both sides have
  // complete reviewed resource coverage they still merit downstream review.
  const selectionRoots=fullA&&fullB?source.filter(s=>s.beforeOnly>0||s.afterOnly>0).map(s=>s.id):[];
  const knownIds=new Set([...beforeIds,...afterIds]);
  const roots=sorted([...addedResources,...removedResources,...modified.map(r=>r.id),...edges.map(e=>e.consumer),...links.map(l=>l.consumer),
    ...source.filter(s=>s.contentChanged>0||s.locationChanged>0).map(s=>s.id),...selectionRoots]).filter(id=>knownIds.has(id));
  const graphA=createWorkspaceInspectorModel(a.plan,a.selections).report,graphB=createWorkspaceInspectorModel(b.plan,b.selections).report;
  const counts=(changes:readonly {beforeCount:number;afterCount:number}[])=>({
    addedInstances:changes.reduce((n,e)=>n+Math.max(0,e.afterCount-e.beforeCount),0),
    removedInstances:changes.reduce((n,e)=>n+Math.max(0,e.beforeCount-e.afterCount),0),});
  const report={schema:'simcontext-workspace-diff/v1' as const,workspace:a.plan.workspace,verifiedLive:false as const,
    beforeBundleId:a.bundleId,afterBundleId:b.bundleId,beforePlanId:graphA.workspacePlanId,afterPlanId:graphB.workspacePlanId,
    sampleLimit:SAMPLE_LIMIT,modules:{added:addedModules,removed:removedModules,changedSnapshots:metadata},
    resources:{before:beforeIds.length,after:afterIds.length,added:sample(addedResources),removed:sample(removedResources),modified:sample(modified)},
    graphEdges:{...counts(edges),...sample(edges)},declaredCrossLinks:{...counts(links),...sample(links)},
    source:{scope:'common-resources-reviewed-files-only' as const,commonResources:commonResources.length,
      knownChangedResources:source.filter(s=>s.contentChanged>0||s.locationChanged>0).length,
      contentChangedFiles:source.reduce((n,s)=>n+s.contentChanged,0),locationChangedFiles:source.reduce((n,s)=>n+s.locationChanged,0),
      groups:sourceStatuses.map(status=>({status,...sample(source.filter(s=>s.status===status))}))},
    ...(fullA&&fullB?{inventoryEvidence:{scope:'complete-reviewed-resource-coverage' as const,
      before:fullA.map(n=>({moduleId:n.moduleId,inventoryId:n.inventory.inventoryId,files:n.inventory.files.length})),
      after:fullB.map(n=>({moduleId:n.moduleId,inventoryId:n.inventory.inventoryId,files:n.inventory.files.length})),
      selectionReviewRoots:sample(selectionRoots),selectionChangesAreNotSourceEdits:true as const,
      verifiedLive:false as const}}:{}),
    graph:{beforeValid:graphA.valid,afterValid:graphB.valid,beforeBlocked:graphA.graph.blocked.length,afterBlocked:graphB.graph.blocked.length},
    impact:{roots:sample(roots),before:affected(beforeNodes,roots,graphA.valid),after:affected(afterNodes,roots,graphB.valid)},
  };
  if(Buffer.byteLength(JSON.stringify(report,null,2),'utf8')>MAX_REPORT_BYTES)throw new Error('Workspace revision comparison exceeds its report limit.');
  return report;
}
export type WorkspaceBundleDiff=ReturnType<typeof compareWorkspaceBundles>;

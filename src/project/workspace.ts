import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Manifest, ResourceId, type ProjectResource } from '../contracts/index.js';
import { analyzeGraph, prerequisiteScope } from './graph.js';
import { analyzeImpact } from './impact.js';
import { manifestIdentity, MAX_MANIFEST_BYTES, type Snapshot } from './manifest.js';

const MAX_MODULES=8, MAX_RESOURCES=128, MAX_LINKS=128, SAMPLE_LIMIT=32;
const MAX_REPORT_BYTES=128*1024;
const hashId=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const WorkspaceId=z.strictObject({id:ResourceId,example:z.boolean()});
const Ref=z.strictObject({moduleId:ResourceId,resourceId:ResourceId});
const Link=z.strictObject({consumer:Ref,prerequisite:Ref});
const Module=z.strictObject({id:ResourceId,projectId:ResourceId,snapshotId:hashId});
const Plan=z.strictObject({
  workspaceVersion:z.literal(1),workspace:WorkspaceId,
  modules:z.array(Module).min(2).max(MAX_MODULES),
  links:z.array(Link).max(MAX_LINKS),
});
type Reference=z.output<typeof Ref>;
export type ReviewedWorkspacePlan=z.output<typeof Plan>;
export interface WorkspaceSelection {moduleId:string;snapshot:Snapshot;}
const qualified=(ref:Reference)=>ref.moduleId+'/'+ref.resourceId;
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const orderLinks=(links:ReviewedWorkspacePlan['links'])=>[...links].sort((a,b)=>
  compare(qualified(a.consumer),qualified(b.consumer))||compare(qualified(a.prerequisite),qualified(b.prerequisite)));
const identity=(plan:ReviewedWorkspacePlan)=>'sha256:'+createHash('sha256').update(JSON.stringify(plan)).digest('hex');
function limitReport<T>(report:T):T{
  if(Buffer.byteLength(JSON.stringify(report,null,2),'utf8')>MAX_REPORT_BYTES)
    throw new Error('Reviewed workspace report exceeds its bounded output limit.');
  return report;
}
function checkedPlan(raw:unknown):ReviewedWorkspacePlan{
  const p=Plan.parse(raw);
  const modules=[...p.modules].sort((a,b)=>compare(a.id,b.id));
  const moduleIds=new Set(modules.map(m=>m.id));
  if(moduleIds.size!==modules.length)throw new Error('Duplicate workspace module ID.');
  if(p.links.some(l=>l.consumer.moduleId===l.prerequisite.moduleId||!moduleIds.has(l.consumer.moduleId)||!moduleIds.has(l.prerequisite.moduleId)))
    throw new Error('Reviewed inter-module links must use distinct known module IDs.');
  return {...p,modules,links:orderLinks(p.links)};
}
export function parseWorkspacePlanJson(bytes:Uint8Array):ReviewedWorkspacePlan{
  try{
    if(!bytes.length||bytes.length>MAX_MANIFEST_BYTES)throw new Error('Invalid plan size.');
    return checkedPlan(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
  }catch{throw new Error('Invalid reviewed workspace plan.');}
}
function compose(raw:unknown,selections:readonly WorkspaceSelection[]){
  const plan=checkedPlan(raw);
  if(selections.length!==plan.modules.length||new Set(selections.map(s=>s.moduleId)).size!==selections.length)
    throw new Error('Select exactly one manifest for each reviewed module ID.');
  const selected=new Map(selections.map(s=>[s.moduleId,s.snapshot]));
  const modules: {id:string;projectId:string;snapshotId:string;resourceCount:number}[]=[];
  const resources:ProjectResource[]=[];
  for(const module of plan.modules){
    const snap=selected.get(module.id);
    if(!snap)throw new Error('Missing selected module.');
    const manifest=Manifest.parse(snap.manifest);
    if(manifestIdentity(manifest)!==snap.snapshotId||snap.snapshotId!==module.snapshotId||
      manifest.project.id!==module.projectId||manifest.project.example!==plan.workspace.example)
      throw new Error('Selected module project, snapshot, or example status mismatch.');
    if(manifest.resources.length===0||resources.length+manifest.resources.length>MAX_RESOURCES)throw new Error('Workspace modules must have resources within the aggregate limit.');
    modules.push({...module,resourceCount:manifest.resources.length});
    // This is an internal graph view, not a flattened or expanded manifest v1.
    for(const r of manifest.resources)resources.push({id:qualified({moduleId:module.id,resourceId:r.id}),
      kind:r.kind,version:r.version,description:'',dependencies:r.dependencies.map(id=>qualified({moduleId:module.id,resourceId:id}))});
  }
  const byId=new Map(resources.map(r=>[r.id,r]));
  const missingConsumers:{consumerId:string;prerequisiteId:string;prerequisitePresent:boolean}[]=[];
  for(const link of plan.links){
    const consumerId=qualified(link.consumer),prerequisiteId=qualified(link.prerequisite);
    const consumer=byId.get(consumerId);
    if(!consumer){missingConsumers.push({consumerId,prerequisiteId,prerequisitePresent:byId.has(prerequisiteId)});continue;}
    // Preserve duplicates; the graph analyzer detects and reports them.
    consumer.dependencies.push(prerequisiteId);
  }
  const graph=analyzeGraph(resources);
  const report={
    schema:'simcontext-workspace-check/v1' as const,evidence:'explicit-reviewed-module-snapshots' as const,
    workspace:plan.workspace,workspacePlanId:identity(plan),modules,
    totalResources:resources.length,declaredInterModuleLinks:plan.links.length,
    declaredGraphEdges:resources.reduce((n,r)=>n+r.dependencies.length,0),
    verifiedLive:false as const,valid:graph.valid&&missingConsumers.length===0,
    graph:{
      loadOrder:graph.loadOrder,blocked:graph.blocked,
      missingDependencyCount:graph.missing.length,duplicateDependencyCount:graph.duplicates.length,
      cycleCount:graph.cycles.length,missingConsumerCount:missingConsumers.length,
      diagnosticsSampleLimit:SAMPLE_LIMIT,
      missingDependencies:graph.missing.slice(0,SAMPLE_LIMIT),duplicateDependencies:graph.duplicates.slice(0,SAMPLE_LIMIT),
      cycles:graph.cycles.slice(0,SAMPLE_LIMIT),missingConsumers:missingConsumers.slice(0,SAMPLE_LIMIT),
      diagnosticsTruncated:graph.missing.length>SAMPLE_LIMIT||graph.duplicates.length>SAMPLE_LIMIT||graph.cycles.length>SAMPLE_LIMIT||missingConsumers.length>SAMPLE_LIMIT,
    },
  };
  return {report,resources,byId};
}
/** Compose only explicitly selected reviewed module snapshots; no source reads or manifest discovery. */
export function checkWorkspacePlan(plan:unknown,selections:readonly WorkspaceSelection[]){
  try{return limitReport(compose(plan,selections).report);}
  catch{throw new Error('Cannot compose reviewed workspace: select 2–8 distinct pinned modules, matching project/example and snapshot IDs, known module link endpoints and at most 128 resources/links.');}
}
export type WorkspaceReport=ReturnType<typeof checkWorkspacePlan>;
const QualifiedId=z.string().max(97).regex(/^[a-z0-9][a-z0-9_-]{0,47}\/[a-z0-9][a-z0-9_-]{0,47}$/);
/** Full cross-module prerequisite and reverse impact navigation only for a valid selected graph. */
export function analyzeWorkspaceImpact(plan:unknown,selections:readonly WorkspaceSelection[],changedId:string){
  try{
    const {report,resources,byId}=compose(plan,selections);
    const id=QualifiedId.parse(changedId), resource=byId.get(id);
    if(!resource)throw new Error('Unknown scoped resource.');
    // Do not present a potentially incomplete graph as a definitive impact result.
    const impact=report.valid?{
      ...analyzeImpact(resources,id),
      directPrerequisites:[...resource.dependencies].sort(),
      allPrerequisites:prerequisiteScope(resources,[id]).present.filter(r=>r!==id),
    }:null;
    return limitReport({schema:'simcontext-workspace-impact/v1' as const,workspace:report.workspace,
      workspacePlanId:report.workspacePlanId,verifiedLive:false as const,changedId:id,valid:report.valid,
      graph:report,impact});
  }catch{throw new Error('Cannot analyze reviewed workspace impact: select matching reviewed module snapshots and a present qualified module/resource ID.');}
}
export type WorkspaceImpactReport=ReturnType<typeof analyzeWorkspaceImpact>;

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Manifest, ResourceId, type ProjectResource } from '../contracts/index.js';
import { createSourceNavigationLookup } from '../source/navigation.js';
import { countTokens } from '../context/tokens.js';
import { QualifiedWorkspaceId, WorkspaceInputs, WorkspaceOutputs, WORKSPACE_CONTRACT_VERSION, WORKSPACE_TOOL_NAMES, OPTIONAL_WORKSPACE_TOOL_NAMES, type WorkspaceToolName, type WorkspaceInput, type WorkspaceOutput } from '../contracts/workspace.js';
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

/** Full cross-module prerequisite and reverse impact navigation only for a valid selected graph. */
export function analyzeWorkspaceImpact(plan:unknown,selections:readonly WorkspaceSelection[],changedId:string){
  try{
    const {report,resources,byId}=compose(plan,selections);
    const id=QualifiedWorkspaceId.parse(changedId), resource=byId.get(id);
    if(!resource)throw new Error('Unknown scoped resource.');
    // Do not present a potentially incomplete graph as a definitive impact result.
    const impact=report.valid?impactFor(resources,resource):null;
    return limitReport({schema:'simcontext-workspace-impact/v1' as const,workspace:report.workspace,
      workspacePlanId:report.workspacePlanId,verifiedLive:false as const,changedId:id,valid:report.valid,
      graph:report,impact});
  }catch{throw new Error('Cannot analyze reviewed workspace impact: select matching reviewed module snapshots and a present qualified module/resource ID.');}
}
export type WorkspaceImpactReport=ReturnType<typeof analyzeWorkspaceImpact>;


function impactFor(resources:readonly ProjectResource[],resource:ProjectResource){
  return {...analyzeImpact(resources,resource.id),
    directPrerequisites:[...resource.dependencies].sort(),
    allPrerequisites:prerequisiteScope(resources,[resource.id]).present.filter(r=>r!==resource.id)};
}

type Budgets=WorkspaceInput<'get_workspace_summary'>;
export function projectRows<T>(eligible:readonly T[],options:Budgets){
  const rows:T[]=[];
  for(const row of eligible){
    if(rows.length>=options.maxRows)break;
    const payload=JSON.stringify([...rows,row]);
    if(Buffer.byteLength(payload,'utf8')<=options.maxBytes&&countTokens(payload)<=options.maxTokens)rows.push(row);
  }
  const payload=JSON.stringify(rows);
  return {matchedRows:eligible.length,returnedRows:rows.length,truncated:rows.length<eligible.length,
    projectedBytes:Buffer.byteLength(payload,'utf8'),exactTokens:countTokens(payload),tokenMethod:'cl100k_base' as const,rows};
}

/** Compose and validate selected artifacts once, then expose only bounded in-memory graph projections.
 * No filesystem, parser, network or automatic refresh. The SDK receives cloned report rows. */
export interface WorkspaceNavigationSelection {moduleId:string;inventory:unknown;index:unknown;}
function validatedWorkspaceNavigation(modules:ReadonlySet<string>,selections:readonly WorkspaceSelection[],navigation:readonly WorkspaceNavigationSelection[]){
  if(navigation.length>MAX_MODULES||new Set(navigation.map(n=>n.moduleId)).size!==navigation.length||
    navigation.some(n=>!modules.has(n.moduleId)))throw new Error('Choose distinct reviewed source-index modules.');
  const lookups=[...navigation].sort((a,b)=>compare(a.moduleId,b.moduleId)).map(n=>{
    const snapshot=selections.find(s=>s.moduleId===n.moduleId)!.snapshot;
    const lookup=createSourceNavigationLookup(snapshot,n.inventory,n.index);
    return {moduleId:n.moduleId,lookup,coverage:lookup.coverage()};
  });
  const bindings=lookups.map(({moduleId,coverage:c})=>({moduleId,projectId:c.project.id,snapshotId:c.snapshotId,inventoryId:c.inventoryId,
    indexId:c.indexId,parserVersion:c.parserVersion,fileCount:c.fileCount,resourceCount:c.resourceIds.length,declarationCount:c.declarationCount}));
  return {lookups,bindings};
}
export function createWorkspaceView(plan:unknown,selections:readonly WorkspaceSelection[],navigation:readonly WorkspaceNavigationSelection[]=[]){
  const {report,resources,byId}=compose(plan,selections);
  const blocked=new Set(report.graph.blocked);
  const provenance=()=>({source:'reviewed-workspace' as const,contractVersion:WORKSPACE_CONTRACT_VERSION,
    workspace:{...report.workspace},workspacePlanId:report.workspacePlanId,verifiedLive:false as const,
    selectedModules:report.modules.length,selectedResources:report.totalResources,graphValid:report.valid});
  const health=()=>({declaredInterModuleLinks:report.declaredInterModuleLinks,declaredGraphEdges:report.declaredGraphEdges,
    loadableResources:report.graph.loadOrder.length,blockedResources:blocked.size,missingDependencyCount:report.graph.missingDependencyCount,
    duplicateDependencyCount:report.graph.duplicateDependencyCount,cycleCount:report.graph.cycleCount,missingConsumerCount:report.graph.missingConsumerCount});
  const moduleRows=report.modules.map(m=>({...m,blockedCount:resources.filter(r=>r.id.startsWith(m.id+'/')&&blocked.has(r.id)).length}));
  const resourceRows=resources.map(r=>{
    const [moduleId,resourceId]=r.id.split('/') as [string,string];
    return {qualifiedId:r.id,moduleId,resourceId,kind:r.kind,blocked:blocked.has(r.id)};
  });
  const modules=new Set(moduleRows.map(m=>m.id));
  const {lookups,bindings}=validatedWorkspaceNavigation(modules,selections,navigation);
  const indexedResources=new Set(lookups.flatMap(n=>n.coverage.resourceIds.map(id=>n.moduleId+'/'+id)));
  const capabilities:readonly WorkspaceToolName[]=lookups.length?Object.freeze([...WORKSPACE_TOOL_NAMES,OPTIONAL_WORKSPACE_TOOL_NAMES[0]]):WORKSPACE_TOOL_NAMES;
  function summary(input:unknown={}):WorkspaceOutput<'get_workspace_summary'>{
    const options=WorkspaceInputs.get_workspace_summary.parse(input);
    return WorkspaceOutputs.get_workspace_summary.parse({...provenance(),health:health(),...projectRows(moduleRows,options)});
  }
  function search(input:unknown):WorkspaceOutput<'search_workspace_resources'>{
    const options=WorkspaceInputs.search_workspace_resources.parse(input);
    const scope=options.moduleIds?new Set(options.moduleIds):undefined;
    if(scope&&[...scope].some(id=>!modules.has(id)))throw new Error('Unknown reviewed module ID.');
    const needle=options.query.toLowerCase();
    const eligible=resourceRows.filter(r=>!scope||scope.has(r.moduleId)).flatMap(r=>{
      const score=r.qualifiedId===needle||r.resourceId===needle?3:r.qualifiedId.startsWith(needle)||r.resourceId.startsWith(needle)?2:
        r.qualifiedId.includes(needle)||r.resourceId.includes(needle)?1:0;
      return score?[{score,row:r}]:[];
    }).sort((a,b)=>b.score-a.score||compare(a.row.qualifiedId,b.row.qualifiedId)).map(r=>r.row);
    return WorkspaceOutputs.search_workspace_resources.parse({...provenance(),...projectRows(eligible,options)});
  }
  function impact(input:unknown):WorkspaceOutput<'analyze_workspace_impact'>{
    const options=WorkspaceInputs.analyze_workspace_impact.parse(input),resource=byId.get(options.resourceId);
    if(!resource)throw new Error('Unknown qualified workspace resource ID.');
    let projection:WorkspaceOutput<'analyze_workspace_impact'>['impact']=null;
    // Invalid selected graph never gets a partial answer masquerading as a complete impact result.
    if(report.valid){
      const found=impactFor(resources,resource),direct=new Set(found.directPrerequisites);
      const transitivePrerequisites=found.allPrerequisites.filter(id=>!direct.has(id));
      const eligible=[
        ...found.directPrerequisites.map(qualifiedId=>({qualifiedId,relation:'direct-prerequisite' as const})),
        ...found.directlyAffected.map(qualifiedId=>({qualifiedId,relation:'direct-dependent' as const})),
        ...transitivePrerequisites.map(qualifiedId=>({qualifiedId,relation:'transitive-prerequisite' as const})),
        ...found.transitivelyAffected.map(qualifiedId=>({qualifiedId,relation:'transitive-dependent' as const})),
      ];
      projection={totals:{directPrerequisites:found.directPrerequisites.length,transitivePrerequisites:transitivePrerequisites.length,
        directDependents:found.directlyAffected.length,transitiveDependents:found.transitivelyAffected.length},...projectRows(eligible,options)};
    }
    return WorkspaceOutputs.analyze_workspace_impact.parse({...provenance(),resourceId:options.resourceId,health:health(),impact:projection});
  }
  function taskRootRows(rootIds:readonly string[]){
    const ids=[...rootIds].sort();
    if(ids.some(id=>!byId.has(id)))throw new Error('Unknown qualified workspace task root.');
    return ids.map(qualifiedId=>({qualifiedId,kind:byId.get(qualifiedId)!.kind,indexed:indexedResources.has(qualifiedId)}));
  }
  /** Complete graph sets shared by task reports and declaration search; no projection truncation here. */
  function taskRelations(ids:readonly string[]){
    const rootSet=new Set(ids);
    const prerequisites=new Set<string>(),dependents=new Set<string>(),directPrerequisites=new Set<string>(),directDependents=new Set<string>();
    const add=(target:Set<string>,from:readonly string[])=>{for(const id of from)if(!rootSet.has(id))target.add(id);};
    for(const id of ids){
      const found=impactFor(resources,byId.get(id)!);
      add(prerequisites,found.allPrerequisites);add(dependents,found.allAffected);
      add(directPrerequisites,found.directPrerequisites);add(directDependents,found.directlyAffected);
    }
    const related=new Set([...prerequisites,...dependents]);
    const eligible=[...related].map(qualifiedId=>({
      qualifiedId,kind:byId.get(qualifiedId)!.kind,
      relation:prerequisites.has(qualifiedId)?(dependents.has(qualifiedId)?'both' as const:'prerequisite' as const):'dependent' as const,
      directPrerequisite:directPrerequisites.has(qualifiedId),directDependent:directDependents.has(qualifiedId),
      indexed:indexedResources.has(qualifiedId),
    })).sort((a,b)=>{
      const priority=(r:typeof a)=>r.relation==='both'?0:r.directPrerequisite||r.directDependent?1:2;
      return priority(a)-priority(b)||compare(a.qualifiedId,b.qualifiedId);
    });
    return {prerequisites,dependents,directPrerequisites,directDependents,related,eligible};
  }
  /** Deduplicate shared dependencies across explicitly requested task roots. */
  function taskScope(input:unknown):WorkspaceOutput<'get_workspace_task_scope'>{
    const options=WorkspaceInputs.get_workspace_task_scope.parse(input);
    const roots=taskRootRows(options.rootIds),ids=roots.map(r=>r.qualifiedId);
    let scope:WorkspaceOutput<'get_workspace_task_scope'>['scope']=null;
    if(report.valid){
      const {prerequisites,dependents,directPrerequisites,directDependents,related,eligible}=taskRelations(ids);
      const both=eligible.filter(r=>r.relation==='both').length;
      scope={totals:{prerequisiteOnly:prerequisites.size-both,dependentOnly:dependents.size-both,both,
        directPrerequisites:directPrerequisites.size,directDependents:directDependents.size,uniqueRelated:related.size,
        includingRoots:related.size+roots.length,indexedIncludingRoots:eligible.filter(r=>r.indexed).length+roots.filter(r=>r.indexed).length},
        ...projectRows(eligible,options)};
    }
    return WorkspaceOutputs.get_workspace_task_scope.parse({...provenance(),evidence:'reviewed-workspace-multi-root-scope',roots,indexBindings:bindings,health:health(),scope});
  }
  function taskDeclarations(input:unknown):WorkspaceOutput<'search_workspace_task_declarations'>{
    if(!lookups.length)throw new Error('Reviewed source indexes are not selected.');
    const options=WorkspaceInputs.search_workspace_task_declarations.parse(input),ids=taskRootRows(options.rootIds).map(r=>r.qualifiedId);
    let search:WorkspaceOutput<'search_workspace_task_declarations'>['search']=null;
    if(report.valid){
      const {eligible}=taskRelations(ids);
      const selected=new Map<string,'root'|'prerequisite'|'dependent'|'both'>();
      if(options.category==='all'||options.category==='roots')for(const id of ids)selected.set(id,'root');
      for(const row of eligible){
        if(options.category==='all'||(options.category==='prerequisites'&&row.relation!=='dependent')||
          (options.category==='dependents'&&row.relation!=='prerequisite')||(options.category==='both'&&row.relation==='both'))selected.set(row.qualifiedId,row.relation);
      }
      const scopeIds=[...selected.keys()];
      const candidates=lookups.flatMap(({moduleId,lookup,coverage})=>{
        const requested=coverage.resourceIds.filter(id=>selected.has(moduleId+'/'+id));
        if(!requested.length)return [];
        return lookup.collectCandidates(options.query,{resourceIds:requested}).map(({score,...row})=>{
          const qualifiedResourceId=moduleId+'/'+row.resourceId;
          return {score,row:{moduleId,qualifiedResourceId,...row,relation:selected.get(qualifiedResourceId)!}};
        });
      }).sort((a,b)=>b.score-a.score||compare(a.row.moduleId,b.row.moduleId)||compare(a.row.fileId,b.row.fileId)||a.row.startLine-b.row.startLine||a.row.endLine-b.row.endLine)
        .map(x=>x.row);
      const indexedScopeResources=scopeIds.filter(id=>indexedResources.has(id)).length;
      search={scopeResources:scopeIds.length,indexedScopeResources,unindexedScopeResources:scopeIds.length-indexedScopeResources,...projectRows(candidates,options)};
    }
    return WorkspaceOutputs.search_workspace_task_declarations.parse({...provenance(),evidence:'reviewed-task-scoped-static-syntax-indexes',
      rootIds:ids,category:options.category,indexBindings:bindings,health:health(),search});
  }
  function declarations(input:unknown):WorkspaceOutput<'search_workspace_declarations'>{
    if(!lookups.length)throw new Error('Reviewed source indexes are not selected.');
    const options=WorkspaceInputs.search_workspace_declarations.parse(input);
    const scope=options.moduleIds?new Set(options.moduleIds):undefined;
    const resourceScope=options.resourceIds?new Set(options.resourceIds):undefined;
    if((scope&&[...scope].some(id=>!modules.has(id)))||(resourceScope&&[...resourceScope].some(id=>!byId.has(id))))
      throw new Error('Unknown reviewed module or resource ID.');
    const searchedModuleIds:string[]=[];
    let searchedIndexedResources=0;
    const candidates=lookups.flatMap(({moduleId,lookup,coverage})=>{
      if(scope&&!scope.has(moduleId))return [];
      const requested=resourceScope?[...resourceScope].filter(id=>id.startsWith(moduleId+'/')).map(id=>id.split('/')[1]!):undefined;
      if(requested&&!requested.length)return [];
      searchedModuleIds.push(moduleId);
      searchedIndexedResources+=coverage.resourceIds.filter(id=>!requested||requested.includes(id)).length;
      return lookup.collectCandidates(options.query,requested?{resourceIds:requested}:{}).map(({score,...row})=>({
        score,row:{moduleId,qualifiedResourceId:moduleId+'/'+row.resourceId,...row}}));
    }).sort((a,b)=>b.score-a.score||compare(a.row.moduleId,b.row.moduleId)||compare(a.row.fileId,b.row.fileId)||a.row.startLine-b.row.startLine||a.row.endLine-b.row.endLine)
      .map(x=>x.row);
    const unindexedRequestedResourceIds=(options.resourceIds??[]).filter(id=>!indexedResources.has(id)).sort();
    return WorkspaceOutputs.search_workspace_declarations.parse({...provenance(),evidence:'reviewed-static-syntax-indexes',
      indexedModules:bindings.length,indexedResources:indexedResources.size,indexedFiles:bindings.reduce((n,b)=>n+b.fileCount,0),
      indexedDeclarations:bindings.reduce((n,b)=>n+b.declarationCount,0),bindings,searchedModuleIds,searchedIndexedResources,unindexedRequestedResourceIds,
      ...projectRows(candidates,options)});
  }
  return {capabilities,summary,search,impact,declarations,taskScope,taskDeclarations};
}

/** Minimal selected graph model for the local HTML inspector; no manifest descriptions,
 * configuration, raw source, notes or absolute filesystem locations enter this model. */
export function createWorkspaceInspectorModel(plan:unknown,selections:readonly WorkspaceSelection[],navigation:readonly WorkspaceNavigationSelection[]=[]){
  const {report,resources}=compose(plan,selections);
  const blocked=new Set(report.graph.blocked),positions=new Map(report.graph.loadOrder.map((id,i)=>[id,i+1]));
  const nodes=resources.map(r=>{
    const [moduleId,resourceId]=r.id.split('/') as [string,string];
    return {id:r.id,moduleId,resourceId,kind:r.kind,dependencies:[...r.dependencies].sort(),
      blocked:blocked.has(r.id),loadPosition:positions.get(r.id)??null};
  }).sort((a,b)=>compare(a.id,b.id));
  const {lookups,bindings}=validatedWorkspaceNavigation(new Set(report.modules.map(m=>m.id)),selections,navigation);
  const sourceNavigation=lookups.length?{bindings,files:lookups.flatMap(n=>n.lookup.reviewedFiles().map(file=>({moduleId:n.moduleId,...file}))),
    verifiedLive:false as const}:undefined;
  return {report,nodes,...(sourceNavigation?{sourceNavigation}:{})};
}

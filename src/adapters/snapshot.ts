import { AdapterError, CONTRACT_VERSION, Inputs, Outputs, TOOL_NAMES, Manifest } from '../contracts/index.js';
import type {DevelopmentAdapter, ProjectConfig, ProjectManifest, SourceMode, Input, Output, ToolName} from '../contracts/index.js';
import { analyzeGraph } from '../project/graph.js';
import { analyzeImpact } from '../project/impact.js';
import { selectAdaptiveContext } from '../context/adaptive.js';
import {manifestIdentity} from '../project/manifest.js';
import type { Snapshot } from '../project/manifest.js';
import { checkHandoff, type HandoffReport } from '../handoff/reviewed.js';
import { inventoryForSnapshot } from '../source/inventory.js';
import { createSourceNavigationLookup } from '../source/navigation.js';
import { countTokens } from '../context/tokens.js';
import { projectFreshHandoff } from '../handoff/projection.js';

export interface SnapshotHandoffOptions { readonly handoff:unknown; readonly sourceRevision?:string; readonly sourceInventory?:unknown; }

export interface SnapshotOptions {
  readonly handoff?:unknown;
  readonly sourceRevision?:string;
  readonly sourceInventory?:unknown;
  /** Require complete source coverage for note scopes and allow only byte-matched navigation subsets. */
  readonly completeHandoffSourceScope?:boolean;
  readonly sourceNavigation?:{readonly inventory:unknown;readonly index:unknown};
}
type Issue={code:string;field:string;message:string};
function validate(config:ProjectConfig, manifest:ProjectManifest) {
  const issues:Issue[]=[];
  const add=(code:string,field:string,message:string)=>issues.push({code,field,message});
  if(!config.name?.trim()) add('NAME_REQUIRED','name','Provide a project name.');
  for(const [field,code] of [['tickRate','TICK_RANGE'],['maxPlayers','PLAYERS_RANGE']] as const) {
    const v=config[field], range=manifest.policy[field];
    if(v===undefined||!Number.isInteger(v)||v<range.min||v>range.max) add(code,field,`Use a whole number between ${range.min} and ${range.max} (selected manifest policy).`);
  }
  if(!config.resources?.length) add('RESOURCES_REQUIRED','resources','Select at least one resource.');
  const selected=new Set(config.resources??[]);
  if(selected.size!==(config.resources??[]).length) add('DUPLICATE_RESOURCE','resources','Each selected resource should occur once.');
  if([...selected].some(id=>!manifest.resources.some(r=>r.id===id))) add('UNKNOWN_RESOURCE','resources','Use identifiers from the selected manifest.');
  const candidates=manifest.resources.filter(r=>selected.has(r.id));
  if(candidates.some(r=>r.dependencies.some(dep=>!selected.has(dep)))) add('MISSING_DEPENDENCY','resources','Include dependencies of each selected resource.');
  const graph=analyzeGraph(candidates);
  if(graph.cycles.length) add('DEPENDENCY_CYCLE','resources','Selected resources contain a dependency cycle.');
  if(graph.duplicates.length) add('DUPLICATE_DEPENDENCY','resources','Selected resources repeat a declared dependency.');
  return {schema:'project-config/v1',valid:issues.length===0,issues};
}

export class SnapshotAdapter implements DevelopmentAdapter {
  readonly descriptor:DevelopmentAdapter['descriptor'];
  readonly capabilities:readonly ToolName[];
  private readonly manifest:ProjectManifest;
  private readonly handoffReport:HandoffReport|undefined;
  private readonly sourceLookup:ReturnType<typeof createSourceNavigationLookup>|undefined;
  constructor(snapshot:Snapshot, mode:SourceMode='local-manifest', options?:SnapshotOptions) {
    this.manifest=Manifest.parse(snapshot.manifest); // clone caller-owned input
    if(manifestIdentity(this.manifest)!==snapshot.snapshotId) throw new Error('Snapshot identity does not match validated manifest.');
    if(options && mode!=='local-manifest') throw new Error('Reviewed artifacts are only supported for a selected local manifest.');
    if(options?.handoff===undefined&&(options?.sourceRevision!==undefined||options?.sourceInventory!==undefined))throw new Error('Select a handoff for its source evidence.');
    const selected={manifest:this.manifest,snapshotId:snapshot.snapshotId};
    if(options?.completeHandoffSourceScope&&(!options.handoff||options.sourceInventory===undefined))
      throw new Error('Complete handoff scope requires a source-bound handoff and current reviewed inventory.');
    this.handoffReport=options?.handoff!==undefined?checkHandoff(selected,options.handoff,options.sourceRevision,options.sourceInventory,{completeSourceScope:options.completeHandoffSourceScope===true}):undefined;
    this.sourceLookup=options?.sourceNavigation?createSourceNavigationLookup(selected,options.sourceNavigation.inventory,options.sourceNavigation.index):undefined;
    const handoffInventoryId=this.handoffReport?.sourceEvidence?.currentInventoryId;
    if(handoffInventoryId&&this.sourceLookup&&handoffInventoryId!==this.sourceLookup.inventoryId){
      if(!options?.completeHandoffSourceScope||!options.sourceNavigation)
        throw new Error('Use the same current source inventory for handoff and declaration navigation.');
      const full=inventoryForSnapshot(selected,options.sourceInventory),navigation=inventoryForSnapshot(selected,options.sourceNavigation.inventory);
      if(navigation.files.some(f=>!full.files.some(p=>p.path===f.path&&p.resourceId===f.resourceId&&p.digest===f.digest&&p.bytes===f.bytes)))
        throw new Error('Declaration navigation must match the current full handoff source inventory.');
    }
    this.capabilities=this.sourceLookup?Object.freeze([...TOOL_NAMES,'search_source_declarations'] as const):TOOL_NAMES;
    this.descriptor=Object.freeze({id:this.manifest.project.id,mode,contractVersion:CONTRACT_VERSION,
      example:mode==='synthetic-demo'||this.manifest.project.example,snapshotId:snapshot.snapshotId});
  }
  async invoke<N extends ToolName>(name:N,input:Input<N>,signal:AbortSignal):Promise<Output<N>> {
    if(signal.aborted) throw new AdapterError('timeout','Request cancelled.');
    const parsed=Inputs[name].parse(input) as Input<N>;
    const m=this.manifest;
    let data:unknown;
    switch(name) {
      case 'get_project_info':
        data={id:m.project.id,name:m.project.name,sdkVersion:m.project.sdkVersion,resources:m.resources,capabilities:this.capabilities};break;
      case 'search_sdk_docs': {
        const {query,language,limit}=parsed as Input<'search_sdk_docs'>;
        const norm=(s:string)=>s.normalize('NFC').toLocaleLowerCase(language).normalize('NFC');
        const needle=norm(query);
        // Exact phrase first, followed by all-token matches. Never evaluate text or follow links.
        const words=needle.split(/\s+/).filter(Boolean);
        const ranked=m.documentation.filter(d=>d.language===language).map(d=>{
          const title=norm(d.title), excerpt=norm(d.excerpt), combined=title+' '+excerpt;
          return {d,score:title.includes(needle)?3:combined.includes(needle)?2:words.every(w=>combined.includes(w))?1:0};
        }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||(a.d.id<b.d.id?-1:a.d.id>b.d.id?1:0));
        data={language,matches:ranked.slice(0,limit).map(x=>x.d)};break;
      }
      case 'inspect_resource':
        data=m.resources.find(r=>r.id===(parsed as Input<'inspect_resource'>).resourceId);
        if(!data) throw new AdapterError('not_available','Unknown resource ID.');break;
      case 'validate_project_config':data=validate((parsed as Input<'validate_project_config'>).config??m.config,m);break;
      case 'get_dev_status':
        data={state:'not-connected',environment:this.descriptor.mode==='synthetic-demo'?'synthetic':'local-snapshot',live:false,
          detail:'Static project context only. No live server connection or process check.'};break;
      case 'analyze_resource_graph':data=analyzeGraph(m.resources);break;
      case 'get_adaptive_context': {
        const input = parsed as Input<'get_adaptive_context'>;
        data = selectAdaptiveContext(m, {
          query: input.query,
          ...(input.language ? { language: input.language } : {}),
          maxResources: input.maxResources,
          maxDocs: input.maxDocs,
          maxBytes: input.maxBytes,
          ...(input.method ? { method: input.method } : {}),
        });
        break;
      }
      case 'analyze_impact': {
        const input = parsed as Input<'analyze_impact'>;
        const impact = analyzeImpact(m.resources, input.resourceId);
        if (!m.resources.some(r => r.id === input.resourceId)) throw new AdapterError('not_available', 'Unknown resource ID.');
        data = impact;
        break;
      }
      case 'search_source_declarations': {
        if(!this.sourceLookup)throw new AdapterError('not_supported','Select reviewed source navigation artifacts at startup.');
        const request=parsed as Input<'search_source_declarations'>;
        if(request.resourceIds?.some(id=>!m.resources.some(resource=>resource.id===id)))
          throw new AdapterError('invalid_input','Use known manifest resource IDs.');
        const result=this.sourceLookup.search(request.query,{maxResults:request.maxResults,maxBytes:request.maxBytes,maxTokens:request.maxTokens,...(request.resourceIds?{resourceIds:request.resourceIds}:{})});
        data={...result,exactTokens:countTokens(JSON.stringify(result.matches)),tokenMethod:'cl100k_base'};
        break;
      }
      case 'get_agent_briefing': {
        const input = parsed as Input<'get_agent_briefing'>;
        const graph = analyzeGraph(m.resources);
        const risks: string[] = [];
        if (graph.cycles.length) risks.push(`${graph.cycles.length} dependency cycle(s).`);
        if (graph.missing.length) risks.push(`${graph.missing.length} missing dependency reference(s).`);
        if (!graph.valid) risks.push('Resource graph is not valid.');
        if (!risks.length) risks.push('No graph issues in this static snapshot.');
        let suggested: string[] = graph.loadOrder.slice(0, 6);
        let exactTokens: number | undefined;
        if (input.query) {
          const adaptive = selectAdaptiveContext(m, { query: input.query, maxResources: 6, maxDocs: 3, method: input.method });
          suggested = adaptive.selectedResources;
          exactTokens = adaptive.exactTokens;
        }
        const highestImpact = m.resources
          .map(r => ({ resourceId: r.id, affectedCount: analyzeImpact(m.resources, r.id).allAffected.length }))
          .sort((a, b) => b.affectedCount - a.affectedCount || a.resourceId.localeCompare(b.resourceId))
          .slice(0, 5);
        data = {
          projectName: m.project.name,
          resourceCount: m.resources.length,
          graphValid: graph.valid,
          loadOrder: graph.loadOrder,
          cycles: graph.cycles.length,
          missing: graph.missing.length,
          topRisks: risks.slice(0, 8),
          suggestedResources: suggested,
          highestImpact,
          ...(exactTokens !== undefined ? { exactTokens } : {}),
          ...(input.handoff ? {handoff:projectFreshHandoff(m,this.handoffReport,input.handoff,input.query)} : {}),
          note: 'Static snapshot. Call analyze_impact before editing a high-impact resource. Not a live server.',
        };
        break;
      }
      case 'get_diagnostics': {
        const {level,limit}=parsed as Input<'get_diagnostics'>;
        const g=analyzeGraph(m.resources), v=validate(m.config,m);
        const entries:{code:string;level:'info'|'warning'|'error';message:string;origin:string;timestamp:null}[]=[];
        for(const i of v.issues) entries.push({code:i.code,level:'error',message:i.message,origin:'project-config',timestamp:null});
        if(g.missing.length) entries.push({code:'GRAPH_MISSING',level:'error',message:'Manifest declares missing resource dependencies.',origin:'resource-graph',timestamp:null});
        if(g.duplicates.length) entries.push({code:'GRAPH_DUPLICATE',level:'warning',message:'Manifest repeats resource dependencies.',origin:'resource-graph',timestamp:null});
        if(g.cycles.length) entries.push({code:'GRAPH_CYCLE',level:'error',message:'Manifest declares cyclic resource dependencies.',origin:'resource-graph',timestamp:null});
        if(!entries.length) entries.push({code:'SNAPSHOT_OK',level:'info',message:'Static graph and selected configuration passed these checks.',origin:'snapshot',timestamp:null});
        entries.push({code:'NO_LIVE_CONNECTION',level:'warning',message:'No live development server is connected.',origin:'snapshot',timestamp:null});
        data={entries:entries.filter(e=>!level||e.level===level).slice(0,limit),live:false};break;
      }
      default:throw new AdapterError('not_supported','Unsupported tool.');
    }
    return Outputs[name].parse({source:this.descriptor.mode,example:this.descriptor.example,contractVersion:CONTRACT_VERSION,snapshotId:this.descriptor.snapshotId,data}) as Output<N>;
  }
}

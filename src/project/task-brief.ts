import {z} from 'zod';
import {WorkspaceInputs} from '../contracts/workspace.js';
import {countTokens} from '../context/tokens.js';
import {parseWorkspaceBundle} from './workspace-bundle.js';
import {checkWorkspaceHandoffScope} from './workspace-handoff.js';
import {prerequisiteScope} from './graph.js';
import {createGuardedWorkspaceContext,type WorkspaceFreshnessSelection,type WorkspaceFreshnessReport} from './workspace-freshness.js';

const Options=z.strictObject({
  rootIds:WorkspaceInputs.get_workspace_task_scope.shape.rootIds,
  maxBytes:z.number().int().min(512).max(8192).default(4096),
  maxTokens:z.number().int().min(128).max(2048).default(1000),
  format:z.enum(['json','markdown']).default('json'),
  declaration:WorkspaceInputs.search_workspace_task_declarations.pick({category:true,query:true}).optional(),
});
const sample={maxRows:32,maxBytes:8192,maxTokens:2048} as const;

/** A bounded portable handoff for an agent without an MCP connection.
 * The complete serialized file, including metadata and Markdown wrapper, obeys both limits.
 * Counts describe the selected reviewed graph, not live project state. */
export function createWorkspaceTaskBrief(bytes:Uint8Array,input:unknown){
  return renderTaskBrief(parseWorkspaceBundle(bytes),Options.parse(input));
}

/** Recheck every explicitly reviewed module before emitting a portable task
 * brief. No partial coverage, automatic discovery, live or atomic claim. */
export async function createGuardedWorkspaceTaskBrief(bytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[],input:unknown){
  const options=Options.parse(input);
  const {bundle,report}=await createGuardedWorkspaceContext(bytes,selections);
  return renderTaskBrief(bundle,options,report);
}

/** Fresh reviewed memory for the task roots and their prerequisites only.
 * Uses a single owned local check for the graph, note evidence and rendered brief.
 * Neither stale notes nor unrelated consumer prose are emitted. */
export async function createGuardedWorkspaceMemoryTaskBrief(bytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[],artifact:unknown,input:unknown){
  const options=Options.parse(input);
  const {check,bundle,report,graph}=await checkWorkspaceHandoffScope(bytes,selections,artifact);
  const task=prerequisiteScope(graph,options.rootIds);
  if(!task.valid||task.missing.length)throw new Error('Task memory requires valid reviewed roots.');
  const ids=new Set(task.present);
  const relevant=check.notes.filter(n=>n.rootIds.every(id=>ids.has(id)));
  const freshIds=new Set(relevant.filter(n=>n.status==='fresh').map(n=>n.id));
  const roots=new Set(options.rootIds);
  const candidates=check.freshNotes.filter(n=>freshIds.has(n.id))
    .sort((a,b)=>Number(b.rootIds.some(id=>roots.has(id)))-Number(a.rootIds.some(id=>roots.has(id)))||(a.id<b.id?-1:a.id>b.id?1:0));
  return renderTaskBrief(bundle,options,report,{handoffId:check.handoffId,relevant:relevant.length,candidates});
}
type MemoryProjection={handoffId:string;relevant:number;candidates:Awaited<ReturnType<typeof checkWorkspaceHandoffScope>>['check']['freshNotes']};
function renderTaskBrief(bundle:ReturnType<typeof parseWorkspaceBundle>,options:z.output<typeof Options>,freshness?:WorkspaceFreshnessReport,memory?:MemoryProjection){
  const scope=bundle.view.taskScope({rootIds:options.rootIds,...sample});
  if(!scope.graphValid||!scope.scope)throw new Error('Task brief requires a valid reviewed graph.');
  const selected=scope.scope;
  const search=options.declaration&&scope.indexBindings.length
    ?bundle.view.taskDeclarations({rootIds:options.rootIds,...options.declaration,...sample}).search:null;
  const categorySize={
    all:selected.totals.includingRoots,roots:scope.roots.length,
    prerequisites:selected.totals.prerequisiteOnly+selected.totals.both,
    dependents:selected.totals.dependentOnly+selected.totals.both,both:selected.totals.both,
  };
  const related:typeof selected.rows=[];
  const declarations:NonNullable<typeof search>['rows']=[];
  const notes:MemoryProjection['candidates']=[];
  const body=()=>{
    const result={
      schema:'simcontext-task-brief/v1',bundleId:bundle.bundleId,workspacePlanId:scope.workspacePlanId,
      workspace:scope.workspace,verifiedLive:false,selectedResources:scope.selectedResources,
      ...(freshness?{freshness:{evidence:'selected-byte-check-at-export',atomicWorkspaceCheck:false,
        checkedFiles:freshness.coverage.checkedFiles,coveredResources:freshness.coverage.coveredResources,
        totalResources:freshness.coverage.totalResources,
        modules:freshness.modules.map(row=>({moduleId:row.moduleId,inventoryId:row.inventoryId}))}}:{}),
      roots:scope.roots,totals:selected.totals,
      ...(memory?{memory:{handoffId:memory.handoffId,relevant:memory.relevant,fresh:memory.candidates.length,
        withheldStaleOrMissing:memory.relevant-memory.candidates.length,returned:notes.length,
        truncated:notes.length<memory.candidates.length,rows:notes}}:{}),
      related:{matched:selected.matchedRows,returned:related.length,truncated:related.length<selected.matchedRows,rows:related},
      declarations:options.declaration?search?{
        status:'reviewed-static-syntax',category:options.declaration.category,
        scopeResources:search.scopeResources,indexed:search.indexedScopeResources,unindexed:search.unindexedScopeResources,
        matched:search.matchedRows,returned:declarations.length,truncated:declarations.length<search.matchedRows,rows:declarations,
      }:{status:'no-reviewed-indexes',category:options.declaration.category,
        scopeResources:categorySize[options.declaration.category],indexed:0,unindexed:categorySize[options.declaration.category]}: {status:'not-requested'},
    };
    // Encode Markdown/HTML metacharacters, including any reviewed path containing a backtick.
    const json=JSON.stringify(result).replace(/[`<>&]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
    return options.format==='markdown'?'# Reviewed task context\n\nStatic metadata only; verify against current code.\n\n```json\n'+json+'\n```\n':json+'\n';
  };
  const fits=(text:string)=>Buffer.byteLength(text,'utf8')<=options.maxBytes&&countTokens(text)<=options.maxTokens;
  if(!fits(body()))throw new Error('Task brief budget cannot fit mandatory identities, roots and coverage.');
  // Alternate declaration and graph rows, always retaining ranked prefixes. If one
  // stream cannot fit its next whole row, the other can still contribute.
  let graphOpen=true,searchOpen=true,memoryOpen=Boolean(memory);
  while(graphOpen||searchOpen||memoryOpen){
    if(memoryOpen){
      const next=memory?.candidates[notes.length];
      if(!next)memoryOpen=false;
      else{notes.push(next);if(!fits(body())){notes.pop();memoryOpen=false;}}
    }
    if(searchOpen){
      const next=search?.rows[declarations.length];
      if(!next)searchOpen=false;
      else{declarations.push(next);if(!fits(body())){declarations.pop();searchOpen=false;}}
    }
    if(graphOpen){
      const next=selected.rows[related.length];
      if(!next)graphOpen=false;
      else{related.push(next);if(!fits(body())){related.pop();graphOpen=false;}}
    }
  }
  const text=body();
  return {text,bytes:Buffer.byteLength(text,'utf8'),tokens:countTokens(text),tokenMethod:'cl100k_base' as const};
}

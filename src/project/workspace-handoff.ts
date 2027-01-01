import {createHash} from 'node:crypto';
import {z} from 'zod';
import {ResourceId,type ProjectResource} from '../contracts/index.js';
import {QualifiedWorkspaceId,WorkspaceInputs,WorkspaceOutputs,WORKSPACE_CONTRACT_VERSION} from '../contracts/workspace.js';
import {inventoryForSnapshot} from '../source/inventory.js';
import {parseWorkspaceBundle} from './workspace-bundle.js';
import {createWorkspaceInspectorModel,projectRows} from './workspace.js';
import {prerequisiteScope} from './graph.js';
import {createGuardedWorkspaceContext,type WorkspaceFreshnessSelection} from './workspace-freshness.js';
import {MAX_MANIFEST_BYTES} from './manifest.js';

const hash=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const workspace=z.strictObject({id:ResourceId,example:z.boolean()});
const text=(max:number)=>z.string().trim().min(1).max(max)
  .refine(v=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v),'Unsupported note control characters.');
const fields={id:ResourceId,kind:z.enum(['decision','handoff']),title:text(100),summary:text(800),
  rootIds:WorkspaceInputs.get_workspace_task_scope.shape.rootIds};
const Note=z.strictObject(fields);
const Review=z.strictObject({workspaceNotesVersion:z.literal(1),workspace,notes:z.array(Note).min(1).max(16)});
const Reference=z.strictObject({qualifiedId:QualifiedWorkspaceId,digest:hash});
const SavedNote=z.strictObject({...fields,references:z.array(Reference).min(1).max(128)});
const Body=z.strictObject({workspaceHandoffVersion:z.literal(1),workspace,basedOn:z.strictObject({bundleId:hash,workspacePlanId:hash}),
  notes:z.array(SavedNote).min(1).max(16)});
const Artifact=Body.extend({handoffId:hash});
export type ReviewedWorkspaceHandoff=z.output<typeof Artifact>;
const sorted=(ids:Iterable<string>)=>[...new Set(ids)].sort();
const order=<T extends {id:string}>(rows:readonly T[])=>[...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const digest=(value:unknown)=>'sha256:'+createHash('sha256').update(JSON.stringify(value)).digest('hex');
function bounded<T>(value:T):T{
  if(Buffer.byteLength(JSON.stringify(value,null,2),'utf8')+1>MAX_MANIFEST_BYTES)
    throw new Error('Workspace handoff exceeds its bounded artifact limit.');
  return value;
}
function uniqueNotes(notes:readonly {id:string}[]){
  if(new Set(notes.map(n=>n.id)).size!==notes.length)throw new Error('Duplicate workspace note ID.');
}
function sameWorkspace(a:z.output<typeof workspace>,b:z.output<typeof workspace>){
  if(a.id!==b.id||a.example!==b.example)throw new Error('Choose the same reviewed workspace.');
}

/** Make owned validated artifacts before the async local byte guard. A checked
 * inventory is never replaced by caller-owned mutable inputs after the check. */
async function checkedScope(bytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[]){
  const owned=Buffer.from(bytes),parsed=parseWorkspaceBundle(owned);
  const local=selections.map(s=>{
    const module=parsed.selections.find(m=>m.moduleId===s.moduleId);
    if(!module)throw new Error('Unknown reviewed workspace module.');
    return {moduleId:s.moduleId,root:s.root,inventory:inventoryForSnapshot(module.snapshot,s.inventory)};
  });
  const {bundle,report}=await createGuardedWorkspaceContext(owned,local);
  const model=createWorkspaceInspectorModel(bundle.plan,bundle.selections);
  const graph:ProjectResource[]=model.nodes.map(n=>({id:n.id,kind:n.kind,version:'',description:'',dependencies:n.dependencies}));
  const pins=new Map<string,string>();
  for(const {moduleId,snapshot} of bundle.selections){
    const m=snapshot.manifest,files=local.find(s=>s.moduleId===moduleId)!.inventory.files;
    const environment=digest({project:m.project,config:{...m.config,resources:m.config.resources?[...m.config.resources].sort():undefined},policy:m.policy});
    for(const resource of m.resources){
      const id=moduleId+'/'+resource.id;
      const node=model.nodes.find(n=>n.id===id)!;
      const doc=m.documentation.filter(d=>d.id===resource.id).sort((a,b)=>a.language<b.language?-1:a.language>b.language?1:0);
      const selected=order(files.filter(f=>f.resourceId===resource.id)).map(f=>({id:f.id,path:f.path,bytes:f.bytes,digest:f.digest}));
      // Only digest reviewed data; artifact contains no paths or source bytes.
      pins.set(id,digest({environment,resource:{...resource,dependencies:node.dependencies},documentation:doc,files:selected}));
    }
  }
  return {bundle,report,workspace:bundle.plan.workspace,bundleId:bundle.bundleId,workspacePlanId:report.workspacePlanId,graph,pins,
    checkedFiles:report.coverage.checkedFiles};
}
function validateArtifact(raw:unknown){
  const saved=bounded(Artifact.parse(raw));uniqueNotes(saved.notes);
  const {handoffId,...body}=saved;
  if(digest(body)!==handoffId)throw new Error('Workspace handoff identity mismatch.');
  for(const n of saved.notes){
    const refIds=sorted(n.references.map(r=>r.qualifiedId));
    if(refIds.length!==n.references.length||n.rootIds.some(id=>!refIds.includes(id)))throw new Error('Invalid reviewed note reference scope.');
  }
  return saved;
}

/** Capture reviewed note data against complete, freshly checked selected file
 * bytes and each note root's qualified prerequisite closure. Not a signature. */
export async function captureWorkspaceHandoff(bytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[],notes:unknown):Promise<ReviewedWorkspaceHandoff>{
  const input=bounded(Review.parse(notes));uniqueNotes(input.notes);
  const current=await checkedScope(bytes,selections);sameWorkspace(input.workspace,current.workspace);
  const captured=order(input.notes).map(n=>{
    const scope=prerequisiteScope(current.graph,n.rootIds);
    if(!scope.valid||scope.missing.length)throw new Error('Reviewed workspace note has missing or invalid roots.');
    return {...n,rootIds:sorted(n.rootIds),references:scope.present.map(qualifiedId=>({qualifiedId,digest:current.pins.get(qualifiedId)!}))};
  });
  const body=Body.parse({workspaceHandoffVersion:1,workspace:current.workspace,
    basedOn:{bundleId:current.bundleId,workspacePlanId:current.workspacePlanId},notes:captured});
  return bounded(Artifact.parse({...body,handoffId:digest(body)}));
}

/** Recheck current explicit local inputs before trusting the reviewed pins.
 * If the whole byte/graph guard fails, no note prose is returned at all. */
export async function checkWorkspaceHandoff(bytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[],artifact:unknown){
  const {check}=await checkWorkspaceHandoffScope(bytes,selections,artifact);
  return check;
}

/** Internal shared generation: the report and note pins derive from one owned byte check. */
export async function checkWorkspaceHandoffScope(bytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[],artifact:unknown){
  const saved=validateArtifact(artifact);
  const current=await checkedScope(bytes,selections);sameWorkspace(saved.workspace,current.workspace);
  const freshNotes:z.output<typeof Note>[]=[];
  const notes=order(saved.notes).map(n=>{
    const scope=prerequisiteScope(current.graph,n.rootIds),oldIds=sorted(n.references.map(r=>r.qualifiedId));
    const missingResources=sorted([...scope.missing,...oldIds.filter(id=>!current.pins.has(id))]);
    const changedResources=sorted(n.references.filter(r=>current.pins.has(r.qualifiedId)&&current.pins.get(r.qualifiedId)!==r.digest).map(r=>r.qualifiedId));
    const scopeChanged=JSON.stringify(oldIds)!==JSON.stringify(scope.present);
    const status=missingResources.length?'missing' as const:changedResources.length||scopeChanged||!scope.valid?'stale' as const:'fresh' as const;
    if(status==='fresh')freshNotes.push(Note.parse({id:n.id,kind:n.kind,title:n.title,summary:n.summary,rootIds:n.rootIds}));
    return {id:n.id,kind:n.kind,status,rootIds:n.rootIds,coveredResourceIds:scope.present,missingResources,changedResources,scopeChanged};
  });
  const check=bounded({schema:'simcontext-workspace-handoff-check/v1' as const,
    evidence:'reviewed-qualified-prerequisites-and-selected-byte-check' as const,verifiedLive:false as const,atomicWorkspaceCheck:false as const,
    workspace:current.workspace,handoffId:saved.handoffId,basedOn:saved.basedOn,
    current:{bundleId:current.bundleId,workspacePlanId:current.workspacePlanId},checkedFiles:current.checkedFiles,
    allFresh:notes.every(n=>n.status==='fresh'),notes,freshNotes});
  return {check,bundle:current.bundle,report:current.report,graph:current.graph};
}


type CheckedMemoryScope=Awaited<ReturnType<typeof checkWorkspaceHandoffScope>>;
/** Internal shared relevance rule for portable and frozen MCP memory. */
export function selectTaskMemory(current:CheckedMemoryScope,rootIds:readonly string[]){
  const task=prerequisiteScope(current.graph,[...rootIds]);
  if(!task.valid||task.missing.length)throw new Error('Task memory requires valid reviewed roots.');
  const ids=new Set(task.present);
  const relevant=current.check.notes.filter(n=>n.rootIds.every(id=>ids.has(id)));
  const freshIds=new Set(relevant.filter(n=>n.status==='fresh').map(n=>n.id));
  const roots=new Set(rootIds);
  const candidates=current.check.freshNotes.filter(n=>freshIds.has(n.id))
    .sort((a,b)=>Number(b.rootIds.some(id=>roots.has(id)))-Number(a.rootIds.some(id=>roots.has(id)))||(a.id<b.id?-1:a.id>b.id?1:0));
  return {handoffId:current.check.handoffId,relevant:relevant.length,candidates};
}

/** Explicit startup-only memory capture for read-only MCP sessions. Returns a
 * static query closure and the guarded bundle from the same owned byte check.
 * Neither file roots nor stale prose are reachable through the tool. */
export async function createGuardedWorkspaceMemoryContext(bytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[],artifact:unknown){
  const current=await checkWorkspaceHandoffScope(bytes,selections,artifact);
  const {check,bundle}=current;
  const bundleId=bundle.bundleId;
  const memory=(input:unknown)=>{
    const options=WorkspaceInputs.get_workspace_task_memory.parse(input);
    const selected=selectTaskMemory(current,options.rootIds);
    return WorkspaceOutputs.get_workspace_task_memory.parse({
      source:'reviewed-workspace',contractVersion:WORKSPACE_CONTRACT_VERSION,
      evidence:'reviewed-memory-selected-byte-check-at-startup',verifiedLive:false,atomicWorkspaceCheck:false,
      workspace:check.workspace,bundleId,workspacePlanId:check.current.workspacePlanId,handoffId:check.handoffId,
      checkedFiles:check.checkedFiles,rootIds:sorted(options.rootIds),relevantNotes:selected.relevant,
      withheldStaleOrMissing:selected.relevant-selected.candidates.length,...projectRows(selected.candidates,options),
    });
  };
  return {bundle,memory};
}

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Manifest, ResourceId } from '../contracts/index.js';
import type { ProjectManifest } from '../contracts/index.js';
import { Inventory, inventoryForSnapshot, validateCompleteInventory, type SourceInventory } from '../source/inventory.js';
import { prerequisiteScope } from '../project/graph.js';
import { manifestIdentity, MAX_MANIFEST_BYTES, type Snapshot } from '../project/manifest.js';

const hashId = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const revision = z.string().regex(/^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/).transform(v=>v.toLowerCase());
const text = (max:number)=>z.string().trim().min(1).max(max)
  .refine(v=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v),'Control characters are not allowed.');
const noteFields = {
  id: ResourceId,
  kind:z.enum(['decision','handoff']),
  title:text(100),
  summary:text(800),
  resourceIds:z.array(ResourceId).min(1).max(8),
};
const ReviewedNote=z.strictObject(noteFields);
const Review=z.strictObject({
  reviewedNotesVersion:z.literal(1),
  project:z.strictObject({id:ResourceId,example:z.boolean()}),
  sourceRevision:revision.optional(),
  notes:z.array(ReviewedNote).min(1).max(16),
});
const Reference=z.strictObject({resourceId:ResourceId,digest:hashId});
const SavedNote=z.strictObject({...noteFields,references:z.array(Reference).min(1).max(32)});
const Handoff=z.strictObject({
  handoffVersion:z.literal(1),
  project:z.strictObject({id:ResourceId,example:z.boolean()}),
  basedOn:z.strictObject({snapshotId:hashId,sourceRevision:revision.nullable(),environmentDigest:hashId}),
  notes:z.array(SavedNote).min(1).max(16),
  sourceInventory:Inventory.optional(),
});
export type ReviewedHandoff=z.output<typeof Handoff>;
export type HandoffStatus='fresh'|'stale'|'missing'|'unverified';
export type HandoffRevisionStatus='not-recorded'|'unverified'|'same'|'changed';
type SourceStatus='unchanged'|'changed'|'not-covered'|'not-supplied';
interface ScopedSourceEvidence {
  status:SourceStatus;
  baselineResourceIds:string[];
  currentResourceIds:string[];
  changedFileIds:string[];
}
interface FreshNote {id:string;kind:'decision'|'handoff';title:string;summary:string;resourceIds:string[];sourceResourceIds?:string[];}
export interface HandoffReport {
  schema:'simcontext-handoff-check/v1';
  evidence:'reviewed-snapshot-metadata-only'|'reviewed-snapshot-and-source-inventory';
  sourceEvidence?:{baselineInventoryId:string;currentInventoryId:string|null;verified:false};
  project:{id:string,example:boolean};
  basedOn:string;
  currentSnapshot:string;
  snapshotChanged:boolean;
  environmentChanged:boolean;
  revision:{recorded:string|null,current:string|null,status:HandoffRevisionStatus,verified:false};
  allFresh:boolean;
  notes:{id:string,kind:'decision'|'handoff',status:HandoffStatus,reviewedResourceIds:string[],coveredResourceIds:string[],missingResources:string[],changedResources:string[],scopeChanged:boolean,scopeValid:boolean,source?:ScopedSourceEvidence}[];
  freshNotes:FreshNote[];
}

const uniqueSorted = (values:readonly string[])=>[...new Set(values)].sort();
const digest = (value:unknown)=>'sha256:'+createHash('sha256').update(JSON.stringify(value)).digest('hex');
function checkedSnapshot(snapshot:Snapshot):ProjectManifest {
  const data=Manifest.parse(snapshot.manifest);
  if (manifestIdentity(data)!==snapshot.snapshotId) throw new Error('Snapshot identity mismatch.');
  return data;
}
function assertUniqueNotes<T extends {id:string,resourceIds:string[]}>(notes:readonly T[]):void {
  if(new Set(notes.map(n=>n.id)).size!==notes.length || notes.some(n=>new Set(n.resourceIds).size!==n.resourceIds.length))
    throw new Error('Duplicate note ID or reviewed resource ID.');
}
function environmentFingerprint(m:ProjectManifest):string {
  return digest({
    sdkVersion:m.project.sdkVersion,
    config:{...m.config,resources:m.config.resources===undefined?undefined:[...m.config.resources].sort()},
    policy:m.policy,
  });
}
function resourceFingerprint(m:ProjectManifest, id:string):string|undefined {
  const resource=m.resources.find(r=>r.id===id);
  if(!resource) return undefined;
  const docs=m.documentation.filter(d=>d.id===id).sort((a,b)=>a.language<b.language?-1:a.language>b.language?1:0);
  return digest({resource:{...resource,dependencies:[...resource.dependencies].sort()},documentation:docs});
}
/** Parse bounded, selected JSON only; the following capture/check functions validate shape. */
export function parseHandoffJson(bytes:Uint8Array):unknown{
  if(bytes.length===0 || bytes.length>MAX_MANIFEST_BYTES) throw new Error('Handoff JSON must be bounded.');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}

/** Bind reviewed notes to selected resources, their prerequisite closure, matching docs and declared source marker. */
export function captureHandoff(snapshot:Snapshot,reviewed:unknown,sourceInventory?:unknown):ReviewedHandoff{
  const manifest=checkedSnapshot(snapshot), input=Review.parse(reviewed);
  if(input.project.id!==manifest.project.id || input.project.example!==manifest.project.example)
    throw new Error('Choose notes for the same project and example status.');
  assertUniqueNotes(input.notes);
  const inventory=sourceInventory===undefined?undefined:inventoryForSnapshot(snapshot,sourceInventory);
  const notes=input.notes.map(note=>{
    const covered=prerequisiteScope(manifest.resources,note.resourceIds);
    if(!covered.valid || covered.missing.length) throw new Error('The reviewed resource scope is incomplete or invalid.');
    return {...note,resourceIds:uniqueSorted(note.resourceIds),references:covered.present.map(id=>({resourceId:id,digest:resourceFingerprint(manifest,id)!}))};
  }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  return Handoff.parse({
    handoffVersion:1,project:{id:manifest.project.id,example:manifest.project.example},
    basedOn:{snapshotId:snapshot.snapshotId,sourceRevision:input.sourceRevision??null,environmentDigest:environmentFingerprint(manifest)},
    notes,...(inventory?{sourceInventory:inventory}:{}),
  });
}

/** Compare reviewed file identities, mapped resource, relative path and actual selected byte fingerprints.
 * Include both old/new closure intersections to account for additions, removals and remapping. */
function compareScopedSource(baseline:SourceInventory,current:SourceInventory|undefined,oldIds:string[],newIds:string[]):ScopedSourceEvidence {
  const left=baseline.files.filter(f=>oldIds.includes(f.resourceId)),right=(current?.files??[]).filter(f=>newIds.includes(f.resourceId));
  const baselineResourceIds=uniqueSorted(left.map(f=>f.resourceId)),currentResourceIds=uniqueSorted(right.map(f=>f.resourceId));
  if(!current) return {status:'not-supplied',baselineResourceIds,currentResourceIds,changedFileIds:[]};
  const l=new Map(left.map(f=>[f.id,f])),r=new Map(right.map(f=>[f.id,f]));
  const changedFileIds=uniqueSorted([...l.keys(),...r.keys()].filter(id=>{
    const a=l.get(id),b=r.get(id);
    return !a||!b||a.resourceId!==b.resourceId||a.path!==b.path||a.digest!==b.digest||a.bytes!==b.bytes;
  }));
  return {status:changedFileIds.length?'changed':!left.length?'not-covered':'unchanged',baselineResourceIds,currentResourceIds,changedFileIds};
}

/** Compare only explicitly provided metadata and optional precomputed source inventory artifacts. Source revision is a caller-declared marker, not a Git verification. */
export function checkHandoff(snapshot:Snapshot,reviewedHandoff:unknown,currentRevision?:string,currentSourceInventory?:unknown,
  options:{completeSourceScope?:boolean}={}):HandoffReport {
  const manifest=checkedSnapshot(snapshot), saved=Handoff.parse(reviewedHandoff);
  assertUniqueNotes(saved.notes);
  if(saved.project.id!==manifest.project.id || saved.project.example!==manifest.project.example)
    throw new Error('Choose handoff notes for the same project and example status.');
  const baseline=saved.sourceInventory===undefined?undefined:validateCompleteInventory(saved.sourceInventory);
  if(baseline&&(baseline.project.id!==saved.project.id||baseline.project.example!==saved.project.example||baseline.snapshotId!==saved.basedOn.snapshotId))
    throw new Error('Embedded inventory does not match the reviewed handoff.');
  if(baseline?.snapshotId===snapshot.snapshotId) inventoryForSnapshot(snapshot,baseline);
  if(currentSourceInventory!==undefined&&!baseline) throw new Error('Current inventory requires a source-bound handoff.');
  const currentInventory=currentSourceInventory===undefined?undefined:inventoryForSnapshot(snapshot,currentSourceInventory);
  // A selected Godot project file is global configuration, not a semantic
  // dependency of whichever resource owns its inventory bookkeeping row.
  const globalConfigurationChanged=options.completeSourceScope===true&&['project.godot'].some(path=>{
    const old=baseline?.files.find(f=>f.path===path),now=currentInventory?.files.find(f=>f.path===path);
    return !!(old||now)&&(!old||!now||old.bytes!==now.bytes||old.digest!==now.digest);
  });
  const current=currentRevision===undefined?null:revision.parse(currentRevision);
  const recorded=saved.basedOn.sourceRevision;
  const revisionStatus:HandoffRevisionStatus = recorded===null?'not-recorded':current===null?'unverified':recorded===current?'same':'changed';
  const environmentChanged=saved.basedOn.environmentDigest!==environmentFingerprint(manifest)||globalConfigurationChanged;
  const freshNotes:FreshNote[]=[];
  const notes=[...saved.notes].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(note=>{
    const oldIds=uniqueSorted(note.references.map(r=>r.resourceId));
    if(oldIds.length!==note.references.length || note.resourceIds.some(id=>!oldIds.includes(id))) throw new Error('Invalid captured resource references.');
    const covered=prerequisiteScope(manifest.resources,note.resourceIds);
    const missing=uniqueSorted([...covered.missing,...oldIds.filter(id=>!manifest.resources.some(r=>r.id===id))]);
    const changed=uniqueSorted(note.references.filter(r=>{
      const currentDigest=resourceFingerprint(manifest,r.resourceId);
      return currentDigest!==undefined && currentDigest!==r.digest;
    }).map(r=>r.resourceId));
    const scopeChanged=JSON.stringify(oldIds)!==JSON.stringify(covered.present);
    const source=baseline?compareScopedSource(baseline,currentInventory,oldIds,covered.present):undefined;
    // In the guarded mode every prerequisite must have a matching file
    // footprint in BOTH revisions. A partly covered scope is not fresh.
    const fullCoverage=options.completeSourceScope!==true||!!source&&oldIds.every(id=>baseline?.files.some(f=>f.resourceId===id&&f.path!=='project.godot'))&&
      covered.present.every(id=>currentInventory?.files.some(f=>f.resourceId===id&&f.path!=='project.godot'));
    const status:HandoffStatus = missing.length?'missing':changed.length||scopeChanged||!covered.valid||environmentChanged||revisionStatus==='changed'||source?.status==='changed'?'stale':revisionStatus==='unverified'||!fullCoverage||(source&&source.status!=='unchanged')?'unverified':'fresh';
    if(status==='fresh') freshNotes.push({id:note.id,kind:note.kind,title:note.title,summary:note.summary,resourceIds:uniqueSorted(note.resourceIds),...(source?{sourceResourceIds:source.currentResourceIds}:{})});
    return {id:note.id,kind:note.kind,status,reviewedResourceIds:uniqueSorted(note.resourceIds),coveredResourceIds:covered.present,missingResources:missing,changedResources:changed,scopeChanged,scopeValid:covered.valid,...(source?{source}:{})};
  });
  return {
    schema:'simcontext-handoff-check/v1' as const,
    evidence:baseline?'reviewed-snapshot-and-source-inventory':'reviewed-snapshot-metadata-only',
    ...(baseline?{sourceEvidence:{baselineInventoryId:baseline.inventoryId,currentInventoryId:currentInventory?.inventoryId??null,verified:false as const}}:{}),
    project:saved.project, basedOn:saved.basedOn.snapshotId,currentSnapshot:snapshot.snapshotId,
    snapshotChanged:saved.basedOn.snapshotId!==snapshot.snapshotId,
    environmentChanged,
    revision:{recorded,current,status:revisionStatus,verified:false as const},
    allFresh:notes.every(n=>n.status==='fresh'),
    notes,freshNotes, // withheld stale/unverified prose; returned summaries remain untrusted data
  };
}

import { createHash } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { join, resolve, parse as parsePath } from 'node:path';
import { z } from 'zod';
import { Manifest, ResourceId, ReviewedRelativePath } from '../contracts/index.js';
import { manifestIdentity, MAX_MANIFEST_BYTES, type Snapshot } from '../project/manifest.js';

const MAX_FILES=64, MAX_FILE_BYTES=1024*1024, MAX_TOTAL_BYTES=8*1024*1024;
const hashId=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const Project=z.strictObject({id:ResourceId,example:z.boolean()});
const FileChoice=z.strictObject({id:ResourceId,resourceId:ResourceId,path:ReviewedRelativePath});
const Reviewed=z.strictObject({
  sourceFilesVersion:z.literal(1),project:Project,snapshotId:hashId.optional(),
  files:z.array(FileChoice).min(1).max(MAX_FILES),
});
const FileEntry=z.discriminatedUnion('state',[
  FileChoice.extend({state:z.literal('present'),bytes:z.number().int().min(0).max(MAX_FILE_BYTES),digest:hashId}),
  FileChoice.extend({state:z.literal('missing'),bytes:z.null(),digest:z.null()}),
]);
const Body=z.strictObject({
  inventoryVersion:z.literal(1),project:Project,snapshotId:hashId,complete:z.boolean(),
  files:z.array(FileEntry).min(1).max(MAX_FILES),
});
export const Inventory=Body.extend({inventoryId:hashId});
type Choice=z.output<typeof FileChoice>;
type Entry=z.output<typeof FileEntry>;
export type SourceInventory=z.output<typeof Inventory>;
const order=<T extends {id:string}>(items:readonly T[])=>[...items].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const digest=(value:unknown)=>'sha256:'+createHash('sha256').update(JSON.stringify(value)).digest('hex');

function uniqueFiles(files:readonly Choice[]):void{
  if(new Set(files.map(f=>f.id)).size!==files.length ||
    new Set(files.map(f=>f.path.normalize('NFC').toLowerCase())).size!==files.length)
    throw new Error('Duplicate reviewed file ID or path alias.');
}
function inventoryIdentity(body:z.output<typeof Body>):string{
  return digest({...body,files:order(body.files)});
}
export function validateCompleteInventory(raw:unknown):SourceInventory{
  const saved=Inventory.parse(raw);
  uniqueFiles(saved.files);
  const {inventoryId,...body}=saved;
  if(!saved.complete||saved.files.some(f=>f.state!=='present')||
    saved.files.reduce((sum,f)=>sum+(f.bytes??0),0)>MAX_TOTAL_BYTES||
    inventoryIdentity(body)!==inventoryId) throw new Error('Incomplete or invalid baseline inventory.');
  return saved;
}
function projectFor(snapshot:Snapshot){
  const manifest=Manifest.parse(snapshot.manifest);
  if(manifestIdentity(manifest)!==snapshot.snapshotId) throw new Error('Snapshot identity mismatch.');
  return manifest;
}

/** Validate a previously captured artifact against the exact selected metadata snapshot; no source reads. */
export function inventoryForSnapshot(snapshot:Snapshot,raw:unknown):SourceInventory{
  const manifest=projectFor(snapshot), inventory=validateCompleteInventory(raw);
  const ids=new Set(manifest.resources.map(r=>r.id));
  if(inventory.project.id!==manifest.project.id||inventory.project.example!==manifest.project.example||
    inventory.snapshotId!==snapshot.snapshotId||inventory.files.some(f=>!ids.has(f.resourceId)))
    throw new Error('Source inventory must match the selected project, snapshot and resource IDs.');
  return inventory;
}

/** Only used with an explicitly reviewed, stable, local directory. */
type CheckedPath={path:string,stat:BigIntStats};
type Probe={chain:CheckedPath[],missingAt:number|null,file?:CheckedPath};
class InventoryFailure extends Error {}
function fail(stage:string):never { throw new InventoryFailure('Reviewed source inventory: '+stage+'.'); }
const statFields=['dev','ino','mode','nlink','size','mtimeNs','ctimeNs'] as const;
function statDifferences(a:BigIntStats,b:BigIntStats):string[]{
  return statFields.filter(field=>a[field]!==b[field]);
}
function sameStat(a:BigIntStats,b:BigIntStats):boolean{return statDifferences(a,b).length===0;}
async function validateRoot(rootPath:string):Promise<CheckedPath>{
  if(typeof rootPath!=='string'||!rootPath.trim()) throw new Error('Choose an explicit local root.');
  const path=resolve(rootPath);
  if(path===parsePath(path).root) throw new Error('Choose a project directory, not a filesystem root.');
  const stat=await lstat(path,{bigint:true}).catch(()=>fail('root-inspection-failed'));
  if(!stat.isDirectory()||stat.isSymbolicLink()) fail('root-not-regular-directory');
  if(await realpath(path).catch(()=>fail('root-canonical-check-failed'))!==path) fail('root-not-canonical');
  return {path,stat};
}
async function verifyRoot(root:CheckedPath):Promise<void>{
  const current=await validateRoot(root.path);
  if(!sameStat(root.stat,current.stat)) fail('root-stat-changed: '+statDifferences(root.stat,current.stat).join(','));
}
async function probe(root:CheckedPath,choice:Choice):Promise<Probe>{
  const chain:CheckedPath[]=[];
  const parts=choice.path.split('/');
  let path=root.path;
  for(let i=0;i<parts.length;i++){
    path=join(path,parts[i]!);
    let stat:BigIntStats;
    try {stat=await lstat(path,{bigint:true});}
    catch(error){
      if((error as NodeJS.ErrnoException).code==='ENOENT') return {chain,missingAt:i};
      fail('path-inspection-failed');
    }
    const last=i===parts.length-1;
    if(stat.isSymbolicLink()) fail('path-symbolic-link');
    if(last?(!stat.isFile()||stat.nlink!==1n):!stat.isDirectory()) fail('path-not-regular-or-hardlinked');
    if(await realpath(path).catch(()=>fail('path-canonical-check-failed'))!==path) fail('path-not-canonical');
    chain.push({path,stat});
  }
  return {chain,missingAt:null,file:chain.at(-1)!};
}
function sameProbe(a:Probe,b:Probe):boolean {
  return a.missingAt===b.missingAt&&a.chain.length===b.chain.length&&a.chain.every((c,i)=>c.path===b.chain[i]!.path&&sameStat(c.stat,b.chain[i]!.stat));
}
async function hashFile(file:CheckedPath,remaining:number,keepBytes:boolean):Promise<{bytes:number,digest:string,content?:Buffer}>{
  if(file.stat.size>BigInt(MAX_FILE_BYTES)||file.stat.size>BigInt(remaining)) fail('file-byte-limit');
  const bytes=Number(file.stat.size);
  const handle=await open(file.path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0)).catch(()=>fail('file-open-failed'));
  try{
    const before=await handle.stat({bigint:true}).catch(()=>fail('file-descriptor-inspection-failed'));
    if(!before.isFile()) fail('descriptor-not-regular-file');
    if(!sameStat(file.stat,before)) fail('file-stat-before-different: '+statDifferences(file.stat,before).join(','));
    const hash=createHash('sha256'), buffer=Buffer.alloc(Math.min(65536,Math.max(bytes,1)));
    const content=keepBytes?Buffer.alloc(bytes):undefined;
    let offset=0;
    while(offset<bytes){
      const {bytesRead}=await handle.read(buffer,0,Math.min(buffer.length,bytes-offset),offset);
      if(!bytesRead) fail('file-premature-end');
      hash.update(buffer.subarray(0,bytesRead));if(content) buffer.copy(content,offset,0,bytesRead);offset+=bytesRead;
    }
    const extra=await handle.read(buffer,0,1,offset);
    const after=await handle.stat({bigint:true});
    if(extra.bytesRead!==0) fail('file-extra-bytes');
    if(!sameStat(before,after)) fail('file-stat-after-different: '+statDifferences(before,after).join(','));
    return {bytes,digest:'sha256:'+hash.digest('hex'),...(content?{content}:{})};
  }finally{await handle.close();}
}
async function collect(snapshot:Snapshot,rootPath:string,reviewedFiles:unknown,visit?:(choice:Choice,content:Buffer,digest:string)=>void,shouldInspect?:(choice:Choice)=>boolean):Promise<SourceInventory>{
  const manifest=projectFor(snapshot), selection=Reviewed.parse(reviewedFiles);
  if(selection.project.id!==manifest.project.id||selection.project.example!==manifest.project.example||
    (selection.snapshotId!==undefined&&selection.snapshotId!==snapshot.snapshotId)) throw new Error('Wrong project or snapshot.');
  uniqueFiles(selection.files);
  const resourceIds=new Set(manifest.resources.map(r=>r.id));
  if(selection.files.some(f=>!resourceIds.has(f.resourceId))) throw new Error('Use reviewed manifest resource IDs.');
  const root=await validateRoot(rootPath);
  const entries:Entry[]=[], before:{choice:Choice,probe:Probe}[]=[];
  let total=0;
  for(const choice of order(selection.files)){
    await verifyRoot(root);
    const first=await probe(root,choice);
    before.push({choice,probe:first});
    if(first.file){
      const {bytes,digest,content}=await hashFile(first.file,MAX_TOTAL_BYTES-total,visit!==undefined&&(shouldInspect?.(choice)??true));
      total+=bytes;entries.push({...choice,state:'present',bytes,digest});
      if(visit&&content) visit(choice,content,digest);
    }else entries.push({...choice,state:'missing',bytes:null,digest:null});
    if(!sameProbe(first,await probe(root,choice))) fail('file-path-changed');
    await verifyRoot(root);
  }
  // A second explicit-list pass rejects changes observed before the inventory completes.
  for(const item of before) if(!sameProbe(item.probe,await probe(root,item.choice))) fail('file-final-path-changed');
  await verifyRoot(root);
  const body=Body.parse({inventoryVersion:1,project:selection.project,snapshotId:snapshot.snapshotId,
    complete:entries.every(e=>e.state==='present'),files:entries});
  return {...body,inventoryId:inventoryIdentity(body)};
}
/** Internal local parser bridge: reuse the same exact bytes and path/stat checks as inventory capture.
 * Caller supplies only an already reviewed complete artifact; reject any drift before returning results.
 * Do not expose this callback as an MCP or package entry point. */
export async function inspectReviewedInventory(snapshot:Snapshot,root:string,raw:unknown,
  visit:(choice:Choice,content:Buffer)=>void,shouldInspect?:(choice:Choice)=>boolean):Promise<SourceInventory>{
  const expected=inventoryForSnapshot(snapshot,raw);
  const choices=expected.files.map(({id,resourceId,path})=>({id,resourceId,path}));
  const byId=new Map(expected.files.map(file=>[file.id,file]));
  const actual=await collect(snapshot,root,{sourceFilesVersion:1,project:expected.project,snapshotId:expected.snapshotId,files:choices},(choice,content,digest)=>{
    const old=byId.get(choice.id)!;
    if(old.digest!==digest||old.bytes!==content.length) throw new Error('Selected source does not match its reviewed inventory.');
    visit(choice,content);
  },shouldInspect);
  if(!actual.complete||actual.inventoryId!==expected.inventoryId) throw new Error('Selected source does not match its reviewed inventory.');
  return actual;
}
/** Internal adapter path: inspect only the selected subset of already bounded
 * fingerprinted files. Missing entries are retained, not hidden by the callback. */
export async function captureInspectedReviewedInventory(snapshot:Snapshot,root:string,selection:unknown,
  shouldInspect:(choice:Choice)=>boolean,visit:(choice:Choice,content:Buffer)=>void):Promise<SourceInventory>{
  try{return await collect(snapshot,root,selection,(choice,content)=>visit(choice,content),shouldInspect);}
  catch(error){if(error instanceof InventoryFailure)throw error;throw new Error('Cannot inspect bounded reviewed inventory.');}
}
export function parseSourceInventoryJson(bytes:Uint8Array):unknown{
  if(bytes.length===0||bytes.length>MAX_MANIFEST_BYTES) throw new Error('Source inventory inputs must be bounded JSON.');
  try {return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
  catch {throw new Error('Invalid source inventory JSON.');}
}
/** Explicit local reads only; errors do not expose absolute paths or source content. */
export async function captureSourceInventory(snapshot:Snapshot,root:string,reviewedFiles:unknown):Promise<SourceInventory>{
  try{return await collect(snapshot,root,reviewedFiles);}
  catch(error){if(error instanceof InventoryFailure) throw error; throw new Error('Cannot capture reviewed source inventory: check project, canonical root, relative regular files, stability and limits.');}
}
export async function checkSourceInventory(snapshot:Snapshot,root:string,reviewedFiles:unknown,baseline:unknown){
  try{
    const saved=validateCompleteInventory(baseline),manifest=projectFor(snapshot);
    if(saved.project.id!==manifest.project.id||saved.project.example!==manifest.project.example) throw new Error('Wrong project.');
    const current=await collect(snapshot,root,reviewedFiles);
    const left=new Map(saved.files.map(f=>[f.id,f])),right=new Map(current.files.map(f=>[f.id,f]));
    const ids=[...new Set([...left.keys(),...right.keys()])].sort();
    const files=ids.map(id=>{
      const before=left.get(id)??null,after=right.get(id)??null;
      const fields:string[]=[];
      if(before&&after){
        if(before.path!==after.path) fields.push('path');
        if(before.resourceId!==after.resourceId) fields.push('resourceId');
        if(after.state==='present'&&(before.digest!==after.digest||before.bytes!==after.bytes)) fields.push('content');
      }
      const status=!after?'removed':after.state==='missing'?'missing':!before?'added':
        fields.includes('path')?(fields.length===1?'moved':'moved-and-changed'):fields.length?'changed':'unchanged';
      return {id,status,changedFields:fields,before,after};
    });
    const affectedResourceIds=[...new Set(files.filter(f=>f.status!=='unchanged').flatMap(f=>
      [f.before?.resourceId,f.after?.resourceId].filter((id):id is string=>id!==undefined)))].sort();
    return {
      schema:'simcontext-source-inventory-check/v1' as const,evidence:'reviewed-local-source-byte-fingerprints' as const,
      project:saved.project,baselineInventoryId:saved.inventoryId,currentInventoryId:current.inventoryId,
      baselineSnapshotId:saved.snapshotId,currentSnapshotId:current.snapshotId,
      metadataSnapshotChanged:saved.snapshotId!==current.snapshotId,currentComplete:current.complete,
      allUnchanged:current.complete&&files.every(f=>f.status==='unchanged'),affectedResourceIds,files,
    };
  }catch(error){if(error instanceof InventoryFailure) throw error; throw new Error('Cannot check reviewed source inventory: use a complete valid same-project baseline and canonical bounded reviewed files.');}
}
export type SourceInventoryCheck=Awaited<ReturnType<typeof checkSourceInventory>>;

import { open, lstat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { Manifest } from '../contracts/index.js';
import type { ProjectManifest } from '../contracts/index.js';

export const MAX_MANIFEST_BYTES = 256 * 1024;
export const MAX_WORKSPACE_BUNDLE_BYTES = 2 * 1024 * 1024;
export type Snapshot = {manifest:ProjectManifest;snapshotId:string};
export function manifestIdentity(manifest:ProjectManifest) {return 'sha256:'+createHash('sha256').update(JSON.stringify(Manifest.parse(manifest))).digest('hex');}
export function parseManifest(bytes:Uint8Array):Snapshot {
  if(bytes.length===0 || bytes.length>MAX_MANIFEST_BYTES) throw new Error('Manifest size is not supported.');
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const result=Manifest.safeParse(JSON.parse(text));
  if(!result.success) throw new Error('Manifest does not match schema v1.');
  return {manifest:result.data,snapshotId:manifestIdentity(result.data)};
}
/** Only the startup-selected JSON export is read. No discovery, globs or tool-selected paths. */
export async function readExplicitJson(file:string,maxBytes=MAX_MANIFEST_BYTES):Promise<Uint8Array> {
  if(maxBytes!==MAX_MANIFEST_BYTES&&maxBytes!==MAX_WORKSPACE_BUNDLE_BYTES)throw new Error('Unsupported JSON input limit.');
  const chosen=resolve(file);
  if(!chosen.toLowerCase().endsWith('.json')) throw new Error('Select a JSON context export.');
  const prior=await lstat(chosen);
  if(!prior.isFile()||prior.isSymbolicLink()||prior.size>maxBytes) throw new Error('Select a bounded regular JSON file.');
  const fh=await open(chosen,constants.O_RDONLY | (constants.O_NOFOLLOW??0));
  try {
    const before=await fh.stat();
    if(!before.isFile()||before.dev!==prior.dev||before.ino!==prior.ino||before.size>maxBytes) throw new Error('Selected file changed.');
    // Bound the read instead of trusting the size of a file that could grow concurrently.
    const buf=Buffer.alloc(maxBytes+1);
    let offset=0;
    while(offset<buf.length) {const {bytesRead}=await fh.read(buf,offset,buf.length-offset,offset);if(!bytesRead) break;offset+=bytesRead;}
    const after=await fh.stat();
    if(offset>maxBytes||after.size!==before.size||after.mtimeMs!==before.mtimeMs||offset!==before.size) throw new Error('Selected file changed or exceeds the limit.');
    return buf.subarray(0,offset);
  } finally {await fh.close();}
}

export async function loadManifest(file:string):Promise<Snapshot> { return parseManifest(await readExplicitJson(file)); }

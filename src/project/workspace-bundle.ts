import {createHash} from 'node:crypto';
import {z} from 'zod';
import {ResourceId} from '../contracts/index.js';
import {parseManifest,readExplicitJson,MAX_MANIFEST_BYTES,MAX_WORKSPACE_BUNDLE_BYTES} from './manifest.js';
import {checkWorkspacePlan,createWorkspaceView,parseWorkspacePlanJson,type WorkspaceSelection,type WorkspaceNavigationSelection} from './workspace.js';

export {MAX_WORKSPACE_BUNDLE_BYTES} from './manifest.js';
const Body=z.strictObject({
  bundleVersion:z.literal(1),
  plan:z.unknown(),
  modules:z.array(z.strictObject({moduleId:ResourceId,manifest:z.unknown()})).min(2).max(8),
  navigation:z.array(z.strictObject({moduleId:ResourceId,inventory:z.unknown(),index:z.unknown()})).max(8),
});
const Bundle=Body.extend({bundleId:z.string().regex(/^sha256:[a-f0-9]{64}$/)});
type Body=z.output<typeof Body>;
export type ReviewedWorkspaceBundle=z.output<typeof Bundle>;
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const sortModules=<T extends {moduleId:string}>(items:readonly T[])=>[...items].sort((a,b)=>compare(a.moduleId,b.moduleId));
// Object representation order is not semantic; array ordering within the reviewed artifacts is retained.
function canonical(value:unknown):string{
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value!==null&&typeof value==='object'){
    return '{'+Object.keys(value).sort(compare).map(key=>JSON.stringify(key)+':'+canonical((value as Record<string,unknown>)[key])).join(',')+'}';
  }
  const json=JSON.stringify(value);
  if(json===undefined)throw new Error('Expected reviewed JSON data.');
  return json;
}
function artifactBytes(value:unknown){
  const bytes=Buffer.from(JSON.stringify(value),'utf8');
  if(bytes.length>MAX_MANIFEST_BYTES)throw new Error('Individual artifact exceeds its byte limit.');
  return bytes;
}
const identity=(body:Body)=>'sha256:'+createHash('sha256').update(canonical(body)).digest('hex');
function validated(body:Body){
  const plan=parseWorkspacePlanJson(artifactBytes(body.plan));
  const selections=body.modules.map(({moduleId,manifest})=>({moduleId,snapshot:parseManifest(artifactBytes(manifest))}));
  const navigation=body.navigation.map(({moduleId,inventory,index})=>({
    moduleId,inventory:JSON.parse(artifactBytes(inventory).toString('utf8')),index:JSON.parse(artifactBytes(index).toString('utf8')),
  }));
  checkWorkspacePlan(plan,selections);
  const view=createWorkspaceView(plan,selections,navigation);
  return {plan,selections,navigation,view};
}
function bounded(bytes:Uint8Array){
  if(!bytes.length||bytes.length>MAX_WORKSPACE_BUNDLE_BYTES)throw new Error('Workspace bundle exceeds its byte limit.');
}
function createBody(plan:unknown,selections:readonly WorkspaceSelection[],navigation:readonly WorkspaceNavigationSelection[]){
  // Verify original snapshot identities before serializing the manifests.
  checkWorkspacePlan(plan,selections);
  return Body.parse({bundleVersion:1,plan:parseWorkspacePlanJson(artifactBytes(plan)),
    modules:sortModules(selections.map(({moduleId,snapshot})=>({moduleId,manifest:snapshot.manifest}))),
    navigation:sortModules(navigation)});
}
/** Produce a portable snapshot of explicitly reviewed artifacts, not source files or launch paths. */
export function serializeWorkspaceBundle(plan:unknown,selections:readonly WorkspaceSelection[],navigation:readonly WorkspaceNavigationSelection[]=[]):string{
  const body=createBody(plan,selections,navigation);
  validated(body);
  const output=JSON.stringify({...body,bundleId:identity(body)},null,2)+'\n';
  bounded(Buffer.from(output,'utf8'));
  return output;
}
/** Validate integrity and existing artifact bindings; never read referenced files or prove live freshness. */
export function parseWorkspaceBundle(bytes:Uint8Array){
  try{
    bounded(bytes);
    const parsed=Bundle.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
    const {bundleId,...raw}=parsed;
    const body={...raw,modules:sortModules(raw.modules),navigation:sortModules(raw.navigation)};
    const result=validated(body);
    if(identity(body)!==bundleId)throw new Error('Bundle identity mismatch.');
    return {...result,bundleId,verifiedLive:false as const};
  }catch{throw new Error('Invalid reviewed workspace bundle.');}
}
export function loadWorkspaceBundle(file:string){
  return readExplicitJson(file,MAX_WORKSPACE_BUNDLE_BYTES).then(parseWorkspaceBundle);
}

import {createHash} from 'node:crypto';
import {z} from 'zod';
import {ConfigPolicy,Documentation,Manifest,ResourceId,type ProjectResource} from '../../contracts/index.js';
import {MAX_MANIFEST_BYTES,readExplicitJson} from '../../project/manifest.js';

// Deliberately narrow portable long package names, not object paths, filenames
// or arbitrary input to the Unreal Editor. No files are opened from these IDs.
const packageName=z.string().min(4).max(150).regex(/^\/[A-Za-z0-9_]+(?:\/[A-Za-z0-9_]+)+$/);
const gamePackage=packageName.refine(p=>p.toLowerCase().startsWith('/game/'),'Select reviewed /Game packages only.');
const type=z.enum(['map','blueprint','data','material','asset']);
const asset=z.strictObject({packageName:gamePackage,type,hardPackageReferences:z.array(packageName).max(10),softPackageReferences:z.array(packageName).max(32)});
const doc=Documentation.omit({id:true}).extend({packageName:gamePackage});
const key=(name:string)=>name.toLowerCase();
// Long package name identity is intentionally not a GUID and changes on rename.
export const unrealPackageResourceId=(name:string)=>'unreal-'+createHash('sha256').update(key(packageName.parse(name))).digest('hex').slice(0,40);
const Export=z.strictObject({
  unrealExportVersion:z.literal(1),engineVersion:z.string().regex(/^5\.\d{1,2}\.\d{1,3}$/),
  project:Manifest.shape.project,packages:z.array(asset).min(1).max(32),documentation:z.array(doc).max(64),
  config:z.strictObject({name:z.string().max(64),tickRate:z.number().int(),maxPlayers:z.number().int()}),policy:ConfigPolicy,
}).superRefine((v,ctx)=>{
  const names=new Set<string>(),ids=new Set<string>();
  for(const [i,p] of v.packages.entries()){
    const identity=key(p.packageName),id=unrealPackageResourceId(p.packageName);
    if(names.has(identity)||ids.has(id))ctx.addIssue({code:'custom',path:['packages',i],message:'Duplicate package identity.'});
    names.add(identity);ids.add(id);
    for(const refs of [p.hardPackageReferences,p.softPackageReferences]){
      if(new Set(refs.map(key)).size!==refs.length)ctx.addIssue({code:'custom',path:['packages',i],message:'Duplicate case-insensitive package reference.'});
    }
  }
  if(v.documentation.some(d=>!names.has(key(d.packageName))))ctx.addIssue({code:'custom',path:['documentation'],message:'Document only reviewed packages.'});
});
const classify=(name:string,selected:ReadonlySet<string>)=>selected.has(key(name))?'selected' as const:key(name).startsWith('/game/')?'omitted-game-package' as const:'outside-game-scope' as const;
const byType:Record<z.output<typeof type>,ProjectResource['kind']>={map:'asset',blueprint:'asset',data:'configuration',material:'asset',asset:'asset'};

export function parseUnrealReviewedMetadata(bytes:Uint8Array){
  if(bytes.length===0||bytes.length>MAX_MANIFEST_BYTES)throw new Error('Unreal reviewed metadata size is not supported.');
  return Export.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
}
export function parseUnrealExport(bytes:Uint8Array){
  const input=parseUnrealReviewedMetadata(bytes);
  const selected=new Set(input.packages.map(p=>key(p.packageName)));
  const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
  const resources=input.packages.map(p=>({
    id:unrealPackageResourceId(p.packageName),kind:byType[p.type],version:'metadata-only',
    description:`Unreal ${p.type}: ${p.packageName}`,
    // Only hard /Game package relationships are part of the selected graph.
    // Omitted hard /Game packages remain unresolved; soft and external references are tracked separately.
    dependencies:p.hardPackageReferences.filter(r=>classify(r,selected)!=='outside-game-scope').map(unrealPackageResourceId).sort(),
  })).sort((a,b)=>order(a.id,b.id));
  const documentation=input.documentation.map(({packageName,...d})=>({id:unrealPackageResourceId(packageName),...d})).sort((a,b)=>order(a.id+':'+a.language,b.id+':'+b.language));
  const manifest=Manifest.parse({manifestVersion:1,project:input.project,resources,documentation,
    config:{...input.config,resources:resources.map(p=>p.id)},policy:input.policy});
  const references=input.packages.flatMap(p=>[
    ...p.hardPackageReferences.map(target=>({source:p.packageName,target,kind:'hard-package' as const,status:classify(target,selected)})),
    ...p.softPackageReferences.map(target=>({source:p.packageName,target,kind:'soft-package' as const,status:classify(target,selected)})),
  ]).sort((a,b)=>order(a.source+'\0'+a.kind+'\0'+a.target,b.source+'\0'+b.kind+'\0'+b.target));
  return {manifest,evidence:{schema:'simcontext-unreal-reviewed-packages/v1' as const,
    source:'owner-reviewed-package-metadata' as const,declaredEngineVersion:input.engineVersion,verifiedEditor:false as const,verifiedLive:false as const,
    completeEngineGraph:false as const,identity:'case-insensitive-long-package-name' as const,
    selectedPackages:input.packages.length,hardGraphScope:'selected-and-omitted-game-hard-package-references' as const,
    references}};
}
export async function loadUnrealExport(file:string){return parseUnrealExport(await readExplicitJson(file));}

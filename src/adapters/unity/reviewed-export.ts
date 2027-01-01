import { z } from 'zod';
import { ConfigPolicy, Documentation, Manifest, ResourceId } from '../../contracts/index.js';
import type { ProjectManifest, ProjectResource } from '../../contracts/index.js';
import { MAX_MANIFEST_BYTES, readExplicitJson } from '../../project/manifest.js';

// Engine asset identity, not source-code symbols or sub-object identity.
const guid = z.string().regex(/^[0-9a-fA-F]{32}$/).transform(s => s.toLowerCase()).refine(s => !/^0{32}$/.test(s));
const assetPath = z.string().min(1).max(160).refine(s =>
  /^(Assets|Packages)\//.test(s) && !/[\\:\u0000-\u001f\u007f]/.test(s) &&
  s.split('/').every(part => part !== '' && part !== '.' && part !== '..'),
  'Use an explicitly reviewed, project-relative asset path.');
const assetType = z.enum(['scene','prefab','script','scriptable-object','asset']);
const reviewedAsset = z.strictObject({ guid, path:assetPath, type:assetType, directDependencies:z.array(guid).max(10) });
const doc = Documentation.omit({id:true}).extend({ assetGuid:guid });
const Export = z.strictObject({
  unityExportVersion:z.literal(1),
  project:z.strictObject({id:ResourceId,name:z.string().min(1).max(100),sdkVersion:z.string().max(32),example:z.boolean()}),
  assets:z.array(reviewedAsset).min(1).max(32),
  documentation:z.array(doc).max(64),
  // Owner-provided modelling policy, not Unity defaults or runtime facts.
  config:z.strictObject({name:z.string().max(64),tickRate:z.number().int(),maxPlayers:z.number().int()}),
  policy:ConfigPolicy,
}).superRefine((value,ctx)=>{
  const seen = new Set<string>(), paths = new Set<string>();
  for (let i = 0; i < value.assets.length; i++) {
    const asset=value.assets[i]!;
    const normalizedPath=asset.path.normalize('NFC').toLowerCase();
    if(seen.has(asset.guid) || paths.has(normalizedPath)) ctx.addIssue({code:'custom',path:['assets',i],message:'Duplicate asset GUID or path.'});
    if(new Set(asset.directDependencies).size!==asset.directDependencies.length) ctx.addIssue({code:'custom',path:['assets',i,'directDependencies'],message:'Duplicate direct dependency GUID.'});
    seen.add(asset.guid); paths.add(normalizedPath);
  }
  if(value.documentation.some(entry=>!seen.has(entry.assetGuid))) ctx.addIssue({code:'custom',path:['documentation'],message:'Documentation must reference a reviewed asset.'});
});
const resourceId = (id:string) => 'unity-'+id;
const byType:Record<z.output<typeof assetType>,ProjectResource['kind']> = {
  scene:'asset',prefab:'asset',script:'shared','scriptable-object':'configuration',asset:'asset',
};

// Internal shared validator for the explicitly selected portable metadata.
export function parseReviewedUnityMetadata(bytes:Uint8Array){
  if(bytes.length===0 || bytes.length>MAX_MANIFEST_BYTES) throw new Error('Unity metadata size is not supported.');
  return Export.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
}
/** Convert reviewed JSON metadata only. Never open any included asset path. */
export function parseUnityExport(bytes:Uint8Array):ProjectManifest {
  const selected=parseReviewedUnityMetadata(bytes);
  const resources=selected.assets.map(asset=>({
    id:resourceId(asset.guid),kind:byType[asset.type],
    version:'metadata-only',
    description:`Unity ${asset.type}: ${asset.path}`,
    dependencies:asset.directDependencies.map(resourceId).sort(),
  })).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const documentation=selected.documentation.map(({assetGuid,...entry})=>({id:resourceId(assetGuid),...entry}))
    .sort((a,b)=>(a.id+':'+a.language)<(b.id+':'+b.language)?-1:(a.id+':'+a.language)>(b.id+':'+b.language)?1:0);
  return Manifest.parse({
    manifestVersion:1, project:selected.project, resources, documentation,
    config:{...selected.config,resources:resources.map(asset=>asset.id)},policy:selected.policy,
  });
}

export async function loadUnityExport(file:string):Promise<ProjectManifest>{
  return parseUnityExport(await readExplicitJson(file));
}

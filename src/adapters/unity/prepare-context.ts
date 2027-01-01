import {mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ReviewedRelativePath} from '../../contracts/index.js';
import {parseManifest} from '../../project/manifest.js';
import {analyzeGraph} from '../../project/graph.js';
import {captureSourceInventory} from '../../source/inventory.js';
import {captureSourceNavigation} from '../../source/navigation.js';
import {parseUnityExport,parseReviewedUnityMetadata} from './reviewed-export.js';

/** Derive and validate an explicit C# file selection from reviewed script assets.
 * No discovery, asset import, assembly resolution or Unity runtime. */
export function createUnitySourceSelection(bytes:Uint8Array){
  const metadata=parseReviewedUnityMetadata(bytes),manifest=parseUnityExport(bytes);
  const snapshot=parseManifest(Buffer.from(JSON.stringify(manifest)));
  const scripts=metadata.assets.filter(a=>a.type==='script').sort((a,b)=>a.guid<b.guid?-1:a.guid>b.guid?1:0);
  if(!scripts.length||scripts.some(a=>!a.path.endsWith('.cs')||!ReviewedRelativePath.safeParse(a.path).success))
    throw new Error('Select reviewed portable C# script assets.');
  const sourceFiles={sourceFilesVersion:1 as const,project:{id:manifest.project.id,example:manifest.project.example},snapshotId:snapshot.snapshotId,
    files:scripts.map(a=>({id:'script-'+a.guid,resourceId:'unity-'+a.guid,path:a.path}))};
  return {snapshot,sourceFiles};
}

/** Prepare ready-to-use static MCP inputs in a genuinely new directory.
 * Build and validate every artifact before creating the destination. */
export async function prepareUnityContext(root:string,reviewedBytes:Uint8Array,outDirectory:string){
  const {snapshot,sourceFiles}=createUnitySourceSelection(reviewedBytes);
  const inventory=await captureSourceInventory(snapshot,root,sourceFiles);
  if(!inventory.complete)throw new Error('Missing selected Unity C# script.');
  const index=await captureSourceNavigation(snapshot,root,inventory);
  const graph=analyzeGraph(snapshot.manifest.resources);
  const result={evidence:'reviewed-unity-metadata-and-static-csharp-index' as const,verifiedEditor:false as const,
    snapshotId:snapshot.snapshotId,inventoryId:inventory.inventoryId,indexId:index.indexId,
    selectedAssets:snapshot.manifest.resources.length,indexedScripts:inventory.files.length,
    indexedDeclarations:index.files.reduce((n,f)=>n+f.symbols.length,0),graphValid:graph.valid,missingReferences:graph.missing.length};
  const artifacts={'manifest.json':snapshot.manifest,'source-files.json':sourceFiles,'inventory.json':inventory,'index.json':index};
  const serialized=Object.entries(artifacts).map(([file,data])=>({file,content:JSON.stringify(data,null,2)+'\n'}));
  const outDir=resolve(outDirectory);
  mkdirSync(outDir); // no adoption of existing directories, including symlinks/junctions
  for(const {file,content} of serialized)writeFileSync(join(outDir,file),content,{encoding:'utf8',flag:'wx'});
  return result;
}

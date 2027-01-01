import {z} from 'zod';
import {createHash} from 'node:crypto';
import {MAX_MANIFEST_BYTES,parseManifest} from '../../project/manifest.js';
import {analyzeGraph} from '../../project/graph.js';
import {parseReviewedUnityMetadata,parseUnityExport} from './reviewed-export.js';

const Format=z.strictObject({
  editorCaptureVersion:z.literal(1),
  collector:z.literal('simcontext-unity-editor-v1'),
  dependencyMethod:z.literal('AssetDatabase.GetDependencies:false'),
  editorVersion:z.string().min(1).max(32).regex(/^[0-9]+\.[0-9]+\.[0-9]+[a-zA-Z][0-9]+(?:[a-zA-Z][0-9]+)?$/),
  reviewedExport:z.unknown(),
});
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value),'utf8');
const sha=(value:Uint8Array)=>'sha256:'+createHash('sha256').update(value).digest('hex');
/** An Editor-authored envelope is data, not a trusted execution attestation. */
export function parseUnityEditorCapture(bytes:Uint8Array){
  if(!bytes.length||bytes.length>MAX_MANIFEST_BYTES)throw new Error('Unsupported Unity capture size.');
  const envelope=Format.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
  const reviewedExport=parseReviewedUnityMetadata(encode(envelope.reviewedExport));
  if(reviewedExport.project.sdkVersion!==envelope.editorVersion)
    throw new Error('Unity editor version does not match the reviewed export.');
  const manifest=parseUnityExport(encode(reviewedExport));
  const graph=analyzeGraph(manifest.resources);
  return {...envelope,reviewedExport,manifest,report:{
    evidence:'declared-editor-imported-direct-dependencies' as const,
    verifiedEditor:false as const,verifiedLive:false as const,
    editorVersion:envelope.editorVersion,captureId:sha(bytes),
    snapshotId:parseManifest(encode(manifest)).snapshotId,selectedAssets:reviewedExport.assets.length,
    directReferences:reviewedExport.assets.reduce((n,a)=>n+a.directDependencies.length,0),
    graphValid:graph.valid,missingReferences:graph.missing,cycles:graph.cycles,
  }};
}

/** Different evidence domains: report disagreements, never coerce the two graphs into equality. */
export function compareUnityEvidence(editorBytes:Uint8Array,textBytes:Uint8Array){
  const editor=parseUnityEditorCapture(editorBytes),text=parseReviewedUnityMetadata(textBytes);
  if(editor.reviewedExport.project.id!==text.project.id||editor.reviewedExport.project.example!==text.project.example)
    throw new Error('Choose evidence from the same reviewed project.');
  const a=new Map(editor.reviewedExport.assets.map(asset=>[asset.guid,asset]));
  const b=new Map(text.assets.map(asset=>[asset.guid,asset]));
  const editorOnly=[...a.keys()].filter(id=>!b.has(id)).sort();
  const textOnly=[...b.keys()].filter(id=>!a.has(id)).sort();
  const shared=[...a.keys()].filter(id=>b.has(id)).sort();
  const rows=shared.map(guid=>{
    const imported=a.get(guid)!,serialized=b.get(guid)!;
    const i=new Set(imported.directDependencies),s=new Set(serialized.directDependencies);
    return {guid,pathsMatch:imported.path===serialized.path,typesMatch:imported.type===serialized.type,
      sharedReferences:[...i].filter(id=>s.has(id)).sort(),
      editorOnlyReferences:[...i].filter(id=>!s.has(id)).sort(),
      textOnlyReferences:[...s].filter(id=>!i.has(id)).sort()};
  });
  const textGraph=analyzeGraph(parseUnityExport(textBytes).resources);
  return {evidence:'different-static-unity-evidence-domains' as const,verifiedLive:false as const,verifiedEditor:false as const,
    editorCaptureId:editor.report.captureId,textCaptureId:sha(textBytes),
    editorVersion:editor.editorVersion,editorGraphValid:editor.report.graphValid,textGraphValid:textGraph.valid,
    selectionMatches:!editorOnly.length&&!textOnly.length&&rows.every(row=>row.pathsMatch&&row.typesMatch),
    editorOnlyAssets:editorOnly,textOnlyAssets:textOnly,rows,
    sharedReferenceCount:rows.reduce((n,r)=>n+r.sharedReferences.length,0),
    editorOnlyReferenceCount:rows.reduce((n,r)=>n+r.editorOnlyReferences.length,0),
    textOnlyReferenceCount:rows.reduce((n,r)=>n+r.textOnlyReferences.length,0)};
}

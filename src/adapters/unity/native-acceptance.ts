import {parseUnityEditorCapture} from './editor-capture.js';

const prefix='Assets/SimContextNativeFixture/';
export const UNITY_NATIVE_FIXTURE={
  script:prefix+'AcceptanceNode.cs',
  root:prefix+'Data/Root.asset',
  middle:prefix+'Data/Middle.asset',
  leaf:prefix+'Data/Leaf.asset',
  decoy:prefix+'Data/Decoy.asset',
} as const;
const fixtureId='unity-native-acceptance';
const check=(condition:unknown,message:string):void=>{if(!condition)throw new Error('Unity fixture: '+message);};

/** Strict offline oracle for the authored Editor fixture. Not an execution attestation:
 * a native run must separately launch a trusted installed Editor and retain the outputs. */
export function verifyUnityNativeFixture(fullBytes:Uint8Array,partialBytes:Uint8Array,expectedVersion:string){
  const full=parseUnityEditorCapture(fullBytes),partial=parseUnityEditorCapture(partialBytes);
  for(const capture of [full,partial]){
    check(capture.editorVersion===expectedVersion,'wrong Editor version');
    check(capture.reviewedExport.project.id===fixtureId&&capture.reviewedExport.project.example,'wrong authored fixture');
    check(capture.reviewedExport.documentation.length===0,'unexpected fixture documentation');
  }
  const assets=full.reviewedExport.assets;
  const paths=Object.values(UNITY_NATIVE_FIXTURE);
  check(assets.length===paths.length&&paths.every(path=>assets.some(a=>a.path===path)),'full selection must contain the five authored files');
  const byPath=new Map(assets.map(a=>[a.path,a]));
  const script=byPath.get(UNITY_NATIVE_FIXTURE.script)!,root=byPath.get(UNITY_NATIVE_FIXTURE.root)!,
    middle=byPath.get(UNITY_NATIVE_FIXTURE.middle)!,leaf=byPath.get(UNITY_NATIVE_FIXTURE.leaf)!,
    decoy=byPath.get(UNITY_NATIVE_FIXTURE.decoy)!;
  check(script.type==='script'&&[root,middle,leaf,decoy].every(a=>a.type==='scriptable-object'),'unexpected imported asset types');
  const same=(a:readonly string[],b:readonly string[])=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
  // Unity can include a MonoScript as a direct imported dependency of its serialized asset.
  // The authored object-reference edges are mandatory, and no additional asset edge is accepted.
  const edges=(a:typeof root,required:string[])=>same(a.directDependencies.filter(g=>g!==script.guid),required);
  check(same(script.directDependencies,[]),'fixture script must not depend on another reviewed file');
  check(edges(root,[middle.guid]),'Root must reference Middle directly, not transitive Leaf or Decoy');
  check(edges(middle,[leaf.guid]),'Middle must reference Leaf directly');
  check(edges(leaf,[])&&edges(decoy,[]),'Leaf and Decoy must have no authored object-reference edges');
  check(full.report.graphValid,'full selected dependency graph is invalid');
  const selectedPartial=partial.reviewedExport.assets;
  check(selectedPartial.length===assets.length-1&&!selectedPartial.some(a=>a.guid===leaf.guid),'partial capture must omit only Leaf');
  for(const a of assets.filter(a=>a.guid!==leaf.guid)){
    const found=selectedPartial.find(b=>b.guid===a.guid);
    check(found&&found.path===a.path&&found.type===a.type&&same(found.directDependencies,a.directDependencies),'partial capture changed a retained GUID, path, type or direct edge');
  }
  check(!partial.report.graphValid&&partial.report.cycles.length===0&&partial.report.missingReferences.length===1,'partial graph must contain exactly one missing reference');
  const missing=partial.report.missingReferences[0]!;
  check(missing.resourceId==='unity-'+middle.guid&&missing.dependencyId==='unity-'+leaf.guid,'partial graph omitted the wrong edge');
  return {schema:'simcontext-unity-native-fixture-oracle/v1' as const,verifiedEditor:false as const,verifiedLive:false as const,
    evidence:'validated-authored-fixture-captures-not-execution-attestation' as const,
    editorVersion:full.editorVersion,fullCaptureId:full.report.captureId,partialCaptureId:partial.report.captureId,
    fullSnapshotId:full.report.snapshotId,partialSnapshotId:partial.report.snapshotId,
    selectedAssets:assets.length,partialSelectedAssets:selectedPartial.length,
    requiredDirectEdges:[{consumer:root.guid,prerequisite:middle.guid},{consumer:middle.guid,prerequisite:leaf.guid}],
    missingReferences:partial.report.missingReferences,fullManifest:full.manifest,partialManifest:partial.manifest};
}

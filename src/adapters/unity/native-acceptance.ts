import {parseUnityEditorCapture} from './editor-capture.js';
import {parseManifest} from '../../project/manifest.js';
import {compareSnapshots} from '../../project/diff.js';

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

export const UNITY_NATIVE_SCENE_FIXTURE={
  nodeScript:prefix+'AcceptanceNode.cs', componentScript:prefix+'SceneAcceptanceComponent.cs',
  value:prefix+'Data/Value.asset',decoy:prefix+'Data/Decoy.asset',
  prefab:prefix+'Data/Fixture.prefab',scene:prefix+'Data/Fixture.unity',
} as const;
export const UNITY_NATIVE_MOVED_PREFAB=prefix+'Data/Moved.prefab';
const sceneFixtureId='unity-native-scene-acceptance';
/** Strict required authored edges and identity invariants, without asserting
 * an exact Unity-specific ancillary imported edge list in advance. */
export function verifyUnityNativeSceneFixture(fullBytes:Uint8Array,partialBytes:Uint8Array,movedBytes:Uint8Array,expectedVersion:string){
  const full=parseUnityEditorCapture(fullBytes),partial=parseUnityEditorCapture(partialBytes),moved=parseUnityEditorCapture(movedBytes);
  for(const capture of [full,partial,moved]){
    check(capture.editorVersion===expectedVersion,'wrong Editor version');
    check(capture.reviewedExport.project.id===sceneFixtureId&&capture.reviewedExport.project.example,'wrong scene fixture');
    check(capture.reviewedExport.documentation.length===0,'unexpected fixture documentation');
  }
  const metadata=(capture:typeof full)=>JSON.stringify([capture.reviewedExport.project,capture.reviewedExport.config,capture.reviewedExport.policy]);
  check(metadata(partial)===metadata(full)&&metadata(moved)===metadata(full),'fixture owner metadata changed');
  const paths=Object.values(UNITY_NATIVE_SCENE_FIXTURE),assets=full.reviewedExport.assets;
  check(assets.length===paths.length&&paths.every(path=>assets.some(a=>a.path===path)),'full scene selection must contain all six authored assets');
  const at=(path:string)=>assets.find(a=>a.path===path)!;
  const node=at(UNITY_NATIVE_SCENE_FIXTURE.nodeScript),component=at(UNITY_NATIVE_SCENE_FIXTURE.componentScript),
    value=at(UNITY_NATIVE_SCENE_FIXTURE.value),decoy=at(UNITY_NATIVE_SCENE_FIXTURE.decoy),
    prefab=at(UNITY_NATIVE_SCENE_FIXTURE.prefab),scene=at(UNITY_NATIVE_SCENE_FIXTURE.scene);
  check(node.type==='script'&&component.type==='script'&&value.type==='scriptable-object'&&decoy.type==='scriptable-object'&&
    prefab.type==='prefab'&&scene.type==='scene','unexpected imported fixture asset types');
  check(full.report.graphValid,'full scene graph is invalid');
  check(scene.directDependencies.includes(prefab.guid),'scene must reference its authored prefab');
  check(prefab.directDependencies.includes(component.guid)&&prefab.directDependencies.includes(value.guid),
    'prefab must reference its component script and serialized value');
  check(!assets.some(a=>a.directDependencies.includes(decoy.guid)),'unreferenced decoy appears in the authored graph');
  const same=(a:readonly string[],b:readonly string[])=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
  const expectedMissing=assets.filter(a=>a.guid!==value.guid&&a.directDependencies.includes(value.guid))
    .map(a=>({resourceId:'unity-'+a.guid,dependencyId:'unity-'+value.guid})).sort((a,b)=>a.resourceId.localeCompare(b.resourceId));
  const selected=partial.reviewedExport.assets;
  check(selected.length===assets.length-1&&!selected.some(a=>a.guid===value.guid),'partial scene capture must omit only Value');
  for(const a of assets.filter(a=>a.guid!==value.guid)){
    const b=selected.find(x=>x.guid===a.guid);
    check(b&&b.path===a.path&&b.type===a.type&&same(b.directDependencies,a.directDependencies),'partial scene capture changed a retained asset');
  }
  check(!partial.report.graphValid&&partial.report.cycles.length===0&&JSON.stringify([...partial.report.missingReferences].sort((a,b)=>a.resourceId.localeCompare(b.resourceId)))===JSON.stringify(expectedMissing),
    'partial scene capture missing references do not match authored omission');
  const after=moved.reviewedExport.assets;
  check(after.length===assets.length&&moved.report.graphValid,'moved fixture selection or graph changed');
  for(const a of assets){
    const b=after.find(x=>x.guid===a.guid);
    check(b&&b.path===(a.guid===prefab.guid?UNITY_NATIVE_MOVED_PREFAB:a.path)&&b.type===a.type&&same(b.directDependencies,a.directDependencies),
      'move did not preserve GUID, type and direct graph with only the reviewed path change');
  }
  const moveDiff=compareSnapshots(parseManifest(Buffer.from(JSON.stringify(full.manifest))),parseManifest(Buffer.from(JSON.stringify(moved.manifest))));
  check(moveDiff.resources.added.length===0&&moveDiff.resources.removed.length===0&&moveDiff.resources.modified.length===1&&
    moveDiff.resources.modified[0]!.id==='unity-'+prefab.guid&&same(moveDiff.resources.modified[0]!.fields,['description']),
    'portable move diff must contain only the prefab path metadata change');
  check(moveDiff.impact.affected.includes('unity-'+scene.guid),'portable move impact must retain the consuming scene');
  const requiredDirectEdges=[{consumer:scene.guid,prerequisite:prefab.guid},{consumer:prefab.guid,prerequisite:component.guid},
    {consumer:prefab.guid,prerequisite:value.guid}];
  return {schema:'simcontext-unity-native-scene-fixture-oracle/v1' as const,verifiedEditor:false as const,verifiedLive:false as const,
    evidence:'validated-authored-scene-fixture-captures-not-execution-attestation' as const,
    editorVersion:full.editorVersion,fullCaptureId:full.report.captureId,partialCaptureId:partial.report.captureId,
    movedCaptureId:moved.report.captureId,fullSnapshotId:full.report.snapshotId,partialSnapshotId:partial.report.snapshotId,
    movedSnapshotId:moved.report.snapshotId,selectedAssets:assets.length,partialSelectedAssets:selected.length,
    requiredDirectEdges,missingReferences:expectedMissing,moveDiff,movedPrefab:{guid:prefab.guid,before:prefab.path,after:UNITY_NATIVE_MOVED_PREFAB},
    fullManifest:full.manifest,partialManifest:partial.manifest,movedManifest:moved.manifest};
}

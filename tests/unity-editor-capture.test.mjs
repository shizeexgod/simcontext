import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {parseUnityEditorCapture,compareUnityEvidence,analyzeGraph,parseUnityExport,Outputs} from '../dist/index.js';
const example=new URL('../examples/unity-editor/',import.meta.url);
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const raw=readFileSync(new URL('synthetic-editor-capture.json',example));
const original=()=>JSON.parse(raw);
const bytes=v=>Buffer.from(JSON.stringify(v));
const ids=original().reviewedExport.assets.map(a=>a.guid);
const rid=g=>'unity-'+g;
const exec=(args)=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:15000});
test('synthetic Editor envelope preserves direct and transitive edges separately; not verified runtime',()=>{
  const capture=parseUnityEditorCapture(raw);
  assert.equal(capture.report.verifiedEditor,false);assert.equal(capture.report.verifiedLive,false);
  assert.equal(capture.report.selectedAssets,4);assert.equal(capture.report.directReferences,2);
  assert.equal(capture.report.graphValid,true);assert.deepEqual(capture.report.missingReferences,[]);
  assert.deepEqual(capture.manifest.resources.find(r=>r.id===rid(ids[0])).dependencies,[rid(ids[1])]);
  assert.deepEqual(capture.manifest.resources.find(r=>r.id===rid(ids[1])).dependencies,[rid(ids[2])]);
  assert.deepEqual(capture.manifest.resources.find(r=>r.id===rid(ids[3])).dependencies,[]);
  assert.deepEqual(parseUnityExport(bytes(capture.reviewedExport)),capture.manifest);
  assert.notEqual(parseUnityEditorCapture(bytes(original())).report.captureId,capture.report.captureId);
  assert.equal(parseUnityEditorCapture(bytes(original())).report.snapshotId,capture.report.snapshotId);
});
test('selection omissions, cycles and oversized/ambiguous inputs fail closed or remain explicit',()=>{
  const partial=original();partial.reviewedExport.assets.splice(2,1);
  assert.deepEqual(parseUnityEditorCapture(bytes(partial)).report.missingReferences,[{resourceId:rid(ids[1]),dependencyId:rid(ids[2])}]);
  assert.equal(parseUnityEditorCapture(bytes(partial)).report.graphValid,false);
  const cycle=original();cycle.reviewedExport.assets[2].directDependencies=[ids[0]];
  assert.equal(parseUnityEditorCapture(bytes(cycle)).report.graphValid,false);
  for(const change of [
    v=>v.extra=true,v=>v.dependencyMethod='recursive:true',v=>v.editorVersion='6000.0.2f1',
    v=>v.verifiedEditor=true,v=>v.reviewedExport.assets[0].path='../private',
    v=>v.reviewedExport.assets[1].guid=v.reviewedExport.assets[0].guid,
    v=>v.reviewedExport.assets[0].directDependencies=Array(11).fill(ids[1]),
    v=>v.reviewedExport.assets[0].directDependencies=[ids[1],ids[1]],
  ]){const v=original();change(v);assert.throws(()=>parseUnityEditorCapture(bytes(v)));}
  assert.throws(()=>parseUnityEditorCapture(Buffer.alloc(256*1024+1)));
});
test('differential evidence reports raw-only and imported-only edges without conflating them',()=>{
  const text=original().reviewedExport;
  text.project.sdkVersion='static-text';
  text.assets[0].directDependencies=[ids[1],ids[3]];
  text.assets[1].directDependencies=[];
  const result=compareUnityEvidence(raw,bytes(text));
  assert.equal(result.selectionMatches,true);assert.equal(result.verifiedEditor,false);
  assert.equal(result.editorGraphValid,true);assert.equal(result.textGraphValid,true);
  assert.equal(result.sharedReferenceCount,1);assert.equal(result.textOnlyReferenceCount,1);
  assert.equal(result.editorOnlyReferenceCount,1);
  assert.deepEqual(result.rows[0].textOnlyReferences,[ids[3]]);
  assert.deepEqual(result.rows[1].editorOnlyReferences,[ids[2]]);
  text.assets[0].path='Assets/Scenes/Moved.unity';
  assert.equal(compareUnityEvidence(raw,bytes(text)).selectionMatches,false);
  text.assets.pop();
  assert.deepEqual(compareUnityEvidence(raw,bytes(text)).editorOnlyAssets,[ids[3]]);
  text.project.id='wrong-project';assert.throws(()=>compareUnityEvidence(raw,bytes(text)),/same reviewed project/);
});
test('CLI validates and extracts partial capture, then official MCP stdio keeps missing GUID',async()=>{
  const temp=mkdtempSync(join(tmpdir(),'simcontext-editor-envelope-'));
  const captureFile=join(temp,'candidate.json'),metadataFile=join(temp,'metadata.json'),manifestFile=join(temp,'manifest.json');
  const partial=original();partial.reviewedExport.assets.splice(2,1);
  const client=new Client({name:'editor-contract-fixture-test',version:'1.0.0'});
  try{
    writeFileSync(captureFile,bytes(partial));
    const check=exec(['--check-unity-editor-capture',captureFile]);
    assert.equal(check.status,2,check.stderr);assert.equal(JSON.parse(check.stdout).graphValid,false);
    const extracted=exec(['--extract-unity-editor-export',captureFile]);
    assert.equal(extracted.status,2,extracted.stderr);writeFileSync(metadataFile,extracted.stdout);
    const imported=exec(['--import-unity',metadataFile]);
    assert.equal(imported.status,2,imported.stderr);writeFileSync(manifestFile,imported.stdout);
    const compare=exec(['--compare-unity-evidence',captureFile,metadataFile]);assert.equal(compare.status,2,compare.stderr);
    assert.equal(JSON.parse(compare.stdout).selectionMatches,true);
    await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,'--manifest',manifestFile]}));
    const result=await client.callTool({name:'analyze_resource_graph',arguments:{}});
    assert.equal(result.isError??false,false);
    assert.deepEqual(Outputs.analyze_resource_graph.parse(result.structuredContent).data.missing,[{resourceId:rid(ids[1]),dependencyId:rid(ids[2])}]);
    // Only the explicitly chosen files were touched, and no auto-generated local source.
    assert.equal(existsSync(join(temp,'Assets')),false);
    writeFileSync(captureFile,'{"editorCaptureVersion":1}');
    const invalid=exec(['--extract-unity-editor-export',captureFile]);assert.equal(invalid.status,1);assert.equal(invalid.stdout,'');
  }finally{await client.close();rmSync(temp,{recursive:true,force:true});}
});

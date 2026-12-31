import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,parseUnityExport,evaluateContext,compareContextEvaluations,formatContextComparison} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const evaluations=fileURLToPath(new URL('../examples/context-evaluation/',import.meta.url));
const godotFile=join(evaluations,'godot-native-context.json');
const suiteFile=join(evaluations,'godot-cases.json');
const godot=parseManifest(readFileSync(godotFile));
const suite=JSON.parse(readFileSync(suiteFile,'utf8'));
const snap=m=>parseManifest(Buffer.from(JSON.stringify(m)));
const clone=structuredClone;

test('paired comparison uses the exact same case suite and produces signed exact projection deltas',()=>{
  const same=compareContextEvaluations(godot,godot,{...suite,snapshotId:godot.snapshotId});
  assert.equal(same.allPassed,true);
  assert.equal(same.baseline.snapshotId,godot.snapshotId);
  assert.equal(same.candidate.snapshotId,godot.snapshotId);
  assert.equal(same.evidence,'reviewed-metadata-known-answers-only');
  assert.equal(same.baseline.passedCases,2);
  assert.deepEqual(same.regressedCases,[]);
  assert.ok(same.cases.every(c=>c.transition==='passed'&&!c.newFailureEvidence));
  assert.ok(same.cases.every(c=>Object.values(c.projectionDelta).every(n=>n===0)));
  const expanded=clone(godot.manifest);
  expanded.documentation[0].excerpt+=' A reviewed additional sentence about arena resources.';
  const candidate=snap(expanded);
  const report=compareContextEvaluations(godot,candidate,suite);
  assert.equal(report.allPassed,true);
  assert.deepEqual(report.newFailureEvidenceCases,[]);
  const before=evaluateContext(godot,suite),after=evaluateContext(candidate,suite);
  for(const [i,c] of report.cases.entries()){
    assert.deepEqual(c.baseline,before.cases[i]);
    assert.deepEqual(c.candidate,after.cases[i]);
    for(const key of ['bytes','exactTokens','fullBytes','fullExactTokens'])
      assert.equal(c.projectionDelta[key],after.cases[i].projection[key]-before.cases[i].projection[key]);
    assert.ok(c.projectionDelta.bytes>0);
    assert.ok(c.projectionDelta.exactTokens>0);
  }
  assert.deepEqual(compareContextEvaluations(godot,candidate,suite),report);
  assert.ok(!JSON.stringify(report).includes('Arena scene'));
  assert.ok(!JSON.stringify(report).includes(expanded.documentation[0].excerpt));
});

test('removed prerequisite fails the candidate even when selected IDs still match and projection gets smaller',()=>{
  const removed=clone(godot.manifest);
  removed.resources.find(r=>r.id==='arena').dependencies=[];
  const report=compareContextEvaluations(godot,snap(removed),suite);
  assert.equal(report.allPassed,false);
  assert.equal(report.baseline.passedCases,2);
  assert.equal(report.candidate.passedCases,0);
  assert.deepEqual(report.regressedCases,['arena-keywords','arena-tfidf']);
  assert.deepEqual(report.newFailureEvidenceCases,report.regressedCases);
  for(const c of report.cases){
    assert.equal(c.transition,'regressed');
    assert.equal(c.candidate.recall.prerequisites.recall,1);
    assert.deepEqual(c.introducedIssues,['prerequisite-ground-truth']);
    assert.deepEqual(c.newPrerequisiteDrift.removed,['spawn-rules']);
    assert.ok(c.projectionDelta.bytes<0);
    assert.deepEqual(c.newMissing.resources,[]);
    assert.deepEqual(c.newMissing.prerequisites,[]);
  }
});

test('unchanged failures still fail; repaired candidates pass; new evidence on already-failing cases is reported',()=>{
  const broken=clone(godot.manifest);
  broken.documentation=[];
  const missingDoc=snap(broken);
  const unchanged=compareContextEvaluations(missingDoc,missingDoc,suite);
  assert.equal(unchanged.allPassed,false);
  assert.deepEqual(unchanged.regressedCases,[]);
  assert.deepEqual(unchanged.newFailureEvidenceCases,[]);
  assert.ok(unchanged.cases.every(c=>c.transition==='failing'));
  const recovered=compareContextEvaluations(missingDoc,godot,suite);
  assert.equal(recovered.allPassed,true);
  assert.deepEqual(recovered.recoveredCases,['arena-keywords','arena-tfidf']);
  assert.ok(recovered.cases.every(c=>c.resolvedIssues.includes('documentation-recall')));
  const worse=clone(broken);worse.resources=worse.resources.filter(r=>r.id!=='spawn-rules');
  const worsened=compareContextEvaluations(missingDoc,snap(worse),suite);
  assert.equal(worsened.allPassed,false);
  assert.deepEqual(worsened.regressedCases,[]);
  assert.deepEqual(worsened.newFailureEvidenceCases,['arena-keywords','arena-tfidf']);
  assert.ok(worsened.cases.every(c=>c.newMissing.prerequisites.includes('spawn-rules')));
  const newDocMiss=compareContextEvaluations(godot,missingDoc,suite);
  assert.ok(newDocMiss.cases.every(c=>c.newMissing.documentation.includes('en:arena')));
});

test('explicit paired Unity scene queries distinguish equal-priority competing roots within one closure',()=>{
  const unity=snap(parseUnityExport(readFileSync(new URL('../examples/unity-reviewed/reviewed-export.json',import.meta.url))));
  const labels=JSON.parse(readFileSync(join(evaluations,'unity-cases.json'),'utf8'));
  const paired=labels.cases.filter(c=>c.id.includes('-vs-competing-'));
  assert.equal(unity.manifest.resources.length,5);
  assert.equal(paired.length,4);
  for(const c of paired){
    const single={...labels,cases:[c]};
    const positive=evaluateContext(unity,single).cases[0];
    assert.equal(positive.passed,true,c.id);
    assert.equal(c.request.maxResources,4);
    assert.deepEqual([...positive.selected.resourceIds].sort(),[...c.expected.resources,...c.expected.prerequisites].sort());
    assert.ok(!positive.selected.resourceIds.includes(c.expected.excludedResources[0]));
    const switched=clone(c);
    // Change only the query; leave reviewed labels, method and budgets untouched.
    switched.request.query=c.request.query==='Arena.unity'?'Training.unity':'Arena.unity';
    const control=evaluateContext(unity,{...labels,cases:[switched]}).cases[0];
    assert.equal(control.passed,false,c.id);
    assert.ok(control.issues.includes('resource-recall'));
    assert.ok(control.issues.includes('excluded-selection'));
    assert.deepEqual(control.recall.resources.missing,c.expected.resources);
    assert.deepEqual(control.excludedSelected.resources,c.expected.excludedResources);
    assert.equal(control.recall.prerequisites.recall,1);
  }
  // Unrelated-query fallback cannot establish both independent expectations simultaneously.
  const unrelated=paired.filter(c=>c.request.method==='keyword-overlap').map(c=>({...clone(c),request:{...c.request,query:'abyssal fjord'}}));
  assert.equal(evaluateContext(unity,{...labels,cases:unrelated}).allPassed,false);
});

test('CLI comparison exit codes, optional pin and immutable selected input files',()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-compare-context-'));
  const candidateFile=join(dir,'candidate.json'),pinnedFile=join(dir,'pinned.json');
  const run=args=>spawnSync(process.execPath,[cli,...args],{cwd:dir,encoding:'utf8',timeout:15000});
  try{
    const removed=clone(godot.manifest);removed.resources.find(r=>r.id==='arena').dependencies=[];
    writeFileSync(candidateFile,JSON.stringify(removed));writeFileSync(pinnedFile,JSON.stringify({...suite,snapshotId:godot.snapshotId}));
    const baselineBefore=readFileSync(godotFile),candidateBefore=readFileSync(candidateFile),suiteBefore=readFileSync(suiteFile);
    const negative=run(['--compare-context',godotFile,candidateFile,suiteFile]);
    assert.equal(negative.status,2,negative.stderr);
    assert.deepEqual(JSON.parse(negative.stdout),compareContextEvaluations(godot,snap(removed),suite));
    const text=run(['--compare-context',godotFile,candidateFile,suiteFile,'--text']);
    assert.equal(text.status,2,text.stderr);
    assert.equal(text.stdout.trim(),formatContextComparison(compareContextEvaluations(godot,snap(removed),suite)));
    assert.match(text.stdout,/2\/2 -> 0\/2/);
    const pinnedMismatch=run(['--compare-context',godotFile,candidateFile,pinnedFile]);
    assert.equal(pinnedMismatch.status,1);assert.equal(pinnedMismatch.stdout,'');
    const pinnedSame=run(['--compare-context',godotFile,godotFile,pinnedFile]);
    assert.equal(pinnedSame.status,0,pinnedSame.stderr);
    const recovered=run(['--compare-context',candidateFile,godotFile,suiteFile]);
    assert.equal(recovered.status,0,recovered.stderr);
    assert.equal(JSON.parse(recovered.stdout).allPassed,true);
    assert.deepEqual(readFileSync(godotFile),baselineBefore);
    assert.deepEqual(readFileSync(candidateFile),candidateBefore);
    assert.deepEqual(readFileSync(suiteFile),suiteBefore);
    assert.deepEqual(readdirSync(dir).sort(),['candidate.json','pinned.json']);
    const unrelated=clone(removed);unrelated.project.id='another';
    assert.throws(()=>compareContextEvaluations(godot,snap(unrelated),suite));
    assert.throws(()=>compareContextEvaluations(godot,snap(removed),{...suite,snapshotId:godot.snapshotId}));
  }finally{rmSync(dir,{recursive:true,force:true});}
});

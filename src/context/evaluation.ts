import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Inputs, Language, Manifest, ResourceId } from '../contracts/index.js';
import { analyzeGraph, prerequisiteScope } from '../project/graph.js';
import { manifestIdentity, MAX_MANIFEST_BYTES, type Snapshot } from '../project/manifest.js';
import { selectAdaptiveContext } from './adaptive.js';

const DocKey=z.strictObject({id:ResourceId,language:Language});
type DocKey=z.output<typeof DocKey>;
const Expected=z.strictObject({
  resources:z.array(ResourceId).max(16),
  prerequisites:z.array(ResourceId).max(32),
  documentation:z.array(DocKey).max(12),
  excludedResources:z.array(ResourceId).max(32).default([]),
  excludedDocumentation:z.array(DocKey).max(32).default([]),
});
const EvaluationCase=z.strictObject({
  id:ResourceId,
  request:Inputs.get_adaptive_context,
  maxProjectionTokens:z.number().int().min(1).max(32000),
  expected:Expected,
});
const Suite=z.strictObject({
  evaluationVersion:z.literal(1),
  suiteId:ResourceId,
  project:z.strictObject({id:ResourceId,example:z.boolean()}),
  snapshotId:z.string().regex(/^sha256:[a-f0-9]{64}$/).optional(),
  cases:z.array(EvaluationCase).min(1).max(24),
});
const key=(doc:{id:string,language:string})=>doc.language+':'+doc.id;
const uniqueSorted=(ids:readonly string[])=>[...new Set(ids)].sort();
const difference=(a:readonly string[],b:readonly string[])=>a.filter(id=>!b.includes(id));
function assertUnique<T>(items:readonly T[]):void{
  if(new Set(items).size!==items.length) throw new Error('Duplicate case or expectation.');
}
function validateExpectations(expected:z.output<typeof Expected>):void {
  // Independent human-reviewed positives; vacuous empty suites must not pass.
  if(!expected.resources.length && !expected.documentation.length) throw new Error('At least one required resource or document is needed.');
  if(!expected.resources.length && expected.prerequisites.length) throw new Error('Prerequisites require reviewed resource roots.');
  const required=[...expected.resources,...expected.prerequisites];
  const requiredDocs=expected.documentation.map(key), excludedDocs=expected.excludedDocumentation.map(key);
  for(const values of [required,requiredDocs,expected.excludedResources,excludedDocs]) assertUnique(values);
  if(required.some(id=>expected.excludedResources.includes(id))||requiredDocs.some(id=>excludedDocs.includes(id)))
    throw new Error('A required item cannot also be excluded.');
}
function coverage(required:readonly string[],selected:readonly string[]) {
  const expected=uniqueSorted(required);
  const missing=difference(expected,selected);
  return {required:expected,found:expected.length-missing.length,missing,recall:expected.length?(expected.length-missing.length)/expected.length:null};
}
export function parseContextEvaluationJson(bytes:Uint8Array):unknown{
  if(bytes.length===0||bytes.length>MAX_MANIFEST_BYTES) throw new Error('Evaluation cases JSON must be bounded.');
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}

/** Local known-answer gate over the same selector used by MCP; no host, model or filesystem calls. */
export function evaluateContext(snapshot:Snapshot,reviewedCases:unknown) {
  const manifest=Manifest.parse(snapshot.manifest);
  if(manifestIdentity(manifest)!==snapshot.snapshotId) throw new Error('Snapshot identity mismatch.');
  const suite=Suite.parse(reviewedCases);
  if(suite.project.id!==manifest.project.id||suite.project.example!==manifest.project.example||
    (suite.snapshotId!==undefined && suite.snapshotId!==snapshot.snapshotId))
    throw new Error('Evaluation cases do not match the selected project/snapshot.');
  assertUnique(suite.cases.map(c=>c.id));
  // Validate every case before running any selector.
  suite.cases.forEach(c=>validateExpectations(c.expected));
  const cases=[...suite.cases].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(c=>{
    const {expected,request}=c;
    const selected=selectAdaptiveContext(manifest,request);
    const selectedDocs=selected.selectedDocs.map(({id,language})=>({id,language}));
    const selectedDocKeys=selectedDocs.map(key);
    const scope=prerequisiteScope(manifest.resources,expected.resources);
    const actualPrerequisites=difference(uniqueSorted([...scope.present,...scope.missing]),expected.resources);
    const expectedPrerequisites=uniqueSorted(expected.prerequisites);
    const newPrerequisites=difference(actualPrerequisites,expectedPrerequisites);
    const removedPrerequisites=difference(expectedPrerequisites,actualPrerequisites);
    const resources=coverage(expected.resources,selected.selectedResources);
    const prerequisites=coverage(expected.prerequisites,selected.selectedResources);
    const documentation=coverage(expected.documentation.map(key),selectedDocKeys);
    const excludedResources=uniqueSorted(expected.excludedResources.filter(id=>selected.selectedResources.includes(id)));
    const excludedDocumentation=uniqueSorted(expected.excludedDocumentation.map(key).filter(id=>selectedDocKeys.includes(id)));
    const withinBudget=selected.selectedResources.length<=request.maxResources && selected.selectedDocs.length<=request.maxDocs &&
      selected.estimatedBytes<=request.maxBytes && selected.exactTokens<=c.maxProjectionTokens;
    const issues:string[]=[];
    if(resources.missing.length) issues.push('resource-recall');
    if(prerequisites.missing.length) issues.push('prerequisite-recall');
    if(documentation.missing.length) issues.push('documentation-recall');
    if(newPrerequisites.length||removedPrerequisites.length) issues.push('prerequisite-ground-truth');
    if(!scope.valid) issues.push('invalid-required-scope');
    if(excludedResources.length||excludedDocumentation.length) issues.push('excluded-selection');
    if(!withinBudget) issues.push('projection-budget');
    return {
      id:c.id,passed:issues.length===0,issues,
      request:{method:request.method,language:request.language??null,maxResources:request.maxResources,maxDocs:request.maxDocs,maxBytes:request.maxBytes,maxProjectionTokens:c.maxProjectionTokens},
      selected:{resourceIds:selected.selectedResources,documentation:selectedDocs},
      recall:{resources,prerequisites,documentation},
      scope:{valid:scope.valid,missingResources:scope.missing,actualPrerequisites,addedPrerequisites:newPrerequisites,removedPrerequisites},
      excludedSelected:{resources:excludedResources,documentation:excludedDocumentation},
      projection:{bytes:selected.estimatedBytes,exactTokens:selected.exactTokens,fullBytes:selected.fullEstimatedBytes,fullExactTokens:selected.fullExactTokens,tokenMethod:selected.tokenMethod,withinBudget},
    };
  });
  return {
    schema:'simcontext-context-evaluation/v1' as const,evidence:'reviewed-metadata-known-answers-only' as const,
    suiteId:suite.suiteId,suiteDigest:'sha256:'+createHash('sha256').update(JSON.stringify(suite)).digest('hex'),
    project:suite.project,snapshotId:snapshot.snapshotId,graphValid:analyzeGraph(manifest.resources).valid,
    totalCases:cases.length,passedCases:cases.filter(c=>c.passed).length,allPassed:cases.every(c=>c.passed),cases,
  };
}
export type ContextEvaluationReport=ReturnType<typeof evaluateContext>;

export function formatContextEvaluation(report:ContextEvaluationReport):string {
  const lines=[
    `Context evaluation ${report.suiteId} (${report.project.id}): ${report.passedCases}/${report.totalCases} cases passed. Local metadata only.`,
  ];
  const recall=(metric:{required:string[],found:number})=>metric.required.length?`${metric.found}/${metric.required.length}`:'n/a';
  for(const c of report.cases) lines.push(
    `${c.passed?'PASS':'FAIL'} ${c.id}: resources ${recall(c.recall.resources)}, prerequisites ${recall(c.recall.prerequisites)}, docs ${recall(c.recall.documentation)}; ${c.projection.bytes}/${c.request.maxBytes} bytes, ${c.projection.exactTokens}/${c.request.maxProjectionTokens} tokens.${c.issues.length?' '+c.issues.join(', '):''}`);
  return lines.join('\n');
}

/** Compare two explicitly reviewed versions with exactly the same case suite. */
export function compareContextEvaluations(baselineSnapshot:Snapshot,candidateSnapshot:Snapshot,reviewedCases:unknown) {
  const baseline=evaluateContext(baselineSnapshot,reviewedCases);
  const candidate=evaluateContext(candidateSnapshot,reviewedCases);
  // evaluateContext already requires the same suite project/example and validates any snapshot pin.
  if(baseline.suiteDigest!==candidate.suiteDigest) throw new Error('Evaluation suite changed during comparison.');
  const cases=baseline.cases.map((before,index)=>{
    const after=candidate.cases[index]!;
    if(before.id!==after.id) throw new Error('Evaluation cases changed during comparison.');
    const transition=before.passed?(after.passed?'passed':'regressed'):(after.passed?'recovered':'failing');
    const introducedIssues=difference(after.issues,before.issues);
    const resolvedIssues=difference(before.issues,after.issues);
    const newMissing={
      resources:difference(after.recall.resources.missing,before.recall.resources.missing),
      prerequisites:difference(after.recall.prerequisites.missing,before.recall.prerequisites.missing),
      documentation:difference(after.recall.documentation.missing,before.recall.documentation.missing),
    };
    const newExcludedSelected={
      resources:difference(after.excludedSelected.resources,before.excludedSelected.resources),
      documentation:difference(after.excludedSelected.documentation,before.excludedSelected.documentation),
    };
    const newPrerequisiteDrift={
      added:difference(after.scope.addedPrerequisites,before.scope.addedPrerequisites),
      removed:difference(after.scope.removedPrerequisites,before.scope.removedPrerequisites),
    };
    const newFailureEvidence=introducedIssues.length>0||
      Object.values(newMissing).some(ids=>ids.length>0)||
      Object.values(newExcludedSelected).some(ids=>ids.length>0)||
      Object.values(newPrerequisiteDrift).some(ids=>ids.length>0);
    return {
      id:before.id,transition,newFailureEvidence,
      baseline:before,candidate:after,introducedIssues,resolvedIssues,newMissing,newExcludedSelected,newPrerequisiteDrift,
      // Signed candidate-minus-baseline deltas on the same projection shape; size alone is not an accuracy judgment.
      projectionDelta:{
        bytes:after.projection.bytes-before.projection.bytes,
        exactTokens:after.projection.exactTokens-before.projection.exactTokens,
        fullBytes:after.projection.fullBytes-before.projection.fullBytes,
        fullExactTokens:after.projection.fullExactTokens-before.projection.fullExactTokens,
      },
    };
  });
  const newFailureEvidenceCases=cases.filter(c=>c.newFailureEvidence).map(c=>c.id);
  return {
    schema:'simcontext-context-comparison/v1' as const,evidence:'reviewed-metadata-known-answers-only' as const,
    suiteId:baseline.suiteId,suiteDigest:baseline.suiteDigest,project:baseline.project,
    baseline:{snapshotId:baseline.snapshotId,graphValid:baseline.graphValid,passedCases:baseline.passedCases},
    candidate:{snapshotId:candidate.snapshotId,graphValid:candidate.graphValid,passedCases:candidate.passedCases},
    totalCases:cases.length,regressedCases:cases.filter(c=>c.transition==='regressed').map(c=>c.id),
    recoveredCases:cases.filter(c=>c.transition==='recovered').map(c=>c.id),newFailureEvidenceCases,
    allPassed:candidate.allPassed && newFailureEvidenceCases.length===0,cases,
  };
}
export type ContextComparisonReport=ReturnType<typeof compareContextEvaluations>;

export function formatContextComparison(report:ContextComparisonReport):string {
  const signed=(n:number)=>n>0?`+${n}`:`${n}`;
  return [
    `Context comparison ${report.suiteId} (${report.project.id}): ${report.baseline.passedCases}/${report.totalCases} -> ${report.candidate.passedCases}/${report.totalCases} cases passed. ${report.allPassed?'PASS':'FAIL'} (local metadata only).`,
    ...report.cases.map(c=>`${c.transition.toUpperCase()} ${c.id}: ${signed(c.projectionDelta.bytes)} bytes, ${signed(c.projectionDelta.exactTokens)} tokens.${c.candidate.issues.length?' '+c.candidate.issues.join(', '):''}`),
  ].join('\n');
}

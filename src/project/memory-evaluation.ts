import {createHash} from 'node:crypto';
import {z} from 'zod';
import {ResourceId} from '../contracts/index.js';
import {WorkspaceInputs} from '../contracts/workspace.js';
import {countTokens} from '../context/tokens.js';
import {checkWorkspaceHandoffScope,selectTaskMemory} from './workspace-handoff.js';
import {projectRows} from './workspace.js';
import type {WorkspaceFreshnessSelection} from './workspace-freshness.js';

const Pin=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const Count=z.number().int().min(0).max(16);
const Case=z.strictObject({
  id:ResourceId,query:WorkspaceInputs.get_workspace_task_memory,
  expected:z.strictObject({relevant:Count,fresh:Count,returnedIds:z.array(ResourceId).max(16)}),
});
const Suite=z.strictObject({
  evaluationVersion:z.literal(1),suiteId:ResourceId,bundleId:Pin,handoffId:Pin,
  inventories:z.array(z.strictObject({moduleId:ResourceId,inventoryId:Pin})).min(2).max(8),
  cases:z.array(Case).min(1).max(16),
});
const order=<T extends {moduleId:string}>(rows:readonly T[])=>[...rows].sort((a,b)=>a.moduleId<b.moduleId?-1:a.moduleId>b.moduleId?1:0);
const unique=(values:readonly string[])=>new Set(values).size===values.length;

/** Known-answer regression gate for the same task memory projection as MCP.
 * One complete owned selected-byte check; exact reviewed input pins; no note
 * prose in reports. The baseline is all fresh reviewed rows, not a model call. */
export async function evaluateWorkspaceTaskMemory(bytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[],artifact:unknown,reviewedCases:unknown){
  const suite=Suite.parse(reviewedCases);
  if(!unique(suite.cases.map(c=>c.id))||!unique(suite.inventories.map(i=>i.moduleId)))throw new Error('Duplicate memory evaluation case or inventory.');
  for(const c of suite.cases){
    const e=c.expected;
    if(!unique(e.returnedIds)||e.fresh>e.relevant||e.returnedIds.length>e.fresh||e.returnedIds.length>c.query.maxRows)
      throw new Error('Impossible or duplicate memory expectation.');
  }
  const current=await checkWorkspaceHandoffScope(bytes,selections,artifact);
  const inventories=order(current.report.modules.map(m=>({moduleId:m.moduleId,inventoryId:m.inventoryId})));
  if(suite.bundleId!==current.bundle.bundleId||suite.handoffId!==current.check.handoffId||
    JSON.stringify(order(suite.inventories))!==JSON.stringify(inventories))
    throw new Error('Memory evaluation requires exact reviewed bundle, handoff and inventory pins.');
  const baselineJson=JSON.stringify(current.check.freshNotes);
  const baseline={rows:current.check.freshNotes.length,bytes:Buffer.byteLength(baselineJson,'utf8'),tokens:countTokens(baselineJson)};
  const cases=[...suite.cases].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(c=>{
    const selected=selectTaskMemory(current,c.query.rootIds),projected=projectRows(selected.candidates,c.query);
    const ids=projected.rows.map(n=>n.id),expected=c.expected,issues:string[]=[];
    if(selected.relevant!==expected.relevant)issues.push('relevant-count');
    if(selected.candidates.length!==expected.fresh)issues.push('fresh-count');
    if(JSON.stringify(ids)!==JSON.stringify(expected.returnedIds))issues.push('ordered-note-recall');
    if(projected.returnedRows>c.query.maxRows||projected.projectedBytes>c.query.maxBytes||projected.exactTokens>c.query.maxTokens)
      issues.push('row-budget');
    return {id:c.id,passed:issues.length===0,issues,relevant:selected.relevant,fresh:selected.candidates.length,
      withheldStaleOrMissing:selected.relevant-selected.candidates.length,
      requiredFound:expected.returnedIds.filter(id=>ids.includes(id)).length,requiredTotal:expected.returnedIds.length,
      projection:{rows:projected.returnedRows,bytes:projected.projectedBytes,tokens:projected.exactTokens,truncated:projected.truncated}};
  });
  return {schema:'simcontext-memory-evaluation/v1' as const,evidence:'reviewed-memory-known-answers-only' as const,
    baselineKind:'all-fresh-note-rows-array' as const,tokenMethod:'cl100k_base' as const,verifiedLive:false as const,atomicWorkspaceCheck:false as const,
    bundleId:suite.bundleId,handoffId:suite.handoffId,inventories,suiteId:suite.suiteId,
    suiteDigest:'sha256:'+createHash('sha256').update(JSON.stringify({...suite,inventories})).digest('hex'),
    checkedFiles:current.check.checkedFiles,baseline,totalCases:cases.length,passedCases:cases.filter(c=>c.passed).length,
    allPassed:cases.every(c=>c.passed),cases};
}

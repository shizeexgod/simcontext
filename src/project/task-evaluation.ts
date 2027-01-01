import {z} from 'zod';
import {createHash} from 'node:crypto';
import {ResourceId,SourceDeclarationSymbol} from '../contracts/index.js';
import {QualifiedWorkspaceId,WorkspaceInputs} from '../contracts/workspace.js';
import {countTokens} from '../context/tokens.js';
import {parseWorkspaceBundle} from './workspace-bundle.js';
import {createWorkspaceTaskBrief} from './task-brief.js';

const Pin=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const Declaration=z.strictObject({qualifiedResourceId:QualifiedWorkspaceId,
  name:SourceDeclarationSymbol.shape.name,startLine:SourceDeclarationSymbol.shape.startLine,endLine:SourceDeclarationSymbol.shape.endLine,
}).refine(s=>s.startLine<=s.endLine,'Invalid expected declaration span.');
const ids=z.array(QualifiedWorkspaceId).max(32);
const declarations=z.array(Declaration).max(32);
const Case=z.strictObject({id:ResourceId,
  rootIds:WorkspaceInputs.get_workspace_task_scope.shape.rootIds,
  declaration:WorkspaceInputs.search_workspace_task_declarations.pick({category:true,query:true}).optional(),
  maxBytes:z.number().int().min(512).max(8192),maxTokens:z.number().int().min(128).max(2048),
  expected:z.strictObject({
    relatedTotal:z.number().int().min(0).max(128),
    related:ids,excludedRelated:ids.default([]),
    declarations:declarations.default([]),excludedDeclarations:declarations.default([]),
    declarationMatches:z.number().int().min(0).max(2048).optional(),
  }),
});
const Suite=z.strictObject({evaluationVersion:z.literal(1),suiteId:ResourceId,bundleId:Pin,cases:z.array(Case).min(1).max(16)});
type Decl=z.output<typeof Declaration>;
const declKey=(row:Decl)=>JSON.stringify([row.qualifiedResourceId,row.name,row.startLine,row.endLine]);
const validSets=(required:string[],excluded:string[])=>new Set(required).size===required.length&&new Set(excluded).size===excluded.length&&required.every(id=>!excluded.includes(id));
const measure=(text:string)=>({bytes:Buffer.byteLength(text,'utf8'),tokens:countTokens(text)});
const sample={maxRows:32,maxBytes:8192,maxTokens:2048};
function validateCases(suite:z.output<typeof Suite>){
  if(new Set(suite.cases.map(c=>c.id)).size!==suite.cases.length)throw new Error('Duplicate task evaluation case.');
  for(const {expected,declaration} of suite.cases){
    if(!expected.related.length&&!expected.declarations.length)throw new Error('Every case needs a positive reviewed expectation.');
    if(!validSets(expected.related,expected.excludedRelated)||!validSets(expected.declarations.map(declKey),expected.excludedDeclarations.map(declKey)))
      throw new Error('Duplicate or contradictory expectations.');
    if(!declaration&&(expected.declarations.length||expected.excludedDeclarations.length||expected.declarationMatches!==undefined))
      throw new Error('Declaration expectations require a declaration search.');
    if(expected.related.length>expected.relatedTotal||expected.declarationMatches!==undefined&&expected.declarations.length>expected.declarationMatches)
      throw new Error('Impossible expected count.');
  }
}
type BriefData={
  related:{matched:number;rows:{qualifiedId:string}[]};
  declarations:{status:string;matched?:number;rows?:Decl[]};
};
/** Known-answer gate for compact task notes: checks expected emitted metadata and exact counts,
 * compares actual local serialization sizes, and never claims a model-quality/host-token result. */
export function evaluateWorkspaceTaskBrief(bundleBytes:Uint8Array,reviewedCases:unknown){
  const bundle=parseWorkspaceBundle(bundleBytes),suite=Suite.parse(reviewedCases);
  if(bundle.bundleId!==suite.bundleId)throw new Error('Evaluation cases must match the exact reviewed bundle.');
  validateCases(suite);
  const cases=[...suite.cases].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(c=>{
    const scope=bundle.view.taskScope({rootIds:c.rootIds,...sample});
    if(!scope.graphValid||!scope.scope)throw new Error('Task evaluation requires a valid reviewed graph.');
    const search=c.declaration&&scope.indexBindings.length?bundle.view.taskDeclarations({rootIds:c.rootIds,...c.declaration,...sample}):null;
    const baseline=measure(JSON.stringify({scope,...(search?{search}:{})}));
    const issues:string[]=[];
    let output:ReturnType<typeof createWorkspaceTaskBrief>;
    try{output=createWorkspaceTaskBrief(bundleBytes,{rootIds:c.rootIds,maxBytes:c.maxBytes,maxTokens:c.maxTokens,declaration:c.declaration});}
    catch{return {id:c.id,passed:false,issues:['brief-unavailable'],baseline,brief:null,requiredFound:0,requiredTotal:c.expected.related.length+c.expected.declarations.length};}
    // The note comes directly from the validated exporter. No external note is trusted.
    const data=JSON.parse(output.text) as BriefData;
    const related=new Set(data.related.rows.map(r=>r.qualifiedId)),found=new Set((data.declarations.rows??[]).map(declKey));
    const missingRelated=c.expected.related.filter(id=>!related.has(id));
    const missingDeclarations=c.expected.declarations.filter(row=>!found.has(declKey(row)));
    if(missingRelated.length)issues.push('related-recall');
    if(missingDeclarations.length)issues.push('declaration-recall');
    if(c.expected.excludedRelated.some(id=>related.has(id)))issues.push('excluded-related');
    if(c.expected.excludedDeclarations.some(row=>found.has(declKey(row))))issues.push('excluded-declaration');
    if(data.related.matched!==c.expected.relatedTotal)issues.push('related-count');
    if(c.expected.declarationMatches!==undefined&&(data.declarations.status!=='reviewed-static-syntax'||data.declarations.matched!==c.expected.declarationMatches))
      issues.push('declaration-count');
    if(output.bytes>c.maxBytes||output.tokens>c.maxTokens)issues.push('whole-file-budget');
    const requiredTotal=c.expected.related.length+c.expected.declarations.length;
    return {id:c.id,passed:issues.length===0,issues,baseline,brief:{bytes:output.bytes,tokens:output.tokens},
      requiredFound:requiredTotal-missingRelated.length-missingDeclarations.length,requiredTotal};
  });
  return {schema:'simcontext-task-evaluation/v1' as const,evidence:'reviewed-task-metadata-known-answers-only' as const,
    bundleId:bundle.bundleId,suiteId:suite.suiteId,suiteDigest:'sha256:'+createHash('sha256').update(JSON.stringify(suite)).digest('hex'),
    baselineKind:'bounded-api-report-serialization' as const,tokenMethod:'cl100k_base' as const,verifiedLive:false as const,totalCases:cases.length,passedCases:cases.filter(c=>c.passed).length,
    allPassed:cases.every(c=>c.passed),cases};
}

import {createHash} from 'node:crypto';
import {z} from 'zod';
import {ResourceId} from '../contracts/index.js';

const Hash=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const Revision=z.string().regex(/^(?:[a-f0-9]{40}|sha256:[a-f0-9]{64})$/);
const label=(max:number)=>z.string().min(1).max(max).refine(s=>!/[\u0000-\u001f\u007f]/.test(s)&&s.trim()===s);
const text=(max:number)=>z.string().min(1).max(max).refine(s=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s)&&s.trim()===s);
const Artifact=z.strictObject({id:ResourceId,sha256:Hash});
const Question=z.strictObject({key:ResourceId,question:text(500),accepted:z.array(label(300)).min(1).max(6)});
const Task=z.strictObject({id:ResourceId,task:text(1500),questions:z.array(Question).min(1).max(12),requiresSourceRead:z.boolean().default(false)});
const Suite=z.strictObject({
  hostEvaluationVersion:z.literal(1),suiteId:ResourceId,project:label(100),example:z.boolean(),
  sourceRevision:Revision,contextArtifacts:z.array(Artifact).min(1).max(8),trials:z.number().int().min(1).max(4),
  tasks:z.array(Task).min(1).max(12),
});
const Environment=z.strictObject({host:label(80),hostVersion:label(80),model:label(100),settingsDigest:Hash});
const Answer=z.strictObject({key:ResourceId,value:label(300)});
const TokenCount=z.number().int().min(0).max(100_000_000);
const Usage=z.discriminatedUnion('source',[
  z.strictObject({source:z.literal('unavailable')}),
  z.strictObject({source:z.literal('host-reported'),scope:z.literal('whole-session'),countingMethod:label(100),
    inputTokens:TokenCount.nullable(),outputTokens:TokenCount.nullable()})
    .refine(v=>v.inputTokens!==null||v.outputTokens!==null,'At least one measured counter is required.'),
]);
const Connector=z.discriminatedUnion('state',[
  z.strictObject({state:z.literal('unverified')}),
  z.strictObject({state:z.literal('absent')}),
  z.strictObject({state:z.literal('available'),successfulCalls:z.array(z.strictObject({tool:ResourceId,count:z.number().int().min(1).max(100000)})).max(32).nullable()}),
  z.strictObject({state:z.literal('failed'),reason:z.enum(['missing-server','startup-failed','tool-call-failed','unknown'])}),
]);
const Observation=z.strictObject({
  taskId:ResourceId,trial:z.number().int().min(1).max(4),mode:z.enum(['baseline','candidate']),
  promptDigest:Hash,sourceRevision:Revision,contextId:Hash.nullable(),environment:Environment,
  freshSession:z.boolean(),runId:ResourceId,order:z.number().int().min(1).max(2),
  answers:z.array(Answer).max(12),usage:Usage,
  connector:Connector.default({state:'unverified'}),sourceRead:z.enum(['observed','not-observed','unknown']).default('unknown'),
  toolCalls:z.number().int().min(0).max(100000).nullable(),elapsedMs:z.number().int().min(0).max(86400000).nullable(),
});
const Receipt=z.strictObject({hostReceiptVersion:z.literal(1),suiteDigest:Hash,example:z.boolean(),
  runs:z.array(Observation).max(96)});
type SuiteData=z.output<typeof Suite>;
type Run=z.output<typeof Observation>;
type TaskData=z.output<typeof Task>;
type UsageData=z.output<typeof Usage>;
const hash=(data:string|Uint8Array)=>'sha256:'+createHash('sha256').update(data).digest('hex');
const unique=(values:readonly string[])=>new Set(values).size===values.length;
const normalize=(s:string)=>s.normalize('NFC');
const order=(taskIndex:number,trial:number)=>((taskIndex+trial)%2)?['baseline','candidate'] as const:['candidate','baseline'] as const;
function parseSuite(input:unknown){
  const suite=Suite.parse(input);
  if(!unique(suite.tasks.map(t=>t.id))||!unique(suite.contextArtifacts.map(a=>a.id)))
    throw new Error('Duplicate benchmark task or context artifact.');
  for(const task of suite.tasks){
    if(!unique(task.questions.map(q=>q.key)))throw new Error('Duplicate benchmark question.');
    if(task.questions.some(q=>!unique(q.accepted.map(normalize))))throw new Error('Duplicate accepted answer.');
  }
  return suite;
}
function promptFor(suite:SuiteData,task:TaskData){
  // Both conditions receive exactly this text. The answer key is not included.
  return [
    'Read-only developer navigation task. Do not modify files or run the game.',
    'Use the supplied project revision and the tools available in this fresh session.',
    'Answer the questions using exact evidence; if you cannot determine an answer, omit that entry.',
    'Return only JSON: {"answers":[{"key":"question-key","value":"answer-string"}]}.',
    'Project: '+suite.project,'Source revision: '+suite.sourceRevision,'Task: '+task.task,
    ...(task.requiresSourceRead?['Verify the actual pinned source file, not only an index or inference.']:[]),
    ...task.questions.map(q=>q.key+': '+q.question),'',
  ].join('\n');
}
/** Prepare identical paired prompts and a counterbalanced run order, without any host/model calls. */
export function prepareHostEvaluation(input:unknown){
  const suite=parseSuite(input),suiteDigest=hash(JSON.stringify(suite));
  const artifacts=[...suite.contextArtifacts].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const contextId=hash(JSON.stringify(artifacts));
  const prompts=suite.tasks.map(task=>{const prompt=promptFor(suite,task);return {taskId:task.id,prompt,promptDigest:hash(prompt)};});
  const slots=suite.tasks.flatMap((task,i)=>Array.from({length:suite.trials},(_,j)=>
    order(i,j+1).map((mode,k)=>({taskId:task.id,trial:j+1,mode,order:k+1,
      promptDigest:prompts[i]!.promptDigest,sourceRevision:suite.sourceRevision,
      contextId:mode==='candidate'?contextId:null})))).flat();
  return {schema:'simcontext-host-evaluation-plan/v1' as const,
    evidence:'planned-offline-trials-no-host-execution' as const,suiteId:suite.suiteId,suiteDigest,
    project:suite.project,example:suite.example,sourceRevision:suite.sourceRevision,contextId,artifacts,prompts,slots,smokePair:{taskId:suite.tasks[0]!.id,trial:1},
    receiptTemplate:{hostReceiptVersion:1 as const,suiteDigest,example:suite.example,runs:[]}};
}
/** Verify explicitly supplied artifact bytes against the frozen candidate setup. No discovery. */
export function checkHostEvaluationArtifacts(input:unknown,selected:readonly {id:string;bytes:Uint8Array}[]){
  const plan=prepareHostEvaluation(input);
  if(selected.length!==plan.artifacts.length||!unique(selected.map(a=>a.id))||
    selected.some(a=>!plan.artifacts.some(pin=>pin.id===a.id)||a.bytes.length>2*1024*1024||!a.bytes.length))
    throw new Error('Choose exactly the pinned, bounded context artifacts.');
  const rows=plan.artifacts.map(pin=>{const observed=hash(selected.find(a=>a.id===pin.id)!.bytes);
    return {id:pin.id,matches:observed===pin.sha256,expected:pin.sha256,observed};});
  return {contextId:plan.contextId,verifiedLive:false as const,allMatch:rows.every(r=>r.matches),rows};
}
function score(task:TaskData,run:Run){
  const actual=new Map(run.answers.map(a=>[a.key,normalize(a.value)]));
  const missing=task.questions.filter(q=>!actual.has(q.key)).map(q=>q.key);
  const incorrect=task.questions.filter(q=>actual.has(q.key)&&!q.accepted.map(normalize).includes(actual.get(q.key)!)).map(q=>q.key);
  const unexpected=run.answers.filter(a=>!task.questions.some(q=>q.key===a.key)).map(a=>a.key);
  const sourceConfirmed=!task.requiresSourceRead||run.sourceRead==='observed';
  return {correct:task.questions.length-missing.length-incorrect.length,required:task.questions.length,
    passed:!missing.length&&!incorrect.length&&!unexpected.length&&sourceConfirmed,missing,incorrect,unexpected,
    sourceReadRequired:task.requiresSourceRead,sourceRead:run.sourceRead};
}
const sameEnvironment=(a:Run,b:Run)=>JSON.stringify(a.environment)===JSON.stringify(b.environment);
function measured(a:UsageData,b:UsageData,key:'inputTokens'|'outputTokens'){
  if(a.source!=='host-reported'||b.source!=='host-reported'||a.countingMethod!==b.countingMethod||
      a.scope!==b.scope||a[key]===null||b[key]===null)return null;
  return {method:a.countingMethod,baseline:a[key],candidate:b[key],delta:b[key]-a[key]};
}
const metric=(a:number|null,b:number|null)=>a===null||b===null?null:{baseline:a,candidate:b,delta:b-a};
/** Score frozen objective answers and compare only matched, operator-supplied
 * whole-session observations. This cannot attest that any host actually ran. */
export function evaluateHostReceipts(input:unknown,receiptInput:unknown){
  const suite=parseSuite(input),plan=prepareHostEvaluation(suite),receipt=Receipt.parse(receiptInput);
  if(receipt.suiteDigest!==plan.suiteDigest||receipt.example!==suite.example)
    throw new Error('Receipt does not match the exact frozen suite.');
  const runs=new Map<string,Run>();
  const key=(taskId:string,trial:number,mode:string)=>taskId+':'+trial+':'+mode;
  if(!unique(receipt.runs.map(r=>r.runId)))throw new Error('Duplicate host run identity.');
  for(const run of receipt.runs){
    if(!unique(run.answers.map(a=>a.key)))throw new Error('Duplicate answer key.');
    if(run.connector.state==='available'&&run.connector.successfulCalls!==null){
      const calls=run.connector.successfulCalls;
      if(!unique(calls.map(c=>c.tool))||run.toolCalls!==null&&calls.reduce((n,c)=>n+c.count,0)>run.toolCalls)
        throw new Error('Contradictory or duplicate connector call observations.');
    }
    const slot=plan.slots.find(s=>s.taskId===run.taskId&&s.trial===run.trial&&s.mode===run.mode);
    if(!slot||run.promptDigest!==slot.promptDigest||run.sourceRevision!==slot.sourceRevision||
      run.contextId!==slot.contextId||run.order!==slot.order)
      throw new Error('Host receipt does not match its frozen trial slot.');
    const k=key(run.taskId,run.trial,run.mode);
    if(runs.has(k))throw new Error('Duplicate trial observation.');
    runs.set(k,run);
  }
  const pairs=suite.tasks.flatMap(task=>Array.from({length:suite.trials},(_,i)=>{
    const trial=i+1,a=runs.get(key(task.id,trial,'baseline')),b=runs.get(key(task.id,trial,'candidate'));
    const baseline=a?score(task,a):null,candidate=b?score(task,b):null;
    const issues:string[]=[];
    if(!a||!b)issues.push('incomplete-pair');
    if(a&&b&&!sameEnvironment(a,b))issues.push('host-model-settings-mismatch');
    if(a&&!a.freshSession||b&&!b.freshSession)issues.push('session-not-fresh');
    if(a&&a.connector.state!=='absent')issues.push('baseline-connector-not-confirmed-absent');
    if(b&&b.connector.state!=='available')issues.push('candidate-connector-not-confirmed-available');
    const candidateUse=!b?'not-run':b.connector.state==='failed'?'setup-failed':
      b.connector.state!=='available'?'setup-unconfirmed':b.connector.successfulCalls===null?'trace-unavailable':
      b.connector.successfulCalls.length?'used':'not-used';
    const comparable=issues.length===0&&!!a&&!!b;
    const qualityRegression=baseline?.passed===true&&candidate?.passed===false||
      !!baseline&&!!candidate&&candidate.correct<baseline.correct;
    if(qualityRegression)issues.push('quality-regression');
    if(candidate&&!candidate.passed)issues.push('candidate-incorrect-or-unverified');
    if(candidate?.sourceReadRequired&&candidate.sourceRead!=='observed')issues.push('required-source-read-unconfirmed');
    return {taskId:task.id,trial,comparable,issues,baseline,candidate,qualityRegression,
      baselineConnector:a?.connector.state??'not-run',candidateUse,
      candidateSuccessfulCalls:b?.connector.state==='available'?b.connector.successfulCalls:null,
      // Omit all measurement deltas if the paired conditions were not controlled.
      environment:comparable?a!.environment:null,
      inputTokens:comparable?measured(a!.usage,b!.usage,'inputTokens'):null,
      outputTokens:comparable?measured(a!.usage,b!.usage,'outputTokens'):null,
      toolCalls:comparable?metric(a!.toolCalls,b!.toolCalls):null,
      elapsedMs:comparable?metric(a!.elapsedMs,b!.elapsedMs):null};
  }));
  // Aggregate only quality-preserved comparable pairs; keep diagnostic per-pair
  // values for failures, and never mix host/model/settings/counting methods.
  const aggregates=new Map<string,{environment:z.output<typeof Environment>,method:string,
    measure:'inputTokens'|'outputTokens',pairs:number,usedPairs:number,unusedPairs:number,traceUnknownPairs:number,baseline:number,candidate:number,delta:number}>();
  for(const pair of pairs)if(pair.comparable&&pair.environment&&pair.candidate?.passed&&!pair.qualityRegression)for(const measure of ['inputTokens','outputTokens'] as const){
    const m=pair[measure];if(!m)continue;
    const k=JSON.stringify([pair.environment,m.method,measure]);
    const agg=aggregates.get(k)??{environment:pair.environment,method:m.method,measure,pairs:0,usedPairs:0,unusedPairs:0,traceUnknownPairs:0,baseline:0,candidate:0,delta:0};
    agg.pairs++;if(pair.candidateUse==='used')agg.usedPairs++;else if(pair.candidateUse==='not-used')agg.unusedPairs++;else agg.traceUnknownPairs++;agg.baseline+=m.baseline;agg.candidate+=m.candidate;agg.delta+=m.delta;aggregates.set(k,agg);
  }
  return {schema:'simcontext-host-evaluation-report/v1' as const,evidence:'operator-supplied-observations-not-attested' as const,
    example:suite.example,verifiedHost:false as const,verifiedLive:false as const,
    suiteId:suite.suiteId,suiteDigest:plan.suiteDigest,contextId:plan.contextId,
    expectedPairs:pairs.length,comparablePairs:pairs.filter(p=>p.comparable).length,
    connectorUseCounts:{used:pairs.filter(p=>p.candidateUse==='used').length,notUsed:pairs.filter(p=>p.candidateUse==='not-used').length,
      traceUnavailable:pairs.filter(p=>p.candidateUse==='trace-unavailable').length,setupFailed:pairs.filter(p=>p.candidateUse==='setup-failed').length,
      setupUnconfirmed:pairs.filter(p=>p.candidateUse==='setup-unconfirmed').length,notRun:pairs.filter(p=>p.candidateUse==='not-run').length},
    complete:receipt.runs.length===plan.slots.length,qualityGatePassed:pairs.every(p=>p.comparable&&p.candidate?.passed&&!p.qualityRegression),
    totalBaselineCorrect:pairs.reduce((n,p)=>n+(p.baseline?.correct??0),0),
    totalCandidateCorrect:pairs.reduce((n,p)=>n+(p.candidate?.correct??0),0),
    expectedAnswerCount:suite.tasks.reduce((n,t)=>n+t.questions.length*suite.trials,0),
    aggregateScope:'quality-preserved-comparable-pairs-only' as const,aggregates:[...aggregates.values()],pairs};
}

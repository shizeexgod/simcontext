import {z} from 'zod';

const Count=z.number().int().min(0).max(100_000_000);
const SafeLabel=z.string().min(1).max(100).regex(/^[a-zA-Z0-9 ._:+/@-]+$/);
const Message=z.strictObject({id:SafeLabel,uncachedInput:Count,cacheRead:Count,cacheCreation:Count,output:Count});
const common={usageEvidenceVersion:z.literal(1),hostVersion:SafeLabel,completeObservation:z.boolean(),
  freshSession:z.boolean(),noDelegation:z.boolean(),counterSemanticsConfirmed:z.boolean()};
const Evidence=z.discriminatedUnion('format',[
  z.strictObject({...common,format:z.literal('claude-message-usage'),messages:z.array(Message).min(1).max(512)}),
  z.strictObject({...common,format:z.literal('codex-single-turn-usage'),completedTurns:z.number().int().min(0).max(1000),
    inputIncludesCached:z.boolean(),reportedInput:Count.nullable(),cachedInput:Count.nullable(),
    reportedOutput:Count.nullable(),reasoningOutput:Count.nullable()}),
]);
type Usage={source:'unavailable'}|{source:'host-reported';scope:'whole-session';countingMethod:string;inputTokens:number|null;outputTokens:number|null};
const unavailable={source:'unavailable'} as const;
const safeTotal=(n:number)=>Number.isSafeInteger(n)&&n<=100_000_000;

/**
 * Normalize only explicitly selected, redacted counters of a controlled fresh session.
 * No transcript parsing, process invocation, provider auth, or billing calculations.
 * Confirmation is an operator declaration, not verification of actual host activity.
 */
export function normalizeHostUsage(raw:unknown){
  const input=Evidence.parse(raw);
  const base={schema:'simcontext-normalized-host-usage/v1' as const,evidence:'operator-supplied-redacted-counters' as const,
    verifiedHost:false as const,hostVersion:input.hostVersion,format:input.format};
  const reject=(reason:string)=>({...base,usage:unavailable as Usage,reason,rawCounters:null});
  if(!input.completeObservation||!input.freshSession||!input.noDelegation||!input.counterSemanticsConfirmed)
    return reject('whole-session-scope-or-counter-definition-unconfirmed');
  if(input.format==='claude-message-usage'){
    const byId=new Map<string,z.output<typeof Message>>();
    for(const row of input.messages){
      const old=byId.get(row.id);
      if(old&&(old.uncachedInput!==row.uncachedInput||old.cacheRead!==row.cacheRead||
        old.cacheCreation!==row.cacheCreation||old.output!==row.output))
        return reject('conflicting-duplicate-message-counters');
      byId.set(row.id,row);
    }
    const totals={uncachedInput:0,cacheRead:0,cacheCreation:0,output:0};
    for(const row of byId.values()){
      totals.uncachedInput+=row.uncachedInput;totals.cacheRead+=row.cacheRead;
      totals.cacheCreation+=row.cacheCreation;totals.output+=row.output;
    }
    const total=totals.uncachedInput+totals.cacheRead+totals.cacheCreation;
    if(!safeTotal(total)||!safeTotal(totals.output))return reject('whole-session-counter-out-of-range');
    const usage:Usage={source:'host-reported',scope:'whole-session',countingMethod:'claude-unique-message-input-sum-v1',
      inputTokens:total,outputTokens:totals.output};
    return {...base,usage,reason:null,rawCounters:{...totals,uniqueMessages:byId.size,duplicateRows:input.messages.length-byId.size}};
  }
  if(input.completedTurns!==1||!input.inputIncludesCached)
    return reject('single-completed-turn-or-inclusive-input-unconfirmed');
  if(input.reportedInput===null&&input.reportedOutput===null)return reject('no-reported-input-or-output');
  if(input.cachedInput!==null&&(input.reportedInput===null||input.cachedInput>input.reportedInput))
    return reject('inconsistent-cached-input-component');
  if(input.reasoningOutput!==null&&(input.reportedOutput===null||input.reasoningOutput>input.reportedOutput))
    return reject('inconsistent-reasoning-output-component');
  const usage:Usage={source:'host-reported',scope:'whole-session',countingMethod:'codex-single-turn-reported-input-inclusive-v1',
    inputTokens:input.reportedInput,outputTokens:input.reportedOutput};
  return {...base,usage,reason:null,rawCounters:{reportedInput:input.reportedInput,cachedInput:input.cachedInput,
    reportedOutput:input.reportedOutput,reasoningOutput:input.reasoningOutput}};
}

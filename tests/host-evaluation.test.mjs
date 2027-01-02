import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,readdirSync,mkdirSync,realpathSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {prepareHostEvaluation,checkHostEvaluationArtifacts,evaluateHostReceipts,normalizeHostUsage,parseManifest,captureSourceInventory} from '../dist/index.js';
const example=new URL('../examples/csharp-pong-review/',import.meta.url);
const suitePath=fileURLToPath(new URL('host-evaluation-suite.json',example));
const suite=()=>JSON.parse(readFileSync(suitePath,'utf8'));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const hash=s=>'sha256:'+createHash('sha256').update(s).digest('hex');
const pins=()=>['manifest','inventory','index'].map(id=>({id,bytes:readFileSync(new URL(id+'.json',example))}));
const exec=args=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:15000});
function observations(s=suite()){
  const plan=prepareHostEvaluation(s);
  return {...plan.receiptTemplate,runs:plan.slots.map((slot,i)=>({...slot,runId:'synthetic-'+i,freshSession:true,
    environment:{host:'synthetic-host',hostVersion:'example',model:'synthetic-model',settingsDigest:hash('synthetic settings')},
    answers:s.tasks.find(t=>t.id===slot.taskId).questions.map(q=>({key:q.key,value:q.accepted[0]})),
    connector:slot.mode==='baseline'?{state:'absent'}:{state:'available',successfulCalls:[{tool:'search_source_declarations',count:1}]},
    sourceRead:slot.taskId==='body-verification'?'observed':'unknown',
    usage:{source:'host-reported',scope:'whole-session',countingMethod:'synthetic counter',inputTokens:slot.mode==='baseline'?1000:600,
      outputTokens:90},toolCalls:slot.mode==='baseline'?5:3,elapsedMs:slot.mode==='baseline'?2000:1500,
  }))};
}
test('frozen paired plan uses byte-identical prompts, counterbalanced order and no rubric values',()=>{
  const s=suite(),p=prepareHostEvaluation(s);
  assert.equal(p.slots.length,16);assert.equal(p.prompts.length,4);assert.equal(p.example,true);
  assert.deepEqual(p.smokePair,{taskId:'ball-reset',trial:1});
  for(const task of p.prompts){
    assert.equal(task.promptDigest,hash(task.prompt));
    assert.ok(!task.prompt.includes('logic/Ball.cs'));assert.ok(!task.prompt.includes('90-96'));assert.ok(!task.prompt.includes('"accepted"'));
    assert.equal(new Set(p.slots.filter(x=>x.taskId===task.taskId).map(x=>x.promptDigest)).size,1);
    assert.deepEqual(p.slots.filter(x=>x.taskId===task.taskId&&x.order===1).map(x=>x.mode).sort(),['baseline','candidate']);
  }
  assert.deepEqual(checkHostEvaluationArtifacts(s,pins()).rows.map(r=>r.matches),[true,true,true]);
  const drift=pins();drift[0].bytes=Buffer.concat([drift[0].bytes,Buffer.from('\n')]);
  assert.equal(checkHostEvaluationArtifacts(s,drift).allMatch,false);
  assert.throws(()=>checkHostEvaluationArtifacts(s,pins().slice(1)));
  assert.throws(()=>checkHostEvaluationArtifacts(s,[...pins().slice(1),pins()[1]]));
});
test('objective answer gate and synthetic whole-session counters remain explicitly unverified',()=>{
  const s=suite(),result=evaluateHostReceipts(s,observations(s));
  assert.equal(result.example,true);assert.equal(result.verifiedHost,false);assert.equal(result.verifiedLive,false);
  assert.equal(result.connectorUseCounts.used,8);assert.equal(result.expectedPairs,8);assert.equal(result.comparablePairs,8);assert.equal(result.qualityGatePassed,true);
  assert.equal(result.expectedAnswerCount,28);assert.equal(result.totalBaselineCorrect,28);assert.equal(result.totalCandidateCorrect,28);
  const input=result.aggregates.find(x=>x.measure==='inputTokens');
  assert.deepEqual([input.pairs,input.baseline,input.candidate,input.delta],[8,8000,4800,-3200]);
  const receipt=observations(s);receipt.runs.find(r=>r.mode==='candidate').answers[0].value='incorrect answer';
  const wrong=evaluateHostReceipts(s,receipt);
  assert.equal(wrong.qualityGatePassed,false);assert.equal(wrong.totalCandidateCorrect,27);
  const failed=wrong.pairs.find(p=>p.qualityRegression);
  assert.ok(failed.issues.includes('quality-regression'));assert.ok(!JSON.stringify(wrong).includes('incorrect answer'));
  assert.equal(wrong.aggregates.find(x=>x.measure==='inputTokens').pairs,7);
});
test('missing observations, unavailable counters, mismatched methods and different models cannot fabricate a comparison',()=>{
  const s=suite(),r=observations(s);
  r.runs.shift();const incomplete=evaluateHostReceipts(s,r);assert.equal(incomplete.complete,false);assert.equal(incomplete.qualityGatePassed,false);
  assert.equal(incomplete.comparablePairs,7);
  const mismatch=observations(s);mismatch.runs[0].environment.model='different';
  assert.equal(evaluateHostReceipts(s,mismatch).pairs[0].comparable,false);
  assert.equal(evaluateHostReceipts(s,mismatch).pairs[0].inputTokens,null);
  const reused=observations(s);reused.runs[0].freshSession=false;
  assert.equal(evaluateHostReceipts(s,reused).qualityGatePassed,false);
  const unmeasured=observations(s);unmeasured.runs.forEach(o=>o.usage={source:'unavailable'});
  const missing=evaluateHostReceipts(s,unmeasured);assert.equal(missing.qualityGatePassed,true);assert.deepEqual(missing.aggregates,[]);
  const counters=observations(s);counters.runs[0].usage.countingMethod='another counter';
  assert.equal(evaluateHostReceipts(s,counters).pairs[0].inputTokens,null);
  const different=observations(s);different.runs.filter(o=>o.taskId==='ball-reset').forEach(o=>o.environment.model='other-synthetic');
  const aggregates=evaluateHostReceipts(s,different).aggregates.filter(a=>a.measure==='inputTokens');
  assert.equal(aggregates.length,2);assert.deepEqual(aggregates.map(a=>a.pairs).sort(),[2,6]);
});
test('frozen receipts refuse changed prompt, revision, context, ordering, duplicated answers and unknown runs',()=>{
  const s=suite();
  for(const mutate of [
    r=>r.suiteDigest=hash('other'),r=>r.example=false,r=>r.runs[0].promptDigest=hash('other'),
    r=>r.runs[0].sourceRevision='a'.repeat(40),r=>r.runs[0].contextId=hash('other'),
    r=>r.runs[0].order=3,r=>r.runs[0].answers.push(r.runs[0].answers[0]),
    r=>r.runs.push({...r.runs[0],runId:'another-id'}),r=>r.runs[0].taskId='unknown',
    r=>r.runs[0].usage.inputTokens=-1,r=>r.runs[0].usage.scope='final-turn',
  ]){const r=observations(s);mutate(r);assert.throws(()=>evaluateHostReceipts(s,r));}
  const duplicate=suite();duplicate.tasks[0].questions.push(duplicate.tasks[0].questions[0]);assert.throws(()=>prepareHostEvaluation(duplicate));
  // A changed answer rubric cannot reuse receipts even when the prompt is identical.
  const changed=suite(),r=observations(changed);changed.tasks[0].questions[0].accepted=['alternate'];
  assert.throws(()=>evaluateHostReceipts(changed,r));
});
test('installed CLI verifies exact artifacts, prepares safe new files, grades receipts and refuses overwrite',()=>{
  const temp=mkdtempSync(join(tmpdir(),'simcontext-host-eval-')),out=join(temp,'trials'),receipt=join(temp,'observations.json');
  try{
    const check=exec(['--check-host-evaluation-artifacts',suitePath,...['manifest','index','inventory'].flatMap(id=>[id,fileURLToPath(new URL(id+'.json',example))])]);
    assert.equal(check.status,0,check.stderr);assert.equal(JSON.parse(check.stdout).allMatch,true);
    const plan=exec(['--prepare-host-evaluation',suitePath,out]);assert.equal(plan.status,0,plan.stderr);
    assert.deepEqual(readdirSync(out).sort(),['receipt-template.json','task-ball-reset.txt','task-body-verification.txt','task-ready-navigation.txt','task-ready-spans.txt','trial-plan.json']);
    const prompt=readFileSync(join(out,'task-ball-reset.txt'),'utf8');
    assert.equal(hash(prompt),prepareHostEvaluation(suite()).prompts[0].promptDigest);
    assert.equal(exec(['--prepare-host-evaluation',suitePath,out]).status,1);
    assert.equal(readFileSync(join(out,'task-ball-reset.txt'),'utf8'),prompt);
    writeFileSync(receipt,JSON.stringify(observations()));
    const graded=exec(['--evaluate-host-receipts',suitePath,receipt]);assert.equal(graded.status,0,graded.stderr);assert.equal(JSON.parse(graded.stdout).qualityGatePassed,true);
    writeFileSync(receipt,readFileSync(join(out,'receipt-template.json')));
    const empty=exec(['--evaluate-host-receipts',suitePath,receipt]);assert.equal(empty.status,2,empty.stderr);assert.equal(JSON.parse(empty.stdout).comparablePairs,0);
  }finally{rmSync(temp,{recursive:true,force:true});}
});

test('connector availability, actual use and source-read are distinct operator observations',()=>{
  const s=suite(),r=observations(s);
  const first=r.runs.find(o=>o.mode==='candidate');first.connector.successfulCalls=[];
  const second=r.runs.filter(o=>o.mode==='candidate')[1];second.connector.successfulCalls=null;
  const offered=evaluateHostReceipts(s,r);
  assert.equal(offered.qualityGatePassed,true);
  assert.deepEqual(offered.connectorUseCounts,{used:6,notUsed:1,traceUnavailable:1,setupFailed:0,setupUnconfirmed:0,notRun:0});
  const metrics=offered.aggregates.find(a=>a.measure==='inputTokens');
  assert.deepEqual([metrics.pairs,metrics.usedPairs,metrics.unusedPairs,metrics.traceUnknownPairs],[8,6,1,1]);
  // A tool offered but unused remains in the original comparison, not cherry-picked away.
  first.connector={state:'failed',reason:'startup-failed'};
  const unavailable=evaluateHostReceipts(s,r);
  assert.equal(unavailable.qualityGatePassed,false);assert.equal(unavailable.comparablePairs,7);
  assert.equal(unavailable.connectorUseCounts.setupFailed,1);assert.equal(unavailable.pairs[0].inputTokens,null);
  const old=observations(s);delete old.runs.find(o=>o.mode==='baseline').connector;
  assert.equal(evaluateHostReceipts(s,old).qualityGatePassed,false);
  const noRead=observations(s);noRead.runs.find(o=>o.mode==='candidate'&&o.taskId==='body-verification').sourceRead='unknown';
  const unverified=evaluateHostReceipts(s,noRead);assert.equal(unverified.qualityGatePassed,false);
  assert.ok(unverified.pairs.some(p=>p.issues.includes('required-source-read-unconfirmed')));
  // Perfect strings do not prove the method body was actually checked.
  assert.equal(unverified.totalCandidateCorrect,28);
  const contradictory=observations(s);contradictory.runs.find(o=>o.mode==='candidate').connector.successfulCalls[0].count=999;
  assert.throws(()=>evaluateHostReceipts(s,contradictory),/Contradictory/);
});


const scope={usageEvidenceVersion:1,hostVersion:'fixture-1',completeObservation:true,freshSession:true,noDelegation:true,counterSemanticsConfirmed:true};
test('Claude redacted unique-message counters include cache components once and fail closed on conflicting duplicate',()=>{
 const row={id:'message-1',uncachedInput:110,cacheRead:1200,cacheCreation:300,output:20};
 const evidence={...scope,format:'claude-message-usage',messages:[row,{...row},{id:'message-2',uncachedInput:10,cacheRead:100,cacheCreation:0,output:15}]};
 const normalized=normalizeHostUsage(evidence);
 assert.deepEqual(normalized.usage,{source:'host-reported',scope:'whole-session',countingMethod:'claude-unique-message-input-sum-v1',inputTokens:1720,outputTokens:35});
 assert.deepEqual(normalized.rawCounters,{uncachedInput:120,cacheRead:1300,cacheCreation:300,output:35,uniqueMessages:2,duplicateRows:1});
 assert.equal(normalized.verifiedHost,false);assert.ok(!JSON.stringify(normalized).includes('message-1'));
 const conflicting=structuredClone(evidence);conflicting.messages[1].output=21;
 assert.deepEqual(normalizeHostUsage(conflicting).usage,{source:'unavailable'});
 for(const flag of ['freshSession','completeObservation','noDelegation','counterSemanticsConfirmed'])
   assert.equal(normalizeHostUsage({...evidence,[flag]:false}).usage.source,'unavailable');
 assert.throws(()=>normalizeHostUsage({...evidence,transcript:'private data not accepted'}));
});
test('Codex reported inclusive input is not increased by cache, partial or contradictory scope is unavailable',()=>{
 const evidence={...scope,format:'codex-single-turn-usage',completedTurns:1,inputIncludesCached:true,
   reportedInput:2000,cachedInput:1600,reportedOutput:100,reasoningOutput:40};
 const normalized=normalizeHostUsage(evidence);assert.deepEqual(normalized.usage,{source:'host-reported',scope:'whole-session',countingMethod:'codex-single-turn-reported-input-inclusive-v1',inputTokens:2000,outputTokens:100});
 for(const change of [{completedTurns:2},{inputIncludesCached:false},{cachedInput:2001},{reasoningOutput:101},{reportedInput:null},{counterSemanticsConfirmed:false}])
   assert.equal(normalizeHostUsage({...evidence,...change}).usage.source,'unavailable');
 assert.equal(normalizeHostUsage({...evidence,reportedInput:null,cachedInput:null}).usage.inputTokens,null);
 const s=suite(),receipt=observations(s);receipt.runs[0].usage=normalized.usage;
 receipt.runs[1].usage=normalizeHostUsage({...evidence,reportedInput:1800}).usage;
 assert.deepEqual(evaluateHostReceipts(s,receipt).pairs[0].inputTokens,{method:normalized.usage.countingMethod,baseline:2000,candidate:1800,delta:-200});
 const local=mkdtempSync(join(tmpdir(),'simcontext-usage-'));
 try{
  const path=join(local,'redacted.json');writeFileSync(path,JSON.stringify(evidence));
  const result=exec(['--normalize-host-usage',path]);assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout),normalized);
  writeFileSync(path,JSON.stringify({...evidence,completedTurns:0}));
  const unknown=exec(['--normalize-host-usage',path]);assert.equal(unknown.status,2);assert.equal(JSON.parse(unknown.stdout).usage.source,'unavailable');
  writeFileSync(path,JSON.stringify({...evidence,rawTranscript:'not permitted'}));
  const invalid=exec(['--normalize-host-usage',path]);assert.equal(invalid.status,1);assert.equal(invalid.stdout,'');
 }finally{rmSync(local,{recursive:true,force:true});}
});


test('smoke kit isolates byte-identical selected source, keeps rubric out, and starts guarded candidate MCP', {timeout:60000},async()=>{
 const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-smoke-')));
 try{
  const root=join(dir,'source');mkdirSync(root);mkdirSync(join(root,'logic'));
  const body='public class Ball {\n    public int ResetBall() => 4;\n}\n';
  writeFileSync(join(root,'logic','Ball.cs'),body);writeFileSync(join(root,'unselected.txt'),'not selected');
  const license=join(dir,'LICENSE.md');writeFileSync(license,'Fixture copyright and license\n');
  const m={manifestVersion:1,project:{id:'smoke-fixture',name:'Smoke fixture',sdkVersion:'example',example:true},
    resources:[{id:'ball',kind:'shared',version:'1',description:'Reviewed ball',dependencies:[]}],documentation:[],
    config:{name:'fixture',tickRate:20,maxPlayers:2,resources:['ball']},policy:{tickRate:{min:10,max:60},maxPlayers:{min:1,max:4}}};
  const snap=parseManifest(Buffer.from(JSON.stringify(m))),files={sourceFilesVersion:1,project:{id:'smoke-fixture',example:true},snapshotId:snap.snapshotId,
    files:[{id:'ball-code',resourceId:'ball',path:'logic/Ball.cs'}]};
  const inventory=await captureSourceInventory(snap,root,files);
  // Pinned output from the actual C# parser on this exact authored fixture.
  // The installed smoke test must run without any optional parser installed.
  const index={indexVersion:2,project:{id:'smoke-fixture',example:true},
    snapshotId:'sha256:748e8ead43e870b68a53c423079cf3f97db373538149fd3fbf2b726bfba3cd1e',
    inventoryId:'sha256:7227f0c6a4e316e2c09127c5e9da771177f70ea5a8552977a5b7dc5054297d5f',
    parserVersion:'csharp-wasm-0.3.1',files:[{id:'ball-code',resourceId:'ball',language:'csharp',
      digest:'sha256:3f3080193e7cc0dba0e0b0a66a57f2194ccfad6ef352e8aa0716b53fee203eea',bytes:55,symbols:[
        {name:'Ball',kind:'class',container:null,exported:true,startLine:1,endLine:3},
        {name:'ResetBall',kind:'method',container:'Ball',exported:true,startLine:2,endLine:2}]}],
    indexId:'sha256:1b78c3f3da734a9d5a81e35b58651ef3bf597c6b058aa51355b54bf6f12f48e3'};
  const selected=[['manifest',m],['inventory',inventory],['index',index]].map(([id,value])=>({id,bytes:Buffer.from(JSON.stringify(value))}));
  const paths=selected.map(({id,bytes})=>{const p=join(dir,id+'.json');writeFileSync(p,bytes);return p;});
  const s={hostEvaluationVersion:1,suiteId:'smoke-fixture',project:'Smoke fixture',example:true,sourceRevision:'a'.repeat(40),
    contextArtifacts:selected.map(({id,bytes})=>({id,sha256:hash(bytes)})),trials:1,tasks:[{id:'find-reset',task:'Find declaration',
      questions:[{key:'line',question:'What declaration line?',accepted:['2']}]}]};
  const suiteFile=join(dir,'suite.json');writeFileSync(suiteFile,JSON.stringify(s));
  const out=join(dir,'kit'),args=['--prepare-host-smoke-kit',suiteFile,root,...paths,license,out];
  const done=exec(args);assert.equal(done.status,0,done.stderr);const report=JSON.parse(done.stdout);
  assert.equal(report.modelInvocations,0);assert.equal(report.verifiedHost,false);assert.equal(report.rubricCopied,false);
  for(const arm of ['baseline','candidate']){
    assert.deepEqual(readdirSync(join(out,arm)).sort(),['LICENSE.txt','logic']);
    assert.equal(readFileSync(join(out,arm,'logic','Ball.cs'),'utf8'),body);
    assert.equal(readFileSync(join(out,arm,'LICENSE.txt'),'utf8'),'Fixture copyright and license\n');
  }
  const prompt=readFileSync(join(out,'operator','smoke-prompt.txt'),'utf8');
  assert.equal(hash(prompt),report.promptDigest);assert.ok(!prompt.includes('"accepted"'));
  assert.equal(JSON.parse(readFileSync(join(out,'operator','smoke-plan.json'))).slots.length,2);
  const preview=JSON.parse(readFileSync(join(out,'operator','MCP-preview.json'))).mcpServers['simcontext-smoke'];
  const client=new Client({name:'smoke-kit-test',version:'1.0.0'});
  try{
    await client.connect(new StdioClientTransport(preview));
    const result=await client.callTool({name:'search_source_declarations',arguments:{query:'Ball.ResetBall'}});
    assert.equal(result.isError??false,false);assert.equal(result.structuredContent.data.matches[0].startLine,2);
  }finally{await client.close();}
  assert.equal(exec(args).status,1);
  assert.equal(exec([...args.slice(0,-1),join(root,'nested')]).status,1);
  writeFileSync(join(out,'candidate','logic','Ball.cs'),body+'\n');
  assert.equal(exec(preview.args.slice(1)).status,1); // refusal returns before serving stdio
  assert.equal(readFileSync(join(out,'baseline','logic','Ball.cs'),'utf8'),body);
  const drift=join(dir,'drift');writeFileSync(join(root,'logic','Ball.cs'),body+'\n');
  assert.equal(exec([...args.slice(0,-1),drift]).status,1);assert.equal(existsSync(drift),false);
  writeFileSync(join(root,'logic','Ball.cs'),body);
  writeFileSync(paths[2],Buffer.concat([readFileSync(paths[2]),Buffer.from('\n')]));
  assert.equal(exec([...args.slice(0,-1),drift]).status,1);assert.equal(existsSync(drift),false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

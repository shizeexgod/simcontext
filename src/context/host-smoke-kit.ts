import {createHash} from 'node:crypto';
import {constants,lstatSync,mkdirSync,realpathSync,writeFileSync} from 'node:fs';
import {open} from 'node:fs/promises';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepareHostEvaluation,checkHostEvaluationArtifacts} from './host-evaluation.js';
import {parseManifest} from '../project/manifest.js';
import {inspectReviewedInventory,inventoryForSnapshot,parseSourceInventoryJson} from '../source/inventory.js';
import {parseSourceNavigationJson,createSourceNavigationLookup} from '../source/navigation.js';
import {createGuardedManifestContext} from '../adapters/guarded.js';

const inside=(root:string,path:string)=>{const r=relative(root,path);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep));};
const hash=(bytes:Uint8Array)=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
/** The caller explicitly chooses the license, and is responsible for its applicability.
 * Copy bounded exact bytes for attribution; never infer license rights from its text. */
async function readLicense(path:string){
  const file=resolve(path),prior=lstatSync(file),limit=64*1024;
  if(!prior.isFile()||prior.isSymbolicLink()||prior.nlink!==1||prior.size<1||prior.size>limit||realpathSync.native(file)!==file)
    throw new Error('Choose a canonical regular source license file.');
  const handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const before=await handle.stat();
    if(!before.isFile()||before.dev!==prior.dev||before.ino!==prior.ino||before.nlink!==1||before.size!==prior.size)
      throw new Error('Selected license changed.');
    const buf=Buffer.alloc(limit+1);let offset=0;
    while(offset<buf.length){const result=await handle.read(buf,offset,buf.length-offset,offset);if(!result.bytesRead)break;offset+=result.bytesRead;}
    const after=await handle.stat();
    if(offset!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)
      throw new Error('Selected license changed.');
    const bytes=buf.subarray(0,offset);new TextDecoder('utf-8',{fatal:true}).decode(bytes);return bytes;
  }finally{await handle.close();}
}

/** Create a local controlled smoke-pair kit, not a host sandbox or a model runner.
 * The same reviewed source bytes are captured once and written to both arms.
 * No rubric, expected answers or context artifacts are placed in either workspace. */
export async function prepareHostSmokeKit(suiteInput:unknown,sourceRoot:string,selected:{
  manifest:Uint8Array;inventory:Uint8Array;index:Uint8Array;licensePath:string;
},outputDirectory:string){
  const plan=prepareHostEvaluation(suiteInput),source=resolve(sourceRoot),out=resolve(outputDirectory);
  const checkDestination=()=>{
    if(realpathSync.native(source)!==source||!lstatSync(source).isDirectory()||inside(source,out)||realpathSync.native(dirname(out))!==dirname(out))
      throw new Error('Choose canonical source and a new output directory outside it.');
    try{lstatSync(out);throw new Error('Choose a new output directory.');}
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  };
  checkDestination();
  // Own copies of the exact pins; do not copy the suite or answer key.
  const manifest=Buffer.from(selected.manifest),inventoryBytes=Buffer.from(selected.inventory),indexBytes=Buffer.from(selected.index);
  const pins=checkHostEvaluationArtifacts(suiteInput,[{id:'manifest',bytes:manifest},{id:'inventory',bytes:inventoryBytes},{id:'index',bytes:indexBytes}]);
  if(!pins.allMatch)throw new Error('Pinned context artifacts do not match the frozen suite.');
  const snapshot=parseManifest(manifest),inventory=inventoryForSnapshot(snapshot,parseSourceInventoryJson(inventoryBytes)),index=parseSourceNavigationJson(indexBytes);
  if(snapshot.manifest.project.example!==plan.example)throw new Error('Suite and selected manifest example status differ.');
  createSourceNavigationLookup(snapshot,inventory,index); // validate binding without loading a parser
  // Reject configuration files and executable/script types outside the selected C# or JS/TS syntax scope.
  // The selected source may itself contain arbitrary code; never execute it.
  if(inventory.files.some(f=>!/\.(?:cs|ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(f.path)||
      f.path.split('/').some(part=>part.startsWith('.'))||f.path.toLowerCase()==='license.txt'))
    throw new Error('Smoke kit supports explicit ordinary reviewed source files only.');
  const license=await readLicense(selected.licensePath),captured=new Map<string,Buffer>();
  // Exact local byte check; bounded inventory API retains only reviewed files.
  await inspectReviewedInventory(snapshot,source,inventory,(choice,content)=>{captured.set(choice.path,Buffer.from(content));});
  if(captured.size!==inventory.files.length)throw new Error('Incomplete source capture.');
  checkDestination();mkdirSync(out);
  const baseline=join(out,'baseline'),candidate=join(out,'candidate'),context=join(out,'context'),operator=join(out,'operator');
  for(const dir of [baseline,candidate,context,operator])mkdirSync(dir);
  for(const workspace of [baseline,candidate]){
    for(const [path,bytes] of captured){
      const target=join(workspace,...path.split('/'));
      mkdirSync(dirname(target),{recursive:true});writeFileSync(target,bytes,{flag:'wx'});
    }
    writeFileSync(join(workspace,'LICENSE.txt'),license,{flag:'wx'});
    await createGuardedManifestContext(workspace,snapshot,inventory);
  }
  // Verify navigation and exact candidate bytes together using the normal startup boundary.
  await createGuardedManifestContext(candidate,snapshot,inventory,{sourceNavigation:{inventory,index}});
  for(const [name,bytes] of [['manifest.json',manifest],['inventory.json',inventoryBytes],['index.json',indexBytes]] as const)
    writeFileSync(join(context,name),bytes,{flag:'wx'});
  const save=(path:string,data:unknown)=>writeFileSync(path,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
  const prompt=plan.prompts.find(p=>p.taskId===plan.smokePair.taskId)!;
  writeFileSync(join(operator,'smoke-prompt.txt'),prompt.prompt,{flag:'wx'});
  const slots=plan.slots.filter(s=>s.taskId===plan.smokePair.taskId&&s.trial===plan.smokePair.trial);
  save(join(operator,'smoke-plan.json'),{schema:'simcontext-host-smoke-plan/v1',suiteDigest:plan.suiteDigest,
    contextId:plan.contextId,slots,sourceRevision:plan.sourceRevision,operatorControlsRequired:true,
    workspaces:{baseline:'baseline',candidate:'candidate'},prompt:'operator/smoke-prompt.txt'});
  save(join(operator,'receipt-template.json'),plan.receiptTemplate);
  const cli=fileURLToPath(new URL('../cli/index.js',import.meta.url));
  save(join(operator,'MCP-preview.json'),{mcpServers:{'simcontext-smoke':{command:process.execPath,args:[cli,'--guarded-manifest',candidate,
    join(context,'manifest.json'),join(context,'inventory.json'),'--source-navigation',join(context,'inventory.json'),join(context,'index.json')]}}});
  const report={schema:'simcontext-host-smoke-kit/v1' as const,evidence:'offline-pinned-reviewed-source-and-context' as const,
    verifiedHost:false as const,verifiedLive:false as const,hostConfigured:false as const,modelInvocations:0,
    suiteDigest:plan.suiteDigest,contextId:plan.contextId,sourceRevision:plan.sourceRevision,inventoryId:inventory.inventoryId,
    promptDigest:prompt.promptDigest,smokePair:plan.smokePair,selectedFiles:inventory.files.length,licenseDigest:hash(license),
    identicalSelectedBytes:true as const,rubricCopied:false as const,operatorIsolationRequired:true as const,
    outputs:{baseline:'baseline',candidate:'candidate',context:'context',plan:'operator/smoke-plan.json',
      prompt:'operator/smoke-prompt.txt',receipt:'operator/receipt-template.json',preview:'operator/MCP-preview.json'}};
  save(join(operator,'preparation.json'),report);return report;
}

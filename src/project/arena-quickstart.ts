import {constants,copyFileSync,lstatSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkInstallation} from '../doctor/check.js';
import {generateWorkspaceMemoryInspectorHtml} from '../inspector/workspace.js';
import {exportWorkspaceMemoryObsidianVault} from '../obsidian/workspace.js';
import {parseManifest} from './manifest.js';
import {prepareWorkspaceContext} from './prepare-workspace.js';
import {captureWorkspaceHandoff,createGuardedWorkspaceMemoryContext} from './workspace-handoff.js';
import {createGuardedWorkspaceMemoryTaskBrief} from './task-brief.js';
import {parseWorkspacePlanJson} from './workspace.js';

const fixture=fileURLToPath(new URL('../../examples/arena-quickstart/',import.meta.url));
const selectedFiles=[
  'arena/Arena.tscn','arena/Decor.tres','arena/SpawnRules.tres','arena/project.godot',
  'server/src/controller.ts','server/src/rules.ts','server/src/telemetry.ts',
  'context/arena-manifest.json','context/arena-files.json','context/server-manifest.json',
  'context/server-files.json','context/workspace-plan.json','context/workspace-notes.json',
] as const;
const owns=(root:string,path:string)=>{
  const local=relative(root,path);
  return local===''||(!isAbsolute(local)&&local!=='..'&&!local.startsWith('..'+sep));
};
/** Original authored public fixture. Explicit files only; no engine, model,
 * host configuration modification or source project execution. */
export async function runArenaQuickstart(directory:string,index=false){
  const out=resolve(directory),root=realpathSync.native(fixture);
  const canonical=()=>{
    if(realpathSync.native(dirname(out))!==dirname(out)||owns(root,out))throw new Error('Choose a new canonical directory outside the example.');
    try{lstatSync(out);throw new Error('Choose a new directory.');}
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  };
  canonical();
  if(index&&!(await checkInstallation()).features['ts-js'])throw new Error('Optional TypeScript 5.9.3 is required for --index.');
  // Read only shipped explicit inputs before creating the new output.
  for(const name of selectedFiles){const f=join(root,name);if(realpathSync.native(f)!==f||!lstatSync(f).isFile())throw new Error('Incomplete shipped quickstart.');}
  canonical();mkdirSync(out);
  for(const dir of ['arena','server','server/src','context'])mkdirSync(join(out,dir));
  for(const name of selectedFiles)copyFileSync(join(root,name),join(out,name),constants.COPYFILE_EXCL);
  const read=(name:string)=>readFileSync(join(out,name));
  const json=(name:string)=>JSON.parse(read(name).toString('utf8')) as unknown;
  const save=(name:string,data:unknown)=>writeFileSync(join(out,name),JSON.stringify(data,null,2)+'\n',{encoding:'utf8',flag:'wx'});
  const plan=parseWorkspacePlanJson(read('context/workspace-plan.json'));
  const selections=['arena','server'].map(moduleId=>({moduleId,root:join(out,moduleId),
    snapshot:parseManifest(read('context/'+moduleId+'-manifest.json')),sourceFiles:json('context/'+moduleId+'-files.json'),
    ...(index&&moduleId==='server'?{navigationFileIds:['controller-file','rules-file','telemetry-file']}:{})}));
  const prepared=await prepareWorkspaceContext(plan,selections,join(out,'prepared'));
  const bundle=read('prepared/workspace.bundle.json');
  const guarded=selections.map(({moduleId,root})=>({moduleId,root,inventory:json('prepared/module-'+moduleId+'.inventory.json')}));
  const handoff=await captureWorkspaceHandoff(bundle,guarded,json('context/workspace-notes.json'));
  save('memory.json',handoff);
  const {memory}=await createGuardedWorkspaceMemoryContext(bundle,guarded,handoff);
  const task=memory({rootIds:['arena/arena'],maxRows:16,maxBytes:8192,maxTokens:2048});
  // Known-answer gate on the authored fixture: exclude unrelated/mixed notes.
  if(JSON.stringify(task.rows.map(n=>n.id))!==JSON.stringify(['scene-contract','rule-contract'])||task.withheldStaleOrMissing!==0)
    throw new Error('Quickstart known-answer memory gate failed.');
  const brief=await createGuardedWorkspaceMemoryTaskBrief(bundle,guarded,handoff,{rootIds:['arena/arena'],format:'json',maxBytes:8192,maxTokens:2048});
  writeFileSync(join(out,'task-context.json'),brief.text,{encoding:'utf8',flag:'wx'});
  const studio=await generateWorkspaceMemoryInspectorHtml(bundle,guarded,handoff);
  writeFileSync(join(out,'Studio.html'),studio.html,{encoding:'utf8',flag:'wx'});
  const vault=await exportWorkspaceMemoryObsidianVault(bundle,guarded,handoff,join(out,'Obsidian-Vault'));
  // This is a local preview; the operator can copy the entry after review.
  // No host is discovered or configured.
  const cli=fileURLToPath(new URL('../cli/index.js',import.meta.url));
  save('MCP-preview.json',{mcpServers:{'simcontext-workspace-guarded':{command:process.execPath,
    args:[cli,'--guarded-workspace-bundle',join(out,'prepared/workspace.bundle.json'),'--task-scope','--memory',join(out,'memory.json'),
      ...guarded.flatMap(m=>[m.moduleId,m.root,join(out,'prepared/module-'+m.moduleId+'.inventory.json')])]}}});
  const report={schema:'simcontext-arena-quickstart/v1' as const,example:true as const,verifiedLive:false as const,verifiedEngine:false as const,
    bundleId:prepared.bundleId,checkedFiles:prepared.checkedFiles,coveredResources:prepared.coveredResources,
    indexedFiles:prepared.modules.reduce((n,m)=>n+m.indexedFiles,0),knownAnswerPassed:true as const,
    relevantNoteIds:task.rows.map(n=>n.id),noteRowTokens:task.exactTokens,noteRowBytes:task.projectedBytes,
    taskContextTokens:brief.tokens,taskContextBytes:brief.bytes,tokenMethod:task.tokenMethod,
    outputs:{memory:'memory.json',bundle:'prepared/workspace.bundle.json',task:'task-context.json',studio:'Studio.html',vault:'Obsidian-Vault',mcpPreview:'MCP-preview.json'},
    vaultFiles:vault.files,modelInvocations:0,hostConfigured:false as const};
  save('Quickstart.json',report);return report;
}

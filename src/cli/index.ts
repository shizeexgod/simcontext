#!/usr/bin/env node
import { prepareUnityEditorContext,loadUnityEditorPreviousKit } from '../adapters/unity/prepare-editor-context.js';
import {runArenaQuickstart} from '../project/arena-quickstart.js';
import { prepareHostSmokeKit } from '../context/host-smoke-kit.js';
import { normalizeHostUsage } from '../context/host-usage.js';
import { prepareHostEvaluation, checkHostEvaluationArtifacts, evaluateHostReceipts } from '../context/host-evaluation.js';
import { checkInstallation, DOCTOR_FEATURES, type DoctorFeature } from '../doctor/check.js';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createWorkspaceServer } from '../mcp/workspace.js';
import { createServer } from '../mcp/server.js';
import { DemoAdapter } from '../adapters/demo.js';
import { SnapshotAdapter } from '../adapters/snapshot.js';
import { checkGuardedManifest, createGuardedManifestContext, ManifestGuardError } from '../adapters/guarded.js';
import { loadManifest, readExplicitJson } from '../project/manifest.js';
import { captureSourceNavigation, refreshSourceNavigation, searchSourceNavigation, parseSourceNavigationJson, SourceParserUnavailableError, CSharpParserUnavailableError } from '../source/navigation.js';
import { captureSourceInventory, checkSourceInventory, parseSourceInventoryJson } from '../source/inventory.js';
import { captureHandoff, checkHandoff, parseHandoffJson } from '../handoff/reviewed.js';
import { evaluateContext, formatContextEvaluation, parseContextEvaluationJson, compareContextEvaluations, formatContextComparison } from '../context/evaluation.js';
import { compareSnapshots, SnapshotComparisonError } from '../project/diff.js';
import { exportReviewedGodot,GodotExportError } from '../adapters/godot/native.js';
import { checkGuardedGodotContext,createGuardedGodotContext } from '../adapters/godot/guarded-context.js';
import { prepareGodotContext,loadGodotPreviousContext } from '../adapters/godot/prepare-context.js';
import { prepareUnityContext } from '../adapters/unity/prepare-context.js';
import { captureUnityTextExport, UnityTextParserUnavailableError } from '../adapters/unity/text-capture.js';
import { loadUnityExport } from '../adapters/unity/reviewed-export.js';
import { prepareUnrealContext,checkGuardedUnrealContext,createGuardedUnrealContext } from '../adapters/unreal/prepared-context.js';
import { loadUnrealExport } from '../adapters/unreal/reviewed-export.js';
import { parseUnityEditorCapture, compareUnityEvidence } from '../adapters/unity/editor-capture.js';
import { captureUnityAssetRevision, checkUnityAssetRevision, parseUnityAssetRevisionJson, validateUnityAssetRevision } from '../adapters/unity/asset-revision.js';
import { createGuardedUnityContext, UnityGuardError } from '../adapters/unity/guarded-context.js';
import { checkWorkspacePlan, analyzeWorkspaceImpact, parseWorkspacePlanJson, createWorkspaceView, type WorkspaceSelection, type ReviewedWorkspacePlan, type WorkspaceNavigationSelection } from '../project/workspace.js';
import { compareWorkspaceBundles,type WorkspaceRevisionInventorySelection } from '../project/workspace-diff.js';
import { checkWorkspaceFreshness, createGuardedWorkspaceContext, WorkspaceFreshnessError, type WorkspaceFreshnessSelection } from '../project/workspace-freshness.js';
import {prepareWorkspaceContext,type WorkspacePreparationSelection} from '../project/prepare-workspace.js';
import { evaluateWorkspaceTaskMemory } from '../project/memory-evaluation.js';
import { evaluateWorkspaceTaskBrief } from '../project/task-evaluation.js';
import { createWorkspaceTaskBrief, createGuardedWorkspaceTaskBrief, createGuardedWorkspaceMemoryTaskBrief } from '../project/task-brief.js';
import {captureWorkspaceHandoff,checkWorkspaceHandoff,updateWorkspaceHandoff,createGuardedWorkspaceMemoryContext} from '../project/workspace-handoff.js';
import { createWorkspaceRevisionBrief } from '../project/revision-brief.js';
import { MAX_WORKSPACE_BUNDLE_BYTES,serializeWorkspaceBundle,loadWorkspaceBundle,parseWorkspaceBundle } from '../project/workspace-bundle.js';
import { analyzeGraph } from '../project/graph.js';
import { generateWorkspaceInspectorHtml,generateWorkspaceRevisionInspectorHtml,generateWorkspaceTaskInspectorHtml,generateWorkspaceFreshnessInspectorHtml,generateWorkspaceMemoryInspectorHtml } from '../inspector/workspace.js';
import { generateInspectorHtml } from '../inspector/generate.js';
import { exportWorkspaceObsidianVault, exportWorkspaceMemoryObsidianVault } from '../obsidian/workspace.js';
import { exportObsidianVault, ObsidianDestinationError } from '../obsidian/export.js';
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const helpText = `Usage: simcontext <command> [arguments]

Start here
  --version                                    Installed package version
  --help                                       This command overview
  --doctor [--require <feature>]               Local parser readiness (no project scan)
  --check-manifest <manifest.json>             Validate selected metadata
  --host-config <manifest.json>                Preview local MCP settings
  --capture-guarded-manifest-handoff <root> <manifest> <inventory> <reviewed-notes.json>
  --capture-guarded-unity-handoff <root> <reviewed-export> <revision> <reviewed-notes.json>
  --check-guarded-manifest <root> <manifest> <inventory> [--allow-partial-coverage]
  --guarded-manifest-host-config <root> <manifest> <inventory> [--allow-partial-coverage] [--source-navigation <inventory> <index>] [--handoff <json> [--revision <sha>]]
  --guarded-manifest <root> <manifest> <inventory> [--allow-partial-coverage] [--source-navigation <inventory> <index>] [--handoff <json> [--revision <sha>]]
  --demo | --manifest <manifest.json>          Read-only MCP stdio (waits for a client)

Reviewed source and context
  --capture-source <manifest> <root> <files.json>
  --check-source <manifest> <root> <files.json> <inventory.json>
  --index-source <manifest> <root> <inventory.json>
  --refresh-source-index <before-manifest> <before-inventory> <before-index> <manifest> <root> <inventory> <new-index.json>
  --search-source <manifest> <inventory.json> <index.json> <query>
  --capture-handoff <manifest> <notes.json> [--source-inventory <inventory.json>]
  --check-handoff <manifest> <handoff.json> [sourceRevision] [--source-inventory <inventory.json>]
  --evaluate-context <manifest> <cases.json> [--text]
  --compare-context <before> <after> <cases.json> [--text]
  --normalize-host-usage <redacted-counters.json>
  --prepare-host-smoke-kit <suite.json> <canonical-source-root> <manifest.json> <inventory.json> <index.json> <license-file> <new-directory>
  --prepare-host-evaluation <suite.json> <new-directory>
  --check-host-evaluation-artifacts <suite.json> <artifact-id> <file.json> ...
  --evaluate-host-receipts <suite.json> <receipt.json>
  --diff <before.json> <after.json>

Portable workspaces
  --check-workspace <plan.json> <module> <manifest> ...
  --workspace-impact <plan.json> <module/resource> <module> <manifest> ...
  --workspace <plan.json> <module> <manifest> ...
  --workspace-host-config <plan.json> <module> <manifest> ...
  --inspect-workspace <plan.json> <new-output.html> <module> <manifest> ...
  --export-workspace-bundle <plan.json> <new-bundle.json> <module> <manifest> ...
  --quickstart-arena <new-directory> [--index]
  --prepare-workspace-context <plan.json> <new-directory> [--previous-bundle <bundle.json>] <module> <root> <manifest> <source-files> ... [--index-module <module> <file-id> ...]
  --guarded-workspace-bundle-host-config <bundle.json> [--allow-partial-coverage] [--baseline <before.json>] [--baseline-inventory <module> <json> ...] [--task-scope] [--memory <handoff.json>] <module> <root> <inventory.json> ...
  --guarded-workspace-bundle <bundle.json> [--allow-partial-coverage] [--baseline <before.json>] [--baseline-inventory <module> <json> ...] [--task-scope] [--memory <handoff.json>] <module> <root> <inventory.json> ...
  --capture-workspace-handoff <bundle.json> <reviewed-notes.json> <new-handoff.json> <module> <root> <inventory> ...
  --check-workspace-handoff <bundle.json> <handoff.json> <module> <root> <inventory> ...
  --update-workspace-handoff <bundle.json> <prior-handoff.json> <reviewed-updates.json> <new-handoff.json> <module> <root> <inventory> ...
  --evaluate-workspace-task-memory <bundle.json> <handoff.json> <cases.json> <module> <root> <inventory> ...
  --check-workspace-freshness <bundle.json> [--allow-partial-coverage] <module> <root> <inventory.json> ...
  --check-workspace-bundle <bundle.json>
  --workspace-bundle-host-config <bundle.json> [--baseline <before.json>] [--task-scope]
  --workspace-bundle <bundle.json> [--baseline <before.json>] [--task-scope]
  --diff-workspace-bundles <before.json> <after.json> [--before-inventory <module> <json> ... --after-inventory <module> <json> ...]
  --workspace-task-scope <bundle.json> <module/resource> ...
  --evaluate-workspace-task-brief <bundle.json> <cases.json>
  --export-workspace-task-brief <bundle.json> <new-output.json|.md> <module/resource> ... [--declarations <category> <query>] [--max-bytes <n>] [--max-tokens <n>]
  --export-workspace-task-brief ... [--memory <reviewed-handoff.json>] --guarded-modules <module> <root> <inventory> ...
  --workspace-task-declarations <bundle.json> <category> <query> <module/resource> ...
  --inspect-workspace-freshness <bundle.json> <new-output.html> [--allow-partial-coverage] <module> <root> <inventory> ...
  --inspect-workspace-memory <bundle.json> <handoff.json> <new-output.html> [--include-fresh-prose] <module> <root> <inventory> ...
  --inspect-workspace-bundle <bundle.json> <new-output.html> [--baseline <before.json>] [--task-roots <module/resource> ...]

Adapters and visualization
  --export-godot <canonical-project-root> <reviewed-selection.json> <new-context.json>
  --check-guarded-godot-context <canonical-project-root> <prepared-kit>
  --guarded-godot-context-host-config <canonical-project-root> <prepared-kit> [--handoff <json> [--revision <sha>]]
  --guarded-godot-context <canonical-project-root> <prepared-kit> [--handoff <json> [--revision <sha>]]
  --prepare-godot-context <canonical-project-root> <reviewed-selection.json> <new-directory> [--index-csharp]
  --refresh-godot-context <canonical-project-root> <reviewed-selection.json> <prior-kit> <new-directory> [--index-csharp]
  --prepare-unreal-context <canonical-root> <reviewed-export.json> <reviewed-files.json> <new-directory>
  --check-guarded-unreal-context <canonical-root> <prepared-kit>
  --guarded-unreal-context-host-config <canonical-root> <prepared-kit> [--handoff <json> [--revision <sha>]]
  --guarded-unreal-context <canonical-root> <prepared-kit> [--handoff <json> [--revision <sha>]]
  --import-unreal <reviewed-export.json>        Reviewed package manifest; no Editor launch
  --check-unreal-export <reviewed-export.json>  Separate hard/soft package evidence
  --import-unity <reviewed-export.json>
  --check-unity-editor-capture <editor-capture.json>
  --extract-unity-editor-export <editor-capture.json>
  --compare-unity-evidence <editor-capture.json> <reviewed-text.json>
  --capture-unity-asset-revision <canonical-root> <reviewed-export.json>
  --check-unity-asset-revision <canonical-root> <current-reviewed-export.json> <baseline.json>
  --guarded-unity-host-config <root> <reviewed-export.json> <baseline.json> [--allow-partial] [--source-navigation <inventory> <index>] [--handoff <json> [--revision <sha>]]
  --guarded-unity <root> <reviewed-export.json> <baseline.json> [--allow-partial] [--source-navigation <inventory> <index>] [--handoff <json> [--revision <sha>]]
  --capture-unity-text <canonical-root> <selection.json> <new-reviewed-candidate.json>
  --prepare-unity-editor-context <canonical-root> <editor-capture.json> <new-directory> [--index] [--allow-partial]
  --refresh-unity-editor-context <canonical-root> <new-capture.json> <prior-kit> <new-directory> [--index] [--allow-partial]
  --prepare-unity-context <canonical-root> <reviewed-export.json> <new-directory>
  --inspect <manifest.json> [new-output.html]
  --obsidian <manifest.json> [new-vault-directory]
  --export-workspace-obsidian <bundle.json> <new-vault-directory>
  --export-workspace-memory-obsidian <bundle.json> <handoff.json> <new-vault-directory> [--include-fresh-prose] <module> <root> <inventory> ...

See the local package README and docs for explicit module/index configuration
and optional parser setup. No arguments starts the synthetic demo MCP server.
MCP tools are read-only; CLI exports use selected or documented default destinations.
`;

async function sourceArtifact(path:string|undefined):Promise<unknown>{
  return path===undefined?undefined:parseSourceInventoryJson(await readExplicitJson(path));
}
// Optional current marker followed by an explicit inventory file; no arbitrary tool paths.
function handoffTail(tail:string[],positionalRevision:boolean):{revision?:string,sourcePath?:string}{
  let revision:string|undefined,sourcePath:string|undefined;
  const rest=[...tail];
  if(rest[0]&&rest[0]!=='--source-inventory'){
    if(positionalRevision) revision=rest.shift();
    else if(rest.shift()==='--revision') revision=rest.shift();
    if(!revision) throw new Error('Invalid handoff revision arguments.');
  }
  if(rest.length){
    if(rest.shift()!=='--source-inventory'||rest.length!==1||!rest[0]) throw new Error('Invalid handoff inventory arguments.');
    sourcePath=rest.shift();
  }
  return {...(revision?{revision}:{}),...(sourcePath?{sourcePath}:{})};
}
async function workspaceSelections(tail:string[],plan:ReviewedWorkspacePlan):Promise<WorkspaceSelection[]>{
  if(tail.length<4||tail.length>16||tail.length%2!==0)throw new Error('Choose 2–8 explicit module/manifest pairs.');
  const ids=tail.filter((_,i)=>i%2===0);
  if(ids.length!==plan.modules.length||new Set(ids).size!==ids.length||ids.some(id=>!plan.modules.some(m=>m.id===id)))
    throw new Error('Choose exactly the reviewed module IDs.');
  const selections:WorkspaceSelection[]=[];
  for(let i=0;i<tail.length;i+=2){
    if(!tail[i]||!tail[i+1])throw new Error('Choose explicit module and manifest.');
    selections.push({moduleId:tail[i]!,snapshot:await loadManifest(tail[i+1]!)});
  }
  return selections;
}
async function workspaceArtifacts(tail:string[],plan:ReviewedWorkspacePlan){
    const sourceAt=tail.indexOf('--module-source');
    const navigationArgs=sourceAt<0?[]:tail.splice(sourceAt);
    if(navigationArgs.length%4!==0||navigationArgs.length>32)throw new Error('Invalid reviewed module source arguments.');
    const navigationPaths:{moduleId:string;inventoryPath:string;indexPath:string}[]=[];
    for(let i=0;i<navigationArgs.length;i+=4){
      const [flag,moduleId,inventoryPath,indexPath]=navigationArgs.slice(i,i+4);
      if(flag!=='--module-source'||!moduleId||!inventoryPath||!indexPath||!plan.modules.some(m=>m.id===moduleId)||
        navigationPaths.some(n=>n.moduleId===moduleId))throw new Error('Select distinct known reviewed source modules.');
      navigationPaths.push({moduleId,inventoryPath:resolve(inventoryPath),indexPath:resolve(indexPath)});
    }
    const selections=await workspaceSelections(tail,plan);
    const navigation:WorkspaceNavigationSelection[]=[];
    for(const n of navigationPaths) navigation.push({moduleId:n.moduleId,inventory:await sourceArtifact(n.inventoryPath),
      index:parseSourceNavigationJson(await readExplicitJson(n.indexPath))});
    return {tail,selections,navigation,navigationPaths};
}
async function workspaceByteSelections(rest:string[]){
  if(rest.length<6||rest.length>24||rest.length%3!==0||rest.some(arg=>!arg||arg.startsWith('--')))
    throw new Error('Select explicit module/root/inventory triplets.');
  const selections:WorkspaceFreshnessSelection[]=[],paths:string[]=[];
  for(let i=0;i<rest.length;i+=3){
    const moduleId=rest[i]!,root=resolve(rest[i+1]!),inventoryPath=resolve(rest[i+2]!);
    selections.push({moduleId,root,inventory:parseSourceInventoryJson(await readExplicitJson(inventoryPath))});
    paths.push(moduleId,root,inventoryPath);
  }
  return {selections,paths};
}
try {
  if(args.length===1&&(args[0]==='--version'||args[0]==='-v')){
    const info=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8')) as {version?:unknown};
    if(typeof info.version!=='string'||!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(info.version))
      throw new Error('Invalid installed package version.');
    console.log(info.version);
  } else if(args[0]==='--doctor'&&(args.length===1||args.length===3&&args[1]==='--require'&&DOCTOR_FEATURES.includes(args[2] as DoctorFeature))){
    const report=await checkInstallation();
    console.log(JSON.stringify(report,null,2));
    if(!report.node.supported||args[2]&&!report.features[args[2] as DoctorFeature])process.exitCode=2;
  } else if(args.length===1&&(args[0]==='--help'||args[0]==='-h')){
    console.log(helpText.trimEnd());
  } else if (!args.length || (args.length === 1 && args[0] === '--demo')) {
    serveStdio(() => createServer(new DemoAdapter()));
  } else if(args[0]==='--normalize-host-usage'&&args[1]&&args.length===2){
    const result=normalizeHostUsage(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readExplicitJson(args[1]))));
    console.log(JSON.stringify(result,null,2));if(result.usage.source==='unavailable')process.exitCode=2;
  } else if(args[0]==='--prepare-host-smoke-kit'&&args.length===8&&args[1]&&args[2]&&args[3]&&args[4]&&args[5]&&args[6]&&args[7]){
    const suite=parseContextEvaluationJson(await readExplicitJson(args[1]));
    const report=await prepareHostSmokeKit(suite,args[2],{manifest:await readExplicitJson(args[3]),inventory:await readExplicitJson(args[4]),
      index:await readExplicitJson(args[5]),licensePath:args[6]},args[7]);console.log(JSON.stringify(report,null,2));
  } else if(args[0]==='--prepare-host-evaluation'&&args[1]&&args[2]&&args.length===3){
    const suite=parseContextEvaluationJson(await readExplicitJson(args[1])),plan=prepareHostEvaluation(suite);
    const directory=resolve(args[2]);
    const files=[{name:'trial-plan.json',content:JSON.stringify({...plan,prompts:plan.prompts.map(({taskId,promptDigest})=>({taskId,promptDigest}))},null,2)+'\n'},
      {name:'receipt-template.json',content:JSON.stringify(plan.receiptTemplate,null,2)+'\n'},
      ...plan.prompts.map(p=>({name:'task-'+p.taskId+'.txt',content:p.prompt}))];
    mkdirSync(directory); // no existing dirs/symlinks
    for(const f of files)writeFileSync(join(directory,f.name),f.content,{encoding:'utf8',flag:'wx'});
    console.log(JSON.stringify({suiteDigest:plan.suiteDigest,contextId:plan.contextId,plannedRuns:plan.slots.length,verifiedHost:false}));
  } else if(args[0]==='--check-host-evaluation-artifacts'&&args[1]&&args.length>=4&&args.length<=18&&args.length%2===0){
    const suite=parseContextEvaluationJson(await readExplicitJson(args[1])),selected=[];
    for(let i=2;i<args.length;i+=2)selected.push({id:args[i]!,bytes:await readExplicitJson(args[i+1]!,MAX_WORKSPACE_BUNDLE_BYTES)});
    const result=checkHostEvaluationArtifacts(suite,selected);console.log(JSON.stringify(result,null,2));
    if(!result.allMatch)process.exitCode=2;
  } else if(args[0]==='--evaluate-host-receipts'&&args[1]&&args[2]&&args.length===3){
    const result=evaluateHostReceipts(parseContextEvaluationJson(await readExplicitJson(args[1])),
      JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readExplicitJson(args[2],MAX_WORKSPACE_BUNDLE_BYTES))));
    console.log(JSON.stringify(result,null,2));if(!result.qualityGatePassed)process.exitCode=2;
  } else if(args[0]==='--check-guarded-godot-context'&&args[1]&&args[2]&&args.length===3){
    const report=await checkGuardedGodotContext(args[1],args[2]);console.log(JSON.stringify(report,null,2));if(!report.ready)process.exitCode=2;
  } else if((args[0]==='--guarded-godot-context'||args[0]==='--guarded-godot-context-host-config')&&args[1]&&args[2]){
    const root=resolve(args[1]),kit=resolve(args[2]);let handoffPath:string|undefined,sourceRevision:string|undefined;
    for(let i=3;i<args.length;i++){
      if(args[i]==='--handoff'&&!handoffPath&&args[i+1]&&!args[i+1]!.startsWith('--'))handoffPath=resolve(args[++i]!);
      else if(args[i]==='--revision'&&!sourceRevision&&args[i+1]&&!args[i+1]!.startsWith('--'))sourceRevision=args[++i]!;
      else throw new GodotExportError('Invalid guarded Godot startup options.');
    }
    if(sourceRevision&&!handoffPath)throw new GodotExportError('Choose a handoff for its revision marker.');
    const handoff=handoffPath?{artifact:parseHandoffJson(await readExplicitJson(handoffPath)),...(sourceRevision?{sourceRevision}:{})}:undefined;
    const guarded=await createGuardedGodotContext(root,kit,handoff?{handoff}:{});
    if(args[0]==='--guarded-godot-context')serveStdio(()=>createServer(guarded.adapter));
    else console.log(JSON.stringify({mcpServers:{'simcontext-godot':{command:process.execPath,args:[fileURLToPath(import.meta.url),
      '--guarded-godot-context',root,kit,...(handoffPath?['--handoff',handoffPath]:[]),...(sourceRevision?['--revision',sourceRevision]:[])]}}},null,2));
  } else if(args[0]==='--prepare-godot-context'&&args[1]&&args[2]&&args[3]&&(args.length===4||args.length===5&&args[4]==='--index-csharp')){
    const report=await prepareGodotContext(args[1],args[2],args[3],{indexCSharp:args[4]==='--index-csharp'});console.log(JSON.stringify(report,null,2));
  } else if(args[0]==='--refresh-godot-context'&&args[1]&&args[2]&&args[3]&&args[4]&&(args.length===5||args.length===6&&args[5]==='--index-csharp')){
    const previous=await loadGodotPreviousContext(args[3],args[1],args[4]);
    const report=await prepareGodotContext(args[1],args[2],args[4],{previous,indexCSharp:args[5]==='--index-csharp'});
    console.log(JSON.stringify(report,null,2));
  } else if(args[0]==='--export-godot'&&args[1]&&args[2]&&args[3]&&args.length===4){
    const exported=await exportReviewedGodot(args[1],args[2],args[3]);
    console.log(exported.report?JSON.stringify(exported.report,null,2):'Wrote reviewed Godot resource manifest.');
  } else if((args[0]==='--capture-guarded-manifest-handoff'||args[0]==='--capture-guarded-unity-handoff')&&args.length===5&&args[1]&&args[2]&&args[3]&&args[4]){
    const notes=parseHandoffJson(await readExplicitJson(args[4]));
    if(args[0]==='--capture-guarded-manifest-handoff'){
      const snapshot=await loadManifest(args[2]),inventory=parseSourceInventoryJson(await readExplicitJson(args[3]));
      await createGuardedManifestContext(resolve(args[1]),snapshot,inventory);
      console.log(JSON.stringify(captureHandoff(snapshot,notes,inventory),null,2));
    }else{
      const metadata=await readExplicitJson(args[2]),raw=parseUnityAssetRevisionJson(await readExplicitJson(args[3],MAX_WORKSPACE_BUNDLE_BYTES));
      const revision=validateUnityAssetRevision(raw);
      await createGuardedUnityContext(resolve(args[1]),metadata,raw);
      console.log(JSON.stringify(captureHandoff(revision.selected.snapshot,notes,revision.inventory),null,2));
    }
  } else if(args[0]==='--check-guarded-manifest'&&args[1]&&args[2]&&args[3]&&(args.length===4||(args.length===5&&args[4]==='--allow-partial-coverage'))){
    const report=await checkGuardedManifest(resolve(args[1]),await loadManifest(args[2]),
      parseSourceInventoryJson(await readExplicitJson(args[3])),{allowPartialCoverage:args[4]==='--allow-partial-coverage'});
    console.log(JSON.stringify(report,null,2));if(!report.ready)process.exitCode=2;
  } else if(args[0]==='--check-guarded-manifest'){
    throw new ManifestGuardError('Invalid guarded manifest check options.');
  } else if((args[0]==='--guarded-manifest'||args[0]==='--guarded-manifest-host-config')&&args[1]&&args[2]&&args[3]){
    const root=resolve(args[1]),manifest=resolve(args[2]),baseline=resolve(args[3]);
    let allowPartialCoverage=false,navPaths:string[]|undefined,handoffPath:string|undefined,sourceRevision:string|undefined;
    for(let i=4;i<args.length;i++){
      if(args[i]==='--allow-partial-coverage'&&!allowPartialCoverage)allowPartialCoverage=true;
      else if(args[i]==='--source-navigation'&&!navPaths&&args[i+1]&&args[i+2]&&!args[i+1]!.startsWith('--')&&!args[i+2]!.startsWith('--'))
        navPaths=[resolve(args[++i]!),resolve(args[++i]!)];
      else if(args[i]==='--handoff'&&!handoffPath&&args[i+1]&&!args[i+1]!.startsWith('--'))handoffPath=resolve(args[++i]!);
      else if(args[i]==='--revision'&&!sourceRevision&&args[i+1]&&!args[i+1]!.startsWith('--'))sourceRevision=args[++i]!;
      else throw new ManifestGuardError('Invalid guarded manifest startup options.');
    }
    if(sourceRevision&&!handoffPath)throw new ManifestGuardError('Choose a handoff for its revision marker.');
    const handoff=handoffPath?{artifact:parseHandoffJson(await readExplicitJson(handoffPath)),...(sourceRevision?{sourceRevision}:{})}:undefined;
    const sourceNavigation=navPaths?{
      inventory:parseSourceInventoryJson(await readExplicitJson(navPaths[0]!)),
      index:parseSourceNavigationJson(await readExplicitJson(navPaths[1]!))
    }:undefined;
    const guarded=await createGuardedManifestContext(root,await loadManifest(manifest),
      parseSourceInventoryJson(await readExplicitJson(baseline)),{allowPartialCoverage,...(sourceNavigation?{sourceNavigation}:{}),...(handoff?{handoff}:{})});
    if(args[0]==='--guarded-manifest')serveStdio(()=>createServer(guarded.adapter));
    else console.log(JSON.stringify({mcpServers:{'simcontext-guarded':{command:process.execPath,
      args:[fileURLToPath(import.meta.url),'--guarded-manifest',root,manifest,baseline,...(allowPartialCoverage?['--allow-partial-coverage']:[]),
        ...(navPaths?['--source-navigation',...navPaths]:[]),...(handoffPath?['--handoff',handoffPath]:[]),...(sourceRevision?['--revision',sourceRevision]:[])]}}},null,2));
  } else if((args[0]==='--guarded-unity'||args[0]==='--guarded-unity-host-config')&&args[1]&&args[2]&&args[3]){
    const root=resolve(args[1]),metadata=resolve(args[2]),baseline=resolve(args[3]);
    let allowPartial=false,navPaths:string[]|undefined,handoffPath:string|undefined,sourceRevision:string|undefined;
    for(let i=4;i<args.length;i++){
      if(args[i]==='--allow-partial'&&!allowPartial)allowPartial=true;
      else if(args[i]==='--source-navigation'&&!navPaths&&args[i+1]&&args[i+2]&&!args[i+1]!.startsWith('--')&&!args[i+2]!.startsWith('--'))
        navPaths=[resolve(args[++i]!),resolve(args[++i]!)];
      else if(args[i]==='--handoff'&&!handoffPath&&args[i+1]&&!args[i+1]!.startsWith('--'))handoffPath=resolve(args[++i]!);
      else if(args[i]==='--revision'&&!sourceRevision&&args[i+1]&&!args[i+1]!.startsWith('--'))sourceRevision=args[++i]!;
      else throw new UnityGuardError('Invalid guarded Unity startup options.');
    }
    if(sourceRevision&&!handoffPath)throw new UnityGuardError('Choose a handoff for its revision marker.');
    const handoff=handoffPath?{artifact:parseHandoffJson(await readExplicitJson(handoffPath)),...(sourceRevision?{sourceRevision}:{})}:undefined;
    const sourceNavigation=navPaths?{
      inventory:parseSourceInventoryJson(await readExplicitJson(navPaths[0]!)),
      index:parseSourceNavigationJson(await readExplicitJson(navPaths[1]!))
    }:undefined;
    const guarded=await createGuardedUnityContext(root,await readExplicitJson(metadata),
      parseUnityAssetRevisionJson(await readExplicitJson(baseline,MAX_WORKSPACE_BUNDLE_BYTES)),{allowPartial,...(sourceNavigation?{sourceNavigation}:{}),...(handoff?{handoff}:{})});
    if(args[0]==='--guarded-unity')serveStdio(()=>createServer(guarded.adapter));
    else console.log(JSON.stringify({mcpServers:{'simcontext-unity':{command:process.execPath,
      args:[fileURLToPath(import.meta.url),'--guarded-unity',root,metadata,baseline,...(allowPartial?['--allow-partial']:[]),
        ...(navPaths?['--source-navigation',...navPaths]:[]),...(handoffPath?['--handoff',handoffPath]:[]),...(sourceRevision?['--revision',sourceRevision]:[])]}}},null,2));
  } else if(args[0]==='--capture-unity-asset-revision'&&args[1]&&args[2]&&args.length===3){
    const revision=await captureUnityAssetRevision(args[1],await readExplicitJson(args[2]));
    console.log(JSON.stringify(revision,null,2));
  } else if(args[0]==='--check-unity-asset-revision'&&args[1]&&args[2]&&args[3]&&args.length===4){
    const report=await checkUnityAssetRevision(args[1],await readExplicitJson(args[2]),
      parseUnityAssetRevisionJson(await readExplicitJson(args[3],MAX_WORKSPACE_BUNDLE_BYTES)));
    console.log(JSON.stringify(report,null,2));if(!report.allFresh)process.exitCode=2;
  } else if(args[0]==='--prepare-unity-editor-context'||args[0]==='--refresh-unity-editor-context'){
    const refreshing=args[0]==='--refresh-unity-editor-context';
    const out=refreshing?args[4]:args[3];
    if(!args[1]||!args[2]||!args[3]||!out)throw new Error('Choose root, Editor capture, previous kit for refresh, and new output.');
    let index=false,allowPartial=false;
    for(const flag of args.slice(refreshing?5:4)){
      if(flag==='--index'&&!index)index=true;
      else if(flag==='--allow-partial'&&!allowPartial)allowPartial=true;
      else throw new Error('Unexpected Unity preparation option.');
    }
    const previous=refreshing?await loadUnityEditorPreviousKit(args[3],args[1],out):undefined;
    const result=await prepareUnityEditorContext(args[1],await readExplicitJson(args[2]),out,{index,allowPartial,...(previous?{previous}:{})});
    console.log(JSON.stringify(result,null,2));if(!result.graphValid)process.exitCode=2;
  } else if(args[0]==='--prepare-unity-context'&&args[1]&&args[2]&&args[3]&&args.length===4){
    const report=await prepareUnityContext(args[1],await readExplicitJson(args[2]),args[3]);
    console.log(JSON.stringify(report,null,2));
    if(!report.graphValid)process.exitCode=2;
  } else if((args[0]==='--check-unity-editor-capture'||args[0]==='--extract-unity-editor-export')&&args[1]&&args.length===2){
    const capture=parseUnityEditorCapture(await readExplicitJson(args[1]));
    console.log(JSON.stringify(args[0]==='--check-unity-editor-capture'?capture.report:capture.reviewedExport,null,2));
    if(!capture.report.graphValid)process.exitCode=2;
  } else if(args[0]==='--compare-unity-evidence'&&args[1]&&args[2]&&args.length===3){
    const report=compareUnityEvidence(await readExplicitJson(args[1]),await readExplicitJson(args[2]));
    console.log(JSON.stringify(report,null,2));
    if(!report.selectionMatches||!report.editorGraphValid||!report.textGraphValid)process.exitCode=2;
  } else if(args[0]==='--capture-unity-text'&&args[1]&&args[2]&&args[3]&&args.length===4){
    if(!args[3].toLowerCase().endsWith('.json'))throw new Error('Choose a new JSON filename.');
    const {candidate,...report}=await captureUnityTextExport(args[1],parseSourceInventoryJson(await readExplicitJson(args[2])));
    writeFileSync(args[3],JSON.stringify(candidate,null,2)+'\n',{encoding:'utf8',flag:'wx'});
    console.log(JSON.stringify(report,null,2));
    if(!report.graphValid)process.exitCode=2;
  } else if(args[0]==='--diff-workspace-bundles'&&args[1]&&args[2]){
    const beforeInventories:WorkspaceRevisionInventorySelection[]=[],afterInventories:WorkspaceRevisionInventorySelection[]=[];
    if((args.length-3)%3!==0||args.length>51)throw new Error('Choose bounded explicit before/after module inventories.');
    for(let i=3;i<args.length;i+=3){
      const [flag,moduleId,file]=args.slice(i,i+3) as [string,string,string];
      const list=flag==='--before-inventory'?beforeInventories:flag==='--after-inventory'?afterInventories:undefined;
      if(!list||!moduleId||moduleId.startsWith('--')||!file||file.startsWith('--')||list.length>=8||list.some(row=>row.moduleId===moduleId))
        throw new Error('Choose distinct explicit before/after module inventories.');
      list.push({moduleId,inventory:parseSourceInventoryJson(await readExplicitJson(file))});
    }
    const report=compareWorkspaceBundles(await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES),await readExplicitJson(args[2],MAX_WORKSPACE_BUNDLE_BYTES),
      args.length===3?undefined:{beforeInventories,afterInventories});
    console.log(JSON.stringify(report,null,2));
    if(!report.graph.beforeValid||!report.graph.afterValid)process.exitCode=2;
  } else if(args[0]==='--export-workspace-bundle'&&args[1]&&args[2]&&args.length>=7){
    const plan=parseWorkspacePlanJson(await readExplicitJson(args[1]));
    const {selections,navigation}=await workspaceArtifacts(args.slice(3),plan);
    if(!args[2].toLowerCase().endsWith('.json'))throw new Error('Choose a new bundle JSON filename.');
    writeFileSync(args[2],serializeWorkspaceBundle(plan,selections,navigation),{encoding:'utf8',flag:'wx'});
    console.log('Wrote reviewed workspace bundle.');
  } else if(args[0]==='--quickstart-arena'){
    if(!args[1]||args[1].startsWith('--')||!(args.length===2||args.length===3&&args[2]==='--index'))throw new Error('Invalid quickstart arguments.');
    console.log(JSON.stringify(await runArenaQuickstart(args[1],args[2]==='--index'),null,2));
  } else if(args[0]==='--prepare-workspace-context'&&args[1]&&args[2]){
    const plan=parseWorkspacePlanJson(await readExplicitJson(args[1]));
    let tail=args.slice(3),previousBundleBytes:Uint8Array|undefined;
    if(tail[0]==='--previous-bundle'){
      if(!tail[1]||tail[1].startsWith('--'))throw new Error('Choose an explicit prior reviewed bundle.');
      previousBundleBytes=await readExplicitJson(tail[1],MAX_WORKSPACE_BUNDLE_BYTES);
      tail=tail.slice(2);
    }
    const flag=tail.indexOf('--index-module'),pairs=flag<0?tail:tail.slice(0,flag),indexArgs=flag<0?[]:tail.slice(flag);
    if(pairs.length<8||pairs.length>32||pairs.length%4!==0||pairs.some(a=>!a||a.startsWith('--')))throw new Error('Choose explicit module/root/manifest/source-files groups.');
    const ids=pairs.filter((_,i)=>i%4===0);
    if(ids.length!==plan.modules.length||new Set(ids).size!==ids.length||ids.some(id=>!plan.modules.some(m=>m.id===id)))throw new Error('Choose exactly the reviewed modules.');
    const selectedIndexes=new Map<string,string[]>();
    for(let i=0;i<indexArgs.length;){
      if(indexArgs[i++]!=='--index-module')throw new Error('Invalid navigation option.');
      const module=indexArgs[i++];if(!module||!ids.includes(module)||selectedIndexes.has(module))throw new Error('Choose a distinct known module to index.');
      const files:string[]=[];while(indexArgs[i]&&!indexArgs[i]!.startsWith('--'))files.push(indexArgs[i++]!);
      if(!files.length||files.length>64)throw new Error('Choose one to 64 reviewed file IDs.');
      selectedIndexes.set(module,files);
    }
    const selections:WorkspacePreparationSelection[]=[];
    for(let i=0;i<pairs.length;i+=4){
      const [moduleId,root,manifest,files]=pairs.slice(i,i+4) as [string,string,string,string];
      selections.push({moduleId,root:resolve(root),snapshot:await loadManifest(manifest),sourceFiles:parseSourceInventoryJson(await readExplicitJson(files)),
        ...(selectedIndexes.has(moduleId)?{navigationFileIds:selectedIndexes.get(moduleId)!}:{})});
    }
    console.log(JSON.stringify(await prepareWorkspaceContext(plan,selections,args[2],previousBundleBytes===undefined?{}:{previousBundleBytes}),null,2));
  } else if(args[0]==='--export-workspace-obsidian'&&args[1]&&args[2]&&args.length===3){
    const result=exportWorkspaceObsidianVault(await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES),args[2]);
    console.log(JSON.stringify(result,null,2));
  } else if(args[0]==='--export-workspace-memory-obsidian'&&args[1]&&args[2]&&args[3]){
    const includeFreshProse=args[4]==='--include-fresh-prose';
    const {selections}=await workspaceByteSelections(args.slice(includeFreshProse?5:4));
    const result=await exportWorkspaceMemoryObsidianVault(await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES),selections,
      parseHandoffJson(await readExplicitJson(args[2])),args[3],{includeFreshProse});
    console.log(JSON.stringify(result,null,2));
    if(result.memory&&(result.memory.stale||result.memory.missing))process.exitCode=2;
  } else if(args[0]==='--evaluate-workspace-task-brief'&&args[1]&&args[2]&&args.length===3){
    const report=evaluateWorkspaceTaskBrief(await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES),
      parseContextEvaluationJson(await readExplicitJson(args[2])));
    console.log(JSON.stringify(report,null,2));
    if(!report.allPassed)process.exitCode=2;
  } else if(args[0]==='--export-workspace-task-brief'&&args[1]&&args[2]){
    const format=args[2].toLowerCase().endsWith('.md')?'markdown':args[2].toLowerCase().endsWith('.json')?'json':undefined;
    if(!format)throw new Error('Choose a new Markdown or JSON file.');
    const rootIds:string[]=[], options:{rootIds:string[];format:string;declaration?:{category:string;query:string};maxBytes?:number;maxTokens?:number}={rootIds,format};
    let i=3,guarded:WorkspaceFreshnessSelection[]|undefined,memoryPath:string|undefined;
    while(args[i]&&!args[i]!.startsWith('--'))rootIds.push(args[i++]!);
    for(;i<args.length;i++){
      if(args[i]==='--declarations'&&!options.declaration&&args[i+1]&&args[i+2]&&!args[i+2]!.startsWith('--')){
        options.declaration={category:args[++i]!,query:args[++i]!};
      }else if((args[i]==='--max-bytes'||args[i]==='--max-tokens')&&/^\d{1,5}$/.test(args[i+1]??'')){
        const key=args[i]==='--max-bytes'?'maxBytes':'maxTokens';
        if(options[key]!==undefined)throw new Error('Duplicate budget.');
        options[key]=Number(args[++i]);
      }else if(args[i]==='--memory'&&!memoryPath&&args[i+1]&&!args[i+1]!.startsWith('--')){
        memoryPath=args[++i]!;
      }else if(args[i]==='--guarded-modules'){
        guarded=(await workspaceByteSelections(args.slice(i+1))).selections;break;
      }else throw new Error('Invalid task brief option.');
    }
    const bytes=await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES);
    if(memoryPath&&!guarded)throw new Error('Workspace memory requires complete guarded modules.');
    const brief=memoryPath&&guarded?await createGuardedWorkspaceMemoryTaskBrief(bytes,guarded,parseHandoffJson(await readExplicitJson(memoryPath)),options)
      :guarded?await createGuardedWorkspaceTaskBrief(bytes,guarded,options):createWorkspaceTaskBrief(bytes,options);
    writeFileSync(args[2],brief.text,{encoding:'utf8',flag:'wx'});
    console.log(JSON.stringify({bytes:brief.bytes,tokens:brief.tokens,tokenMethod:brief.tokenMethod,verifiedLive:false}));
  } else if(args[0]==='--workspace-task-declarations'&&args[1]&&args[2]&&args[3]&&args.length>=5&&args.length<=12){
    const bundle=await loadWorkspaceBundle(args[1]);
    const report=bundle.view.taskDeclarations({category:args[2],query:args[3],rootIds:args.slice(4)});
    console.log(JSON.stringify(report,null,2));
    if(!report.graphValid)process.exitCode=2;
  } else if(args[0]==='--workspace-task-scope'&&args[1]&&args.length>=3&&args.length<=10){
    const bundle=await loadWorkspaceBundle(args[1]);
    const report=bundle.view.taskScope({rootIds:args.slice(2)});
    console.log(JSON.stringify(report,null,2));
    if(!report.graphValid)process.exitCode=2;
  } else if(args[0]==='--capture-workspace-handoff'&&args[1]&&args[2]&&args[3]){
    if(!args[3].toLowerCase().endsWith('.json'))throw new Error('Choose a new handoff JSON output.');
    const {selections}=await workspaceByteSelections(args.slice(4));
    const bytes=await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES);
    const reviewed=parseHandoffJson(await readExplicitJson(args[2]));
    const result=await captureWorkspaceHandoff(bytes,selections,reviewed);
    writeFileSync(args[3],JSON.stringify(result,null,2)+'\n',{encoding:'utf8',flag:'wx'});
    console.log(JSON.stringify({handoffId:result.handoffId,basedOn:result.basedOn,notes:result.notes.length,verifiedLive:false}));
  } else if(args[0]==='--update-workspace-handoff'&&args[1]&&args[2]&&args[3]&&args[4]){
    if(!args[4].toLowerCase().endsWith('.json'))throw new Error('Choose a new handoff JSON output.');
    const {selections}=await workspaceByteSelections(args.slice(5));
    const result=await updateWorkspaceHandoff(await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES),selections,
      parseHandoffJson(await readExplicitJson(args[2])),parseHandoffJson(await readExplicitJson(args[3])));
    writeFileSync(args[4],JSON.stringify(result.artifact,null,2)+'\n',{encoding:'utf8',flag:'wx'});
    console.log(JSON.stringify(result.report,null,2));
    if(!result.report.allFresh)process.exitCode=2;
  } else if(args[0]==='--evaluate-workspace-task-memory'&&args[1]&&args[2]&&args[3]){
    const {selections}=await workspaceByteSelections(args.slice(4));
    const result=await evaluateWorkspaceTaskMemory(await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES),selections,
      parseHandoffJson(await readExplicitJson(args[2])),parseContextEvaluationJson(await readExplicitJson(args[3])));
    console.log(JSON.stringify(result,null,2));if(!result.allPassed)process.exitCode=2;
  } else if(args[0]==='--check-workspace-handoff'&&args[1]&&args[2]){
    const {selections}=await workspaceByteSelections(args.slice(3));
    const result=await checkWorkspaceHandoff(await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES),selections,parseHandoffJson(await readExplicitJson(args[2])));
    console.log(JSON.stringify(result,null,2));if(!result.allFresh)process.exitCode=2;
  } else if((args[0]==='--check-workspace-freshness'||args[0]==='--guarded-workspace-bundle'||args[0]==='--guarded-workspace-bundle-host-config')&&args[1]){
    const checkOnly=args[0]==='--check-workspace-freshness';
    let allowPartialCoverage=false,baselinePath:string|undefined,memoryPath:string|undefined,enableTaskScope=false,start=2;
    const baselineInventoryPaths:{moduleId:string;path:string}[]=[];
    while(args[start]?.startsWith('--')){
      const flag=args[start++];
      if(flag==='--allow-partial-coverage'&&!allowPartialCoverage)allowPartialCoverage=true;
      else if(!checkOnly&&flag==='--baseline'&&!baselinePath&&args[start]&&!args[start]!.startsWith('--'))baselinePath=resolve(args[start++]!);
      else if(!checkOnly&&flag==='--baseline-inventory'&&args[start]&&!args[start]!.startsWith('--')&&args[start+1]&&!args[start+1]!.startsWith('--')){
        const moduleId=args[start++]!,file=resolve(args[start++]!);
        if(baselineInventoryPaths.length>=8||baselineInventoryPaths.some(row=>row.moduleId===moduleId))throw new Error('Choose distinct baseline module inventories.');
        baselineInventoryPaths.push({moduleId,path:file});
      }
      else if(!checkOnly&&flag==='--task-scope'&&!enableTaskScope)enableTaskScope=true;
      else if(!checkOnly&&flag==='--memory'&&!memoryPath&&args[start]&&!args[start]!.startsWith('--'))memoryPath=resolve(args[start++]!);
      else throw new Error('Unexpected guarded workspace option.');
    }
    const {selections,paths}=await workspaceByteSelections(args.slice(start));
    const path=resolve(args[1]),bytes=await readExplicitJson(path,MAX_WORKSPACE_BUNDLE_BYTES);
    if(checkOnly){
      const result=await checkWorkspaceFreshness(bytes,selections,{allowPartialCoverage});
      console.log(JSON.stringify(result,null,2));if(!result.ready)process.exitCode=2;
    }else{
      if(memoryPath&&allowPartialCoverage)throw new Error('Workspace memory requires complete selected coverage.');
      if(baselineInventoryPaths.length&&(!baselinePath||allowPartialCoverage))
        throw new Error('Complete historical inventories require an explicit baseline and full current coverage.');
      const reviewedMemory=memoryPath?await createGuardedWorkspaceMemoryContext(bytes,selections,parseHandoffJson(await readExplicitJson(memoryPath))):undefined;
      const bundle=reviewedMemory?.bundle??(await createGuardedWorkspaceContext(bytes,selections,{allowPartialCoverage})).bundle;
      const beforeInventories=baselineInventoryPaths.length?await Promise.all(baselineInventoryPaths.map(async row=>({
        moduleId:row.moduleId,inventory:parseSourceInventoryJson(await readExplicitJson(row.path))}))):undefined;
      const revision=baselinePath?createWorkspaceRevisionBrief(await readExplicitJson(baselinePath,MAX_WORKSPACE_BUNDLE_BYTES),bytes,
        beforeInventories?{beforeInventories,afterInventories:selections.map(({moduleId,inventory})=>({moduleId,inventory}))}:undefined):undefined;
      if(args[0]==='--guarded-workspace-bundle')serveStdio(()=>createWorkspaceServer(bundle.view,revision,enableTaskScope,reviewedMemory?.memory));
      else console.log(JSON.stringify({mcpServers:{'simcontext-workspace-guarded':{command:process.execPath,
        args:[fileURLToPath(import.meta.url),'--guarded-workspace-bundle',path,
          ...(allowPartialCoverage?['--allow-partial-coverage']:[]),...(baselinePath?['--baseline',baselinePath]:[]),
          ...baselineInventoryPaths.flatMap(row=>['--baseline-inventory',row.moduleId,row.path]),
          ...(enableTaskScope?['--task-scope']:[]),...(memoryPath?['--memory',memoryPath]:[]),...paths]}}},null,2));
    }
  } else if((args[0]==='--workspace-bundle'||args[0]==='--workspace-bundle-host-config'||args[0]==='--check-workspace-bundle')&&args[1]){
    let baselinePath:string|undefined,enableTaskScope=false;
    for(let i=2;i<args.length;i++){
      const flag=args[i];
      if(args[0]==='--check-workspace-bundle')throw new Error('Unexpected check argument.');
      if(flag==='--baseline'&&!baselinePath&&args[i+1]&&!args[i+1]!.startsWith('--'))baselinePath=resolve(args[++i]!);
      else if(flag==='--task-scope'&&!enableTaskScope)enableTaskScope=true;
      else throw new Error('Unexpected workspace option.');
    }
    const path=resolve(args[1]),currentBytes=await readExplicitJson(path,MAX_WORKSPACE_BUNDLE_BYTES),bundle=parseWorkspaceBundle(currentBytes);
    const revision=baselinePath?createWorkspaceRevisionBrief(await readExplicitJson(baselinePath,MAX_WORKSPACE_BUNDLE_BYTES),currentBytes):undefined;
    if(args[0]==='--workspace-bundle')serveStdio(()=>createWorkspaceServer(bundle.view,revision,enableTaskScope));
    else if(args[0]==='--workspace-bundle-host-config'){
      console.log(JSON.stringify({mcpServers:{'simcontext-workspace':{command:process.execPath,args:[fileURLToPath(import.meta.url),'--workspace-bundle',path,...(baselinePath?['--baseline',baselinePath]:[]),...(enableTaskScope?['--task-scope']:[])]}}},null,2));
    }else{
      const report=checkWorkspacePlan(bundle.plan,bundle.selections);
      console.log(JSON.stringify({bundleId:bundle.bundleId,verifiedLive:false,capabilities:bundle.view.capabilities,graph:report},null,2));
      if(!report.valid)process.exitCode=2;
    }
  } else if(args[0]==='--inspect-workspace-memory'&&args[1]&&args[2]&&args[3]){
    if(!args[3].toLowerCase().endsWith('.html'))throw new Error('Choose a new HTML filename.');
    const includeFreshProse=args[4]==='--include-fresh-prose';
    const {selections}=await workspaceByteSelections(args.slice(includeFreshProse?5:4));
    const {html,report}=await generateWorkspaceMemoryInspectorHtml(await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES),selections,
      parseHandoffJson(await readExplicitJson(args[2])),{includeFreshProse});
    writeFileSync(args[3],html,{encoding:'utf8',flag:'wx'});
    console.log(JSON.stringify(report));if(!report.allFresh)process.exitCode=2;
  } else if(args[0]==='--inspect-workspace-freshness'&&args[1]&&args[2]){
    if(!args[2].toLowerCase().endsWith('.html'))throw new Error('Choose a new HTML filename.');
    const allowPartialCoverage=args[3]==='--allow-partial-coverage';
    const {selections}=await workspaceByteSelections(args.slice(allowPartialCoverage?4:3));
    const {html,report}=await generateWorkspaceFreshnessInspectorHtml(await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES),selections,{allowPartialCoverage});
    writeFileSync(args[2],html,{encoding:'utf8',flag:'wx'});
    console.log(JSON.stringify({ready:report.ready,verifiedLive:false,checkedFiles:report.coverage.checkedFiles,changedResources:report.changedResourceIds.length}));
    if(!report.ready)process.exitCode=2;
  } else if(args[0]==='--inspect-workspace-bundle'&&args[1]&&args[2]){
    if(!args[2].toLowerCase().endsWith('.html'))throw new Error('Choose a new HTML filename.');
    let baseline:string|undefined,roots:string[]|undefined;
    for(let i=3;i<args.length;i++){
      if(args[i]==='--baseline'&&!baseline&&args[i+1]&&!args[i+1]!.startsWith('--'))baseline=args[++i];
      else if(args[i]==='--task-roots'&&!roots){
        roots=[];while(args[i+1]&&!args[i+1]!.startsWith('--'))roots.push(args[++i]!);
        if(!roots.length||roots.length>8)throw new Error('Choose one to eight task roots.');
      }else throw new Error('Unexpected inspector option.');
    }
    let html:string;
    if(roots)html=generateWorkspaceTaskInspectorHtml(await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES),roots,baseline?await readExplicitJson(baseline,MAX_WORKSPACE_BUNDLE_BYTES):undefined);
    else if(baseline)html=generateWorkspaceRevisionInspectorHtml(await readExplicitJson(baseline,MAX_WORKSPACE_BUNDLE_BYTES),await readExplicitJson(args[1],MAX_WORKSPACE_BUNDLE_BYTES));
    else{
      const bundle=await loadWorkspaceBundle(args[1]);
      html=generateWorkspaceInspectorHtml(bundle.plan,bundle.selections,bundle.navigation);
    }
    writeFileSync(args[2],html,{encoding:'utf8',flag:'wx'});
    console.log('Wrote reviewed workspace inspector HTML.');
  } else if ((args[0]==='--workspace'||args[0]==='--workspace-host-config')&&args[1]&&args.length>=6) {
    const planPath=resolve(args[1]),plan=parseWorkspacePlanJson(await readExplicitJson(planPath));
    const {tail,selections,navigation,navigationPaths}=await workspaceArtifacts(args.slice(2),plan);
    const view=createWorkspaceView(plan,selections,navigation);
    if(args[0]==='--workspace')serveStdio(()=>createWorkspaceServer(view));
    else {
      const pairs=tail.map((value,i)=>i%2===0?value:resolve(value));
      const launchArgs=[fileURLToPath(import.meta.url),'--workspace',planPath,...pairs,...navigationPaths.flatMap(n=>['--module-source',n.moduleId,n.inventoryPath,n.indexPath])];
      console.log(JSON.stringify({mcpServers:{'simcontext-workspace':{command:process.execPath,args:launchArgs}}},null,2));
    }
  } else if (args[0]==='--inspect-workspace' && args[1]&&args[2]&&args.length>=7) {
    const plan=parseWorkspacePlanJson(await readExplicitJson(args[1]));
    const {selections,navigation}=await workspaceArtifacts(args.slice(3),plan);
    if(!args[2].toLowerCase().endsWith('.html'))throw new Error('Choose a new explicit HTML output filename.');
    const html=generateWorkspaceInspectorHtml(plan,selections,navigation);
    writeFileSync(args[2],html,{encoding:'utf8',flag:'wx'});
    console.log('Wrote reviewed workspace inspector HTML.');
  } else if (args[0]==='--check-workspace' && args[1]) {
    const plan=parseWorkspacePlanJson(await readExplicitJson(args[1]));
    const report=checkWorkspacePlan(plan,await workspaceSelections(args.slice(2),plan));
    console.log(JSON.stringify(report,null,2));
    if(!report.valid)process.exitCode=2;
  } else if (args[0]==='--workspace-impact' && args[1]&&args[2]) {
    const plan=parseWorkspacePlanJson(await readExplicitJson(args[1]));
    const report=analyzeWorkspaceImpact(plan,await workspaceSelections(args.slice(3),plan),args[2]);
    console.log(JSON.stringify(report,null,2));
    if(!report.valid)process.exitCode=2;
  } else if(args[0]==='--refresh-source-index'&&args.length===8){
    if(!args[7]!.toLowerCase().endsWith('.json'))throw new Error('Choose a new JSON filename.');
    const result=await refreshSourceNavigation(await loadManifest(args[1]!),parseSourceInventoryJson(await readExplicitJson(args[2]!)),
      parseSourceNavigationJson(await readExplicitJson(args[3]!)),await loadManifest(args[4]!),resolve(args[5]!),
      parseSourceInventoryJson(await readExplicitJson(args[6]!)));
    writeFileSync(args[7]!,JSON.stringify(result.index,null,2)+'\n',{encoding:'utf8',flag:'wx'});
    console.log(JSON.stringify(result.report,null,2));
  } else if(args[0]==='--refresh-source-index'){
    throw new Error('Choose the exact previous and current reviewed artifacts and a new JSON destination.');
  } else if (args.length===4 && args[0]==='--index-source' && args[1]&&args[2]&&args[3]) {
    const index=await captureSourceNavigation(await loadManifest(args[1]),args[2],parseSourceInventoryJson(await readExplicitJson(args[3])));
    console.log(JSON.stringify(index,null,2));
  } else if (args.length===5 && args[0]==='--search-source' && args[1]&&args[2]&&args[3]&&args[4]) {
    const result=searchSourceNavigation(await loadManifest(args[1]),parseSourceInventoryJson(await readExplicitJson(args[2])),parseSourceNavigationJson(await readExplicitJson(args[3])),args[4]);
    console.log(JSON.stringify(result,null,2));
  } else if (args.length===4 && args[0]==='--capture-source' && args[1]&&args[2]&&args[3]) {
    const inventory=await captureSourceInventory(await loadManifest(args[1]),args[2],parseSourceInventoryJson(await readExplicitJson(args[3])));
    console.log(JSON.stringify(inventory,null,2));
    if(!inventory.complete) process.exitCode=2;
  } else if (args.length===5 && args[0]==='--check-source' && args[1]&&args[2]&&args[3]&&args[4]) {
    const report=await checkSourceInventory(await loadManifest(args[1]),args[2],parseSourceInventoryJson(await readExplicitJson(args[3])),parseSourceInventoryJson(await readExplicitJson(args[4])));
    console.log(JSON.stringify(report,null,2));
    if(!report.allUnchanged) process.exitCode=2;
  } else if ((args.length===4 || (args.length===5 && args[4]==='--text')) && args[0]==='--compare-context' && args[1] && args[2] && args[3]) {
    const report=compareContextEvaluations(await loadManifest(args[1]),await loadManifest(args[2]),parseContextEvaluationJson(await readExplicitJson(args[3])));
    console.log(args[4]==='--text'?formatContextComparison(report):JSON.stringify(report,null,2));
    if(!report.allPassed) process.exitCode=2;
  } else if ((args.length===3 || (args.length===4 && args[3]==='--text')) && args[0]==='--evaluate-context' && args[1] && args[2]) {
    const report=evaluateContext(await loadManifest(args[1]),parseContextEvaluationJson(await readExplicitJson(args[2])));
    console.log(args[3]==='--text'?formatContextEvaluation(report):JSON.stringify(report,null,2));
    if(!report.allPassed) process.exitCode=2;
  } else if ((args.length === 3 || (args.length===5 && args[3]==='--source-inventory' && args[4])) && args[0] === '--capture-handoff' && args[1] && args[2]) {
    const artifact = captureHandoff(await loadManifest(args[1]), parseHandoffJson(await readExplicitJson(args[2])),await sourceArtifact(args[4]));
    console.log(JSON.stringify(artifact, null, 2));
  } else if (args.length>=3 && args.length<=6 && args[0] === '--check-handoff' && args[1] && args[2]) {
    const options=handoffTail(args.slice(3),true);
    const report = checkHandoff(await loadManifest(args[1]), parseHandoffJson(await readExplicitJson(args[2])), options.revision,await sourceArtifact(options.sourcePath));
    console.log(JSON.stringify(report, null, 2));
    if (!report.allFresh) process.exitCode = 2;
  } else if (args.length === 3 && args[0] === '--diff' && args[1] && args[2]) {
    const diff = compareSnapshots(await loadManifest(args[1]), await loadManifest(args[2]));
    console.log(JSON.stringify(diff, null, 2));
    if (!diff.graph.after.valid) process.exitCode = 2;
  } else if(args[0]==='--prepare-unreal-context'&&args.length===5&&args[1]&&args[2]&&args[3]&&args[4]){
    const report=await prepareUnrealContext(args[1],await readExplicitJson(args[2]),await readExplicitJson(args[3]),args[4]);
    console.log(JSON.stringify(report,null,2));
  } else if(args[0]==='--check-guarded-unreal-context'&&args.length===3&&args[1]&&args[2]){
    const report=await checkGuardedUnrealContext(args[1],args[2]);console.log(JSON.stringify(report,null,2));if(!report.ready)process.exitCode=2;
  } else if((args[0]==='--guarded-unreal-context'||args[0]==='--guarded-unreal-context-host-config')&&args[1]&&args[2]){
    const root=resolve(args[1]),kit=resolve(args[2]);let handoffPath:string|undefined,sourceRevision:string|undefined;
    for(let i=3;i<args.length;i++){
      if(args[i]==='--handoff'&&!handoffPath&&args[i+1]&&!args[i+1]!.startsWith('--'))handoffPath=resolve(args[++i]!);
      else if(args[i]==='--revision'&&!sourceRevision&&args[i+1]&&!args[i+1]!.startsWith('--'))sourceRevision=args[++i]!;
      else throw new Error('Invalid guarded Unreal startup options.');
    }
    if(sourceRevision&&!handoffPath)throw new Error('Choose a handoff for its revision marker.');
    const handoff=handoffPath?{artifact:parseHandoffJson(await readExplicitJson(handoffPath)),...(sourceRevision?{sourceRevision}:{})}:undefined;
    const guarded=await createGuardedUnrealContext(root,kit,handoff?{handoff}:{});
    if(args[0]==='--guarded-unreal-context')serveStdio(()=>createServer(guarded.adapter));
    else console.log(JSON.stringify({mcpServers:{'simcontext-unreal':{command:process.execPath,args:[fileURLToPath(import.meta.url),
      '--guarded-unreal-context',root,kit,...(handoffPath?['--handoff',handoffPath]:[]),...(sourceRevision?['--revision',sourceRevision]:[])]}}},null,2));
  } else if(args.length===2&&(args[0]==='--import-unreal'||args[0]==='--check-unreal-export')&&args[1]){
    const {manifest,evidence}=await loadUnrealExport(args[1]),graph=analyzeGraph(manifest.resources);
    console.log(JSON.stringify(args[0]==='--import-unreal'?manifest:{evidence,graph},null,2));
    if(!graph.valid)process.exitCode=2;
  } else if (args.length === 2 && args[0] === '--import-unity' && args[1]) {
    const manifest = await loadUnityExport(args[1]);
    console.log(JSON.stringify(manifest, null, 2));
    // Missing/cyclic prerequisites remain visible.
    if (!analyzeGraph(manifest.resources).valid) process.exitCode = 2;
  } else if ((args[0]==='--manifest'||args[0]==='--host-config')&&args[1]&&(args.length===2||args[2]==='--handoff'||args[2]==='--source-navigation')) {
    // Startup paths are chosen explicitly by the person, never through a tool request.
    const manifestPath=resolve(args[1]),snapshot=await loadManifest(manifestPath),tail=args.slice(2);
    const navAt=tail.indexOf('--source-navigation');
    let navigationInventoryPath:string|undefined,navigationIndexPath:string|undefined;
    if(navAt!==-1){
      if(tail.length!==navAt+3||!tail[navAt+1]||!tail[navAt+2])throw new Error('Invalid source navigation startup arguments.');
      navigationInventoryPath=resolve(tail[navAt+1]!);navigationIndexPath=resolve(tail[navAt+2]!);
      tail.splice(navAt);
    }
    let handoffPath:string|undefined,sourcePath:string|undefined,revision:string|undefined;
    if(tail.length){
      if(tail[0]!=='--handoff'||!tail[1])throw new Error('Invalid startup arguments.');
      handoffPath=resolve(tail[1]);
      const parsed=handoffTail(tail.slice(2),false);
      revision=parsed.revision;sourcePath=parsed.sourcePath===undefined?undefined:resolve(parsed.sourcePath);
    }
    const handoff=handoffPath===undefined?undefined:parseHandoffJson(await readExplicitJson(handoffPath));
    const sourceInventory=await sourceArtifact(sourcePath);
    const sourceNavigation=navigationInventoryPath&&navigationIndexPath?{
      inventory:navigationInventoryPath===sourcePath?sourceInventory:await sourceArtifact(navigationInventoryPath),
      index:parseSourceNavigationJson(await readExplicitJson(navigationIndexPath)),
    }:undefined;
    const adapter=new SnapshotAdapter(snapshot,'local-manifest',{
      ...(handoffPath?{handoff}:{}),...(revision?{sourceRevision:revision}:{}),...(sourcePath?{sourceInventory}:{}),...(sourceNavigation?{sourceNavigation}:{}),
    });
    if(args[0]==='--manifest')serveStdio(()=>createServer(adapter));
    else {
      const launchArgs=[fileURLToPath(import.meta.url),'--manifest',manifestPath,
        ...(handoffPath?['--handoff',handoffPath]:[]),...(revision?['--revision',revision]:[]),...(sourcePath?['--source-inventory',sourcePath]:[]),
        ...(navigationInventoryPath&&navigationIndexPath?['--source-navigation',navigationInventoryPath,navigationIndexPath]:[])];
      console.log(JSON.stringify({mcpServers:{simcontext:{command:process.execPath,args:launchArgs}}},null,2));
    }
  } else if (args[1] && (
    (args.length === 2 && args[0] === '--check-manifest') ||
    ((args.length === 2 || (args.length === 3 && args[2])) && (args[0] === '--inspect' || args[0] === '--obsidian'))
  )) {
    const snap = await loadManifest(args[1]);
    const adapter = new SnapshotAdapter(snap);
    if (args[0] === '--check-manifest') {
      const result = await adapter.invoke('validate_project_config', {}, new AbortController().signal);
      const graph = analyzeGraph(snap.manifest.resources);
      console.log(JSON.stringify({
        source: 'local-manifest',
        example: adapter.descriptor.example,
        snapshotId: snap.snapshotId,
        manifestVersion: snap.manifest.manifestVersion,
        valid: result.data.valid && graph.valid,
        config: result.data,
        graph,
      }, null, 2));
      if (!result.data.valid || !graph.valid) process.exitCode = 2;
    } else if (args[0] === '--inspect') {
      const graph = analyzeGraph(snap.manifest.resources);
      const html = generateInspectorHtml(graph, snap.manifest.resources, snap.manifest.project.name);
      const out = args[2] ?? 'inspector.html';
      writeFileSync(out, html, { encoding: 'utf8', flag: 'wx' });
      console.log(`Wrote ${out} (${graph.resourceCount} resources, valid=${graph.valid})`);
    } else if (args[0] === '--obsidian') {
      const out = args[2] ?? 'obsidian-vault';
      const result = exportObsidianVault(snap.manifest, out);
      console.log(`Wrote Obsidian vault to ${out} (${result.files} files). Open the folder in Obsidian.`);
    }
  } else {
    console.error('Usage: simcontext [--doctor [--require <feature>] | --demo | --manifest <json> [--handoff <json> [--revision <sha>] [--source-inventory <json>]] [--source-navigation <inventory.json> <index.json>] | --check-manifest <json> | --diff-workspace-bundles <before.json> <after.json> | --export-workspace-bundle <plan.json> <new-bundle.json> <module-id> <manifest.json> ... [--module-source <module-id> <inventory.json> <index.json> ...] | --workspace-task-declarations <bundle.json> <category> <query> <module/resource> ... | --workspace-task-scope <bundle.json> <module/resource> ... | --export-workspace-obsidian <bundle.json> <new-vault-directory> | --evaluate-workspace-task-brief <bundle.json> <cases.json> | --export-workspace-task-brief <bundle.json> <new-output.json|.md> <module/resource> ... | --workspace-bundle <bundle.json> [--baseline <before.json>] [--task-scope] | --workspace-bundle-host-config <bundle.json> [--baseline <before.json>] [--task-scope] | --guarded-workspace-bundle-host-config <bundle.json> [--allow-partial-coverage] [--baseline <before.json>] [--baseline-inventory <module> <json> ...] [--task-scope] [--memory <handoff.json>] <module> <root> <inventory.json> ... | --guarded-workspace-bundle <bundle.json> [--allow-partial-coverage] [--baseline <before.json>] [--baseline-inventory <module> <json> ...] [--task-scope] [--memory <handoff.json>] <module> <root> <inventory.json> ... | --check-workspace-freshness <bundle.json> [--allow-partial-coverage] <module> <root> <inventory.json> ... | --check-workspace-bundle <bundle.json> | --inspect-workspace-bundle <bundle.json> <new-output.html> [--baseline <before.json>] [--task-roots <module/resource> ...] | --workspace <plan.json> <module-id> <manifest.json> ... [--module-source <module-id> <inventory.json> <index.json> ...] | --workspace-host-config <plan.json> <module-id> <manifest.json> ... [--module-source <module-id> <inventory.json> <index.json> ...] | --inspect-workspace <plan.json> <new-output.html> <module-id> <manifest.json> ... [--module-source <module-id> <inventory.json> <index.json> ...] | --check-workspace <plan.json> <module-id> <manifest.json> ... | --workspace-impact <plan.json> <module/resource> <module-id> <manifest.json> ... | --capture-source <manifest> <root> <files.json> | --check-source <manifest> <root> <files.json> <inventory.json> | --index-source <manifest> <root> <inventory.json> | --refresh-source-index <before-manifest> <before-inventory> <before-index> <manifest> <root> <inventory> <new-index.json> | --search-source <manifest> <inventory.json> <index.json> <query> | --evaluate-context <manifest> <cases.json> [--text] | --prepare-host-evaluation <suite.json> <new-directory> | --check-host-evaluation-artifacts <suite.json> <artifact-id> <file.json> ... | --evaluate-host-receipts <suite.json> <receipt.json> | --compare-context <baseline> <candidate> <cases.json> [--text] | --host-config <json> [--handoff <json> [--revision <sha>] [--source-inventory <json>]] [--source-navigation <inventory.json> <index.json>] | --export-godot <canonical-project-directory> <reviewed-selection.json> <new-output.json> | --prepare-godot-context <canonical-project-root> <reviewed-selection.json> <new-directory> | --import-unity <reviewed-export.json> | --check-unity-editor-capture <editor-capture.json> | --extract-unity-editor-export <editor-capture.json> | --compare-unity-evidence <editor-capture.json> <reviewed-text.json> | --capture-unity-asset-revision <canonical-root> <reviewed-export.json> | --check-unity-asset-revision <canonical-root> <current-reviewed-export.json> <baseline.json> | --check-guarded-manifest <root> <manifest> <inventory> [--allow-partial-coverage] | --guarded-manifest-host-config <root> <manifest> <inventory> [--allow-partial-coverage] [--source-navigation <inventory> <index>] | --guarded-manifest <root> <manifest> <inventory> [--allow-partial-coverage] [--source-navigation <inventory> <index>] | --guarded-unity-host-config <root> <reviewed-export.json> <baseline.json> [--allow-partial] [--source-navigation <inventory> <index>] | --guarded-unity <root> <reviewed-export.json> <baseline.json> [--allow-partial] [--source-navigation <inventory> <index>] | --capture-unity-text <canonical-root> <selection.json> <new-reviewed-candidate.json> | --prepare-unity-context <canonical-root> <reviewed-export.json> <new-directory> | --capture-handoff <manifest> <notes.json> [--source-inventory <json>] | --check-handoff <manifest> <handoff.json> [sourceRevision] [--source-inventory <json>] | --diff <before.json> <after.json> | --inspect <json> [out.html] | --obsidian <json> [outDir]]');
    process.exitCode = 2;
  }
} catch (error) {
  if(error instanceof GodotExportError){
    console.error('SimContext: '+error.message);
  } else if(error instanceof UnityGuardError||error instanceof ManifestGuardError||error instanceof WorkspaceFreshnessError){
    console.error('SimContext: '+error.message);
  } else if(error instanceof UnityTextParserUnavailableError){
    console.error('SimContext: '+error.message);
  } else if(args[0]==='--capture-guarded-manifest-handoff'||args[0]==='--capture-guarded-unity-handoff'){
    console.error('SimContext: guarded handoff capture requires a complete current local selection and valid reviewed notes for the same project.');
  } else if(args[0]==='--check-guarded-manifest'||args[0]==='--guarded-manifest'||args[0]==='--guarded-manifest-host-config'){
    console.error('SimContext: guarded manifest startup requires a matching complete inventory, canonical local files, valid reviewed metadata and a source-bound handoff if selected.');
  } else if(args[0]==='--guarded-unity'||args[0]==='--guarded-unity-host-config'){
    console.error('SimContext: guarded Unity startup requires exact reviewed metadata, a complete matching asset revision, canonical local files, matching reviewed navigation and a source-bound handoff if selected.');
  } else if(args[0]?.includes('unreal-context')){
    console.error('SimContext: select matching reviewed Unreal metadata, explicit small package files and canonical project/kit paths. Prepare a new kit after changes.');
  } else if(args[0]==='--import-unreal'||args[0]==='--check-unreal-export'){
    console.error('SimContext: choose a bounded reviewed Unreal package metadata JSON. No engine or asset paths are read.');
  } else if(args[0]==='--capture-unity-text'){
    console.error('SimContext: cannot capture selected Unity text assets. Use canonical root, explicit paths with matching stable metas, supported text references and a new output JSON.');
  } else if (error instanceof SnapshotComparisonError) {
    console.error('SimContext: ' + error.message);
  } else if (error instanceof ObsidianDestinationError && args[0]==='--export-workspace-obsidian') {
    console.error('SimContext: choose a new directory for this workspace snapshot. Existing destinations were not modified.');
  } else if (error instanceof ObsidianDestinationError) {
    console.error('SimContext: choose a new or empty directory for the Obsidian snapshot. Existing vault files were not overwritten.');
  } else if(args[0]==='--capture-workspace-handoff'||args[0]==='--check-workspace-handoff'||args[0]==='--update-workspace-handoff'){
    console.error('SimContext: workspace handoff requires complete checked module inventories, valid scoped notes and matching reviewed artifacts. Existing outputs are never overwritten.');
  } else if(args[0]==='--quickstart-arena'){
    console.error('SimContext: choose a new canonical quickstart directory; --index requires optional TypeScript 5.9.3.');
  } else if(args[0]==='--prepare-workspace-context'&&!(error instanceof SourceParserUnavailableError)&&!(error instanceof CSharpParserUnavailableError)){
    console.error('SimContext: preparation requires exact reviewed module snapshots, complete file selections and a new canonical output outside all project roots.');
  } else if(args[0]==='--inspect-workspace-memory'){
    console.error('SimContext: memory inspector requires a valid handoff, complete checked module inventories and a new .html output.');
  } else if(args[0]==='--inspect-workspace-freshness'){
    console.error('SimContext: freshness inspector requires one explicit canonical local root and matching inventory per module, and a new .html output.');
  } else if(args[0]==='--diff-workspace-bundles'){
    console.error('SimContext: choose matching reviewed workspace bundles and, if supplied, complete matching inventories for every module on both revisions.');
  } else if(args[0]==='--check-workspace-freshness'){
    console.error('SimContext: freshness requires one explicit canonical local root and complete matching inventory for each reviewed bundle module.');
  } else if(args[0]==='--export-workspace-memory-obsidian'){
    console.error('SimContext: memory vault requires complete freshly checked selections and a new canonical output outside project roots.');
  } else if(args[0]==='--export-workspace-obsidian'){
    console.error('SimContext: workspace vault export requires a valid reviewed bundle and a new directory with an existing parent.');
  } else if(args[0]==='--evaluate-workspace-task-brief'){
    console.error('SimContext: task evaluation requires a valid reviewed bundle and exact pinned known-answer cases.');
  } else if(args[0]==='--export-workspace-task-brief'){
    console.error('SimContext: task brief requires a valid reviewed bundle, explicit roots, sufficient whole-file byte/token budgets and a new .json or .md output.');
  } else if(args[0]?.includes('workspace-bundle')||args[0]==='--workspace-task-scope'||args[0]==='--workspace-task-declarations'){
    console.error('SimContext: cannot validate reviewed workspace bundle or write new output. Select matching reviewed artifacts, a bounded bundle JSON and a new writable output filename; existing outputs are never overwritten.');
  } else if(args[0]==='--inspect-workspace'){
    console.error('SimContext: cannot create reviewed workspace inspector. Select matching explicit plan/module snapshots and a new writable .html filename; existing output is never overwritten.');
  } else if(args[0]==='--check-workspace'||args[0]==='--workspace-impact'||args[0]==='--workspace'||args[0]==='--workspace-host-config'){
    console.error('SimContext: invalid reviewed workspace inputs. Select complete explicit pinned module/manifest pairs with matching project, snapshot and example status; select matching complete inventory/index pairs for distinct reviewed modules and a present qualified module/resource ID for impact.');
  } else if(error instanceof SourceParserUnavailableError||error instanceof CSharpParserUnavailableError) {
    console.error('SimContext: '+error.message);
  } else if(args[0]==='--prepare-unity-editor-context'||args[0]==='--refresh-unity-editor-context'){
    console.error('SimContext: choose an explicit reviewed Editor envelope, matching local Assets and meta files, an intact same-project previous kit for refresh, a new output outside the project, and optional pinned parsers.');
  } else if(args[0]==='--prepare-unity-context'){
    console.error('SimContext: cannot prepare reviewed Unity C# context. Select a canonical root, reviewed metadata with portable existing .cs files, a supported static index and a new destination directory.');
  } else if(args[0]==='--refresh-source-index'||args[0]==='--index-source'||args[0]==='--search-source'){
    console.error('SimContext: invalid reviewed source navigation inputs. Use complete matching selected homogeneous C# or TS/JS source inventory and bounded index; refresh after edits.');
  } else if (args[0] === '--capture-source' || args[0] === '--check-source') {
    console.error('SimContext: cannot validate reviewed source inventory inputs. Select a same-project manifest, canonical root and bounded regular-file list; checking requires a complete valid baseline.');
  } else if (args[0] === '--evaluate-context' || args[0] === '--compare-context') {
    console.error('SimContext: cannot validate the selected context evaluation inputs. Use a bounded same-project case suite with distinct reviewed expectations and valid budgets.');
  } else if ((args[0]==='--manifest'||args[0]==='--host-config')&&args.slice(2).includes('--source-navigation')){
    console.error('SimContext: invalid reviewed source navigation startup inputs. Select matching complete source inventory and static index for this manifest.');
  } else if (args[0] === '--capture-handoff' || args[0] === '--check-handoff' || ((args[0] === '--manifest' || args[0] === '--host-config') && args[2] === '--handoff')) {
    console.error('SimContext: cannot validate the selected handoff inputs. Use same-project snapshot metadata, valid reviewed note IDs/scopes, an optional full hexadecimal commit marker and complete matching reviewed source inventories when selected.');
  } else if (args[0] === '--import-unity') {
    console.error('SimContext: cannot import the selected Unity metadata export. Use reviewed Unity export v1 (1–32 assets, at most ten direct dependencies each). No asset paths are opened.');
  } else if (args[0] === '--inspect' && (error as NodeJS.ErrnoException).code === 'EEXIST') {
    console.error('SimContext: inspector output already exists. Choose a new filename.');
  } else {
    console.error('SimContext: cannot read or validate the selected context, or write the requested output. Use a readable regular UTF-8 JSON manifest v1 (max 256 KiB) and a writable destination.');
  }
  process.exitCode = 1;
}

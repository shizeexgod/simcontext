import {spawnSync} from 'node:child_process';
import {lstatSync,realpathSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join,relative,isAbsolute,resolve,dirname,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {z} from 'zod';
import {Manifest,Resource,ReviewedRelativePath,type ProjectManifest} from '../../contracts/index.js';
import {parseManifest,readExplicitJson,MAX_MANIFEST_BYTES} from '../../project/manifest.js';

const Metadata={project:Manifest.shape.project,documentation:Manifest.shape.documentation,config:Manifest.shape.config,policy:Manifest.shape.policy};
const TextResource=Resource.omit({dependencies:true}).extend({path:ReviewedRelativePath.refine(p=>/\.(?:tscn|tres)$/.test(p))});
const ScriptResource=Resource.extend({path:ReviewedRelativePath.refine(p=>/\.(?:gd|cs)$/.test(p))});
const Selection=z.discriminatedUnion('selectionVersion',[
  z.strictObject({...Metadata,selectionVersion:z.literal(1),resources:z.array(TextResource).min(1).max(32)}),
  z.strictObject({...Metadata,selectionVersion:z.literal(2),resources:z.array(z.union([TextResource,ScriptResource])).min(1).max(32)}),
]);
export function parseReviewedGodotSelection(bytes:Uint8Array){
  if(!bytes.length||bytes.length>MAX_MANIFEST_BYTES)refuse('Reviewed Godot selection exceeds its byte limit.');
  return Selection.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
}
const WorkerRows=z.array(z.strictObject({path:z.string().max(246),dependencies:z.array(z.string().max(246)).max(10)})).min(1).max(32);
const EngineVersion=z.strictObject({
  major:z.literal(4),minor:z.number().int().min(0).max(999),patch:z.number().int().min(0).max(999),
  status:z.string().regex(/^[A-Za-z0-9._-]{1,32}$/),build:z.string().regex(/^[A-Za-z0-9._-]{1,32}$/),
  hash:z.string().regex(/^[a-fA-F0-9]{0,64}$/)
});
export type GodotEngineVersion=z.output<typeof EngineVersion>;
const WorkerReport=z.strictObject({engineVersion:EngineVersion,rows:WorkerRows});
const worker=fileURLToPath(new URL('../../../examples/godot-native/export_reviewed_context.gd',import.meta.url));
const RESULT='SIMCONTEXT_GODOT_RESULT:', FAILURE='SIMCONTEXT_GODOT_ERROR:';
export class GodotExportError extends Error {}
function refuse(message:string):never{throw new GodotExportError(message);}
function regular(path:string){
  const stat=lstatSync(path);
  return stat.isFile()&&!stat.isSymbolicLink()&&realpathSync.native(path)===path;
}
function underRoot(path:string,root:string){
  const local=relative(root,path);return local!==''&&local!=='..'&&!local.startsWith('..'+sep)&&!isAbsolute(local);
}
function canonicalRoot(path:string){
  if(!isAbsolute(path)||realpathSync.native(path)!==path||!lstatSync(path).isDirectory())refuse('Choose the canonical absolute directory of a trusted local Godot project.');
  if(!regular(join(path,'project.godot')))refuse('Choose a trusted local Godot project with a regular project.godot.');
  return path;
}
function selectedFile(root:string,relativePath:string){
  const path=join(root,...relativePath.split('/'));
  if(!underRoot(path,root)||!regular(path))refuse('A selected resource is missing, aliased or not a regular project file.');
  return path;
}
function resultFromWorker(project:string,approved:string[],inspect:string[]){
  const temp=mkdtempSync(join(tmpdir(),'simcontext-godot-selected-'));
  try{
    const input=join(temp,'paths.json');
    writeFileSync(input,JSON.stringify({approved,inspect}),{encoding:'utf8',flag:'wx'});
    const result=spawnSync(process.env.GODOT_BIN||'godot',['--headless','--path',project,'--script',worker,'--',input],{
      cwd:temp,encoding:'utf8',timeout:30000,maxBuffer:512*1024,windowsHide:true,
    });
    if(result.error||result.status!==0)refuse('Godot could not complete reviewed dependency enumeration. Use a trusted Godot 4 project and working GODOT_BIN.');
    const lines=result.stdout.split(/\r?\n/);
    const failures=lines.filter(line=>line.startsWith(FAILURE));
    if(failures.length){
      if(failures.length===1&&failures[0]===FAILURE+'unapproved-dependency')
        refuse('Godot reported a dependency outside the reviewed resource selection. Review and approve the dependency explicitly; no output was written.');
      refuse('Godot could not enumerate the selected resources within the supported text-resource and dependency limits.');
    }
    const results=lines.filter(line=>line.startsWith(RESULT));
    if(results.length!==1)refuse('Godot did not return one reviewed dependency report.');
    return WorkerReport.parse(JSON.parse(results[0]!.slice(RESULT.length)));
  }finally{rmSync(temp,{recursive:true,force:true});}
}
export interface GodotReviewedReport {
  schema:'simcontext-godot-export-report/v1';selectionVersion:2;snapshotId:string;projectId:string;verifiedLive:false;
  engineEnumeratedResources:number;ownerDeclaredScriptResources:number;
  rows:{resourceId:string;evidence:'owner-declared-script-dependencies'|'engine-external-dependency-metadata';dependencies:string[]}[];
}
/** Explicit native Godot metadata export. This launches a trusted local engine, never an MCP tool. */
export async function exportReviewedGodot(projectPath:string,selectionFile:string,output:string):Promise<{manifest:ProjectManifest;report?:GodotReviewedReport;engineVersion:GodotEngineVersion}>{
  try{
    const project=canonicalRoot(projectPath);
    const chosen=parseReviewedGodotSelection(await readExplicitJson(selectionFile));
    if(new Set(chosen.resources.map(r=>r.path.normalize('NFC').toLowerCase())).size!==chosen.resources.length)
      refuse('Select distinct reviewed resource paths.');
    const {selectionVersion,resources,...metadata}=chosen;
    const manifest=Manifest.parse({manifestVersion:1,...metadata,resources:resources.map(({path:_,...r})=>({...r,dependencies:'dependencies' in r?[...r.dependencies].sort():[]}))});
    const selectedIds=new Set(manifest.resources.map(r=>r.id));
    const manual=new Map<string,string[]>();
    for(const r of resources)if('dependencies' in r){
      if(new Set(r.dependencies).size!==r.dependencies.length||r.dependencies.some(id=>!selectedIds.has(id)))
        refuse('Each script dependency must be a distinct explicitly reviewed resource ID.');
      manual.set(r.id,[...r.dependencies].sort());
    }
    if(manual.size===resources.length)refuse('Select at least one approved text scene or resource for native dependency enumeration.');
    const target=resolve(output);
    if(!target.toLowerCase().endsWith('.json')||target===project||underRoot(target,project)||
      realpathSync.native(dirname(target))!==dirname(target))refuse('Choose a new .json output outside the project in a canonical directory.');
    try{lstatSync(target);refuse('Output already exists. Choose a new JSON filename.');}
    catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
    const ids=new Map<string,string>();
    for(const r of resources){
      selectedFile(project,r.path);
      ids.set('res://'+r.path,r.id);
    }
    const inspected=[...ids.keys()].filter(path=>!manual.has(ids.get(path)!)).sort();
    const inspectedSet=new Set(inspected);
    const {rows,engineVersion}=resultFromWorker(project,[...ids.keys()].sort(),inspected);
    if(rows.length!==inspected.length||new Set(rows.map(r=>r.path)).size!==inspected.length||rows.some(r=>!inspectedSet.has(r.path)||r.dependencies.some(d=>!ids.has(d))))
      refuse('Godot returned a dependency report outside the reviewed selection.');
    // Validate again after dependency enumeration; no read of unreviewed source files.
    for(const r of resources)selectedFile(project,r.path);
    const dependencies=new Map(rows.map(r=>[ids.get(r.path)!,[...new Set(r.dependencies.map(d=>ids.get(d)!))].sort()]));
    manifest.resources=manifest.resources.map(r=>({...r,dependencies:manual.get(r.id)??dependencies.get(r.id)!})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    const json=JSON.stringify(manifest,null,2)+'\n',bytes=Buffer.from(json,'utf8');
    if(bytes.length>MAX_MANIFEST_BYTES)refuse('Reviewed manifest exceeds its byte limit.');
    const snapshot=parseManifest(bytes);
    const report:GodotReviewedReport|undefined=selectionVersion===2?{
      schema:'simcontext-godot-export-report/v1',selectionVersion:2,snapshotId:snapshot.snapshotId,
      projectId:manifest.project.id,verifiedLive:false,
      engineEnumeratedResources:inspected.length,ownerDeclaredScriptResources:manual.size,
      rows:manifest.resources.map(r=>({resourceId:r.id,evidence:manual.has(r.id)?'owner-declared-script-dependencies':'engine-external-dependency-metadata',dependencies:r.dependencies})),
    }:undefined;
    if(report&&Buffer.byteLength(JSON.stringify(report,null,2),'utf8')>MAX_MANIFEST_BYTES)refuse('Reviewed export report exceeds its byte limit.');
    writeFileSync(target,json,{encoding:'utf8',flag:'wx'});
    return {...(report?{report}:{}),manifest,engineVersion};
  }catch(error){
    if(error instanceof GodotExportError)throw error;
    throw new GodotExportError('Cannot export reviewed Godot metadata. Select a canonical trusted project, a valid bounded selection and a new writable JSON output.');
  }
}

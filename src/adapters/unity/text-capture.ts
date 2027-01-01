import {z} from 'zod';
import {createRequire} from 'node:module';
import {ConfigPolicy,Manifest,ReviewedRelativePath} from '../../contracts/index.js';
import {parseManifest} from '../../project/manifest.js';
import {analyzeGraph} from '../../project/graph.js';
import {captureSourceInventory,inspectReviewedInventory} from '../../source/inventory.js';
import {parseUnityExport} from './reviewed-export.js';
import type * as YAML from 'yaml';

const Selection=z.strictObject({
  unityTextSelectionVersion:z.literal(1),project:Manifest.shape.project,
  assets:z.array(ReviewedRelativePath.refine(p=>p.length<=160&&p.startsWith('Assets/')&&/\.(unity|prefab|cs)$/.test(p),'Select explicit Unity scene, prefab or script paths in Assets.')).min(1).max(32),
  config:z.strictObject({name:z.string().max(64),tickRate:z.number().int(),maxPlayers:z.number().int()}),policy:ConfigPolicy,
});
const canonicalGuid=/^[0-9a-fA-F]{32}$/;
const zeroGuid=/^0{32}$/;
const typeOf=(path:string)=>path.endsWith('.unity')?'scene' as const:path.endsWith('.prefab')?'prefab' as const:'script' as const;
const opts={schema:'failsafe',strict:true,uniqueKeys:true,logLevel:'silent'} as const;
type Parser=typeof YAML;
export class UnityTextParserUnavailableError extends Error{
  constructor(){super('Unity text capture requires optional yaml 2.8.3 in the SimContext installation.');}
}
function decode(content:Buffer){const text=new TextDecoder('utf-8',{fatal:true}).decode(content);if(/[\u0000]/.test(text))throw new Error('Not Unity text serialization.');return text;}
function scalar(parser:Parser,value:unknown):string{
  if(!parser.isScalar(value)||typeof value.value!=='string'||value.tag||value.anchor)throw new Error('Unsupported Unity metadata scalar.');
  return value.value;
}
function fields(parser:Parser,node:YAML.YAMLMap):Map<string,unknown>{
  return new Map(node.items.map(pair=>[scalar(parser,pair.key),pair.value]));
}
/** Do not convert YAML to JS: aliases/tags could expand or alter meaning.
 * Traverse the bounded syntax tree and inspect only scalar mapping keys. */
function walk(parser:Parser,roots:readonly unknown[],visit:(map:Map<string,unknown>)=>void){
  const pending=[...roots];let count=0;
  while(pending.length){
    const raw=pending.pop();
    if(raw===null||raw===undefined)continue;
    if(++count>60000||parser.isAlias(raw)||!parser.isNode(raw)||raw.tag||
      ('anchor' in raw&&raw.anchor))throw new Error('Unsupported or oversized Unity YAML structure.');
    if(parser.isMap(raw)){
      const map=fields(parser,raw);
      visit(map);
      for(const value of map.values())pending.push(value);
    }else if(parser.isSeq(raw))pending.push(...raw.items);
    else if(!parser.isScalar(raw))throw new Error('Unsupported Unity YAML structure.');
  }
}
export function parseUnityMetaGuid(parser:Parser,content:Buffer){
  const text=decode(content);
  const doc=parser.parseDocument(text,opts);
  if(doc.errors.length||doc.warnings.length||!parser.isMap(doc.contents))throw new Error('Invalid Unity meta file.');
  walk(parser,[doc.contents],()=>{});
  const value=scalar(parser,fields(parser,doc.contents).get('guid'));
  if(!canonicalGuid.test(value)||zeroGuid.test(value))throw new Error('Invalid Unity asset GUID.');
  return value.toLowerCase();
}
function sceneReferences(parser:Parser,text:string){
  // Unity's known directives and object headers are a custom YAML subset.
  // Convert only exact headers to plain document boundaries (not asset data).
  const lines=text.split(/\r?\n/);
  if(lines[0]!=='%YAML 1.1'||lines[1]!=='%TAG !u! tag:unity3d.com,2011:')throw new Error('Expected Unity text serialization headers.');
  let headers=0;
  const sanitized=lines.slice(2).map(line=>{
    if(/^--- !u!\d+ &-?\d+(?: stripped)?$/.test(line)){headers++;return '---';}
    if(/^---(?:\s|$)|^%/.test(line))throw new Error('Unsupported Unity document header.');
    return line;
  }).join('\n');
  if(!headers||headers>512)throw new Error('Unsupported Unity document count.');
  const docs=parser.parseAllDocuments(sanitized,opts);
  if(docs.length!==headers||docs.some(d=>d.errors.length||d.warnings.length||!parser.isMap(d.contents)))throw new Error('Invalid Unity YAML documents.');
  const dependencies=new Set<string>();
  walk(parser,docs.map(d=>d.contents),map=>{
    if(!map.has('guid'))return;
    // Refuse unrecognized GUID-bearing maps rather than claim complete extraction.
    if(!map.has('fileID')||!map.has('type')||map.size!==3)throw new Error('Unsupported Unity external reference shape.');
    const guid=scalar(parser,map.get('guid')),fileID=scalar(parser,map.get('fileID')),type=scalar(parser,map.get('type'));
    if(!canonicalGuid.test(guid)||!/^[-]?\d+$/.test(fileID)||!/^\d+$/.test(type))throw new Error('Invalid Unity external reference.');
    if(zeroGuid.test(guid)||/^[-]?0+$/.test(fileID)){
      if(zeroGuid.test(guid)&&/^[-]?0+$/.test(fileID))return;
      throw new Error('Ambiguous Unity external reference.');
    }
    dependencies.add(guid.toLowerCase());
    if(dependencies.size>10)throw new Error('Too many selected direct references.');
  });
  return [...dependencies].sort();
}
/** Capture a review candidate using only explicit selected text assets and
 * their adjacent metas. No Editor, import, script execution, scan, or source-body output. */
export async function loadUnityYamlParser():Promise<Parser>{
  let parser:Parser;
  try{const metadata=createRequire(import.meta.url)('yaml/package.json') as {version?:unknown};
    if(metadata.version!=='2.8.3')throw new Error('Unsupported parser version.');
    parser=await import('yaml');}catch{throw new UnityTextParserUnavailableError();}
  return parser;
}
export async function captureUnityTextExport(root:string,input:unknown){
  const parser=await loadUnityYamlParser();
  const selection=Selection.parse(input);
  const paths=[...selection.assets].sort();
  if(new Set(paths.map(p=>p.normalize('NFC').toLowerCase())).size!==paths.length)throw new Error('Duplicate selected asset path.');
  const selected=paths.map((path,i)=>({id:'asset-'+i,path,type:typeOf(path)}));
  // Reuse the existing canonical-root, explicit file list, bounded hash and
  // repeat-stat safety checks, rather than introduce a new filesystem walker.
  const snapshot=parseManifest(Buffer.from(JSON.stringify({manifestVersion:1,project:selection.project,
    resources:selected.map(a=>({id:a.id,kind:'asset',version:'selected-text',description:'Explicit Unity text selection',dependencies:[]})),
    documentation:[],config:{...selection.config,resources:selected.map(a=>a.id)},policy:selection.policy})));
  const fileChoices=selected.flatMap(a=>[{id:a.id+'-body',resourceId:a.id,path:a.path},{id:a.id+'-meta',resourceId:a.id,path:a.path+'.meta'}]);
  const inventory=await captureSourceInventory(snapshot,root,{sourceFilesVersion:1,project:{id:selection.project.id,example:selection.project.example},files:fileChoices});
  if(!inventory.complete)throw new Error('Missing selected Unity asset or meta file.');
  const guids=new Map<string,string>(),refs=new Map<string,string[]>();
  await inspectReviewedInventory(snapshot,root,inventory,(choice,content)=>{
    const asset=selected.find(a=>a.id===choice.resourceId)!;
    if(choice.id.endsWith('-meta'))guids.set(asset.id,parseUnityMetaGuid(parser,content));
    else if(asset.type==='script')refs.set(asset.id,[]); // Not C# semantic dependency analysis.
    else refs.set(asset.id,sceneReferences(parser,decode(content)));
  });
  const candidate={unityExportVersion:1 as const,project:selection.project,documentation:[],config:selection.config,policy:selection.policy,
    assets:selected.map(a=>({guid:guids.get(a.id)!,path:a.path,type:a.type,directDependencies:refs.get(a.id)!}))};
  // Validate the existing portable contract before anything can be written.
  const manifest=parseUnityExport(Buffer.from(JSON.stringify(candidate))),graph=analyzeGraph(manifest.resources);
  return {candidate,evidence:'selected-unity-text-serialization-only' as const,verifiedEditor:false as const,selectedAssets:selected.length,
    selectedScriptAssets:selected.filter(a=>a.type==='script').length,declaredReferences:candidate.assets.reduce((n,a)=>n+a.directDependencies.length,0),
    graphValid:graph.valid,missingReferences:graph.missing.length};
}

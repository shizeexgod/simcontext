import { createHash } from 'node:crypto';
import { z } from 'zod';
import type * as TypeScript from 'typescript';
import { ResourceId, SourceDeclarationSymbol, SourceDeclarationQuery } from '../contracts/index.js';
import { MAX_MANIFEST_BYTES, type Snapshot } from '../project/manifest.js';
import { countTokens } from '../context/tokens.js';
import { inspectReviewedInventory, inventoryForSnapshot, type SourceInventory } from './inventory.js';
import {createCSharpParser,readCSharpDeclarations,CSHARP_PARSER_VERSION,CSharpParserUnavailableError} from './csharp-navigation.js';
export {CSharpParserUnavailableError} from './csharp-navigation.js';

const PARSER_VERSION='5.9.3';
const MAX_SYMBOLS=256, MAX_FILE_SYMBOLS=64, MAX_RESULTS=20, MAX_RESULT_BYTES=8192;
const hashId=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const fileFields={id:ResourceId,resourceId:ResourceId,digest:hashId,bytes:z.number().int().min(0).max(1024*1024),symbols:z.array(SourceDeclarationSymbol).max(MAX_FILE_SYMBOLS)};
const FileV1=z.strictObject({id:fileFields.id,resourceId:fileFields.resourceId,language:z.enum(['typescript','javascript']),
  digest:fileFields.digest,bytes:fileFields.bytes,symbols:fileFields.symbols});
const FileV2=z.strictObject({id:fileFields.id,resourceId:fileFields.resourceId,language:z.literal('csharp'),
  digest:fileFields.digest,bytes:fileFields.bytes,symbols:fileFields.symbols});
const File=z.discriminatedUnion('language',[FileV1,FileV2]);
const BodyV1=z.strictObject({
  indexVersion:z.literal(1),project:z.strictObject({id:ResourceId,example:z.boolean()}),
  snapshotId:hashId,inventoryId:hashId,parserVersion:z.literal(PARSER_VERSION),files:z.array(FileV1).min(1).max(64),
});
const BodyV2=z.strictObject({
  indexVersion:z.literal(2),project:z.strictObject({id:ResourceId,example:z.boolean()}),
  snapshotId:hashId,inventoryId:hashId,parserVersion:z.literal(CSHARP_PARSER_VERSION),files:z.array(FileV2).min(1).max(64),
});
const Body=z.discriminatedUnion('indexVersion',[BodyV1,BodyV2]);
const Index=z.discriminatedUnion('indexVersion',[BodyV1.extend({indexId:hashId}),BodyV2.extend({indexId:hashId})]);
export type SourceNavigationIndex=z.output<typeof Index>;
type IndexedFile=z.output<typeof File>;
type SymbolEntry=z.output<typeof SourceDeclarationSymbol>;
type Parser=typeof TypeScript;
const digest=(value:unknown)=>'sha256:'+createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sorted=<T extends {id:string}>(items:readonly T[])=>[...items].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
function syntaxKind(path:string):'TS'|'TSX'|'JS'|'JSX'{
  if(/\.tsx$/.test(path))return 'TSX';if(/\.(ts|mts|cts)$/.test(path))return 'TS';
  if(/\.jsx$/.test(path))return 'JSX';if(/\.(js|mjs|cjs)$/.test(path))return 'JS';
  throw new Error('Unsupported reviewed source extension.');
}
function language(path:string):'typescript'|'javascript'|'csharp'{return path.endsWith('.cs')?'csharp':syntaxKind(path).startsWith('TS')?'typescript':'javascript';}
export class SourceParserUnavailableError extends Error {
  constructor(){super('Source indexing requires optional TypeScript 5.9.3. Install it explicitly alongside SimContext.');}
}
async function parser():Promise<Parser>{
  let ts:Parser;
  try{ts=(await import('typescript')).default as unknown as Parser;}catch{throw new SourceParserUnavailableError();}
  if(ts.version!==PARSER_VERSION)throw new SourceParserUnavailableError();
  return ts;
}
function declarations(ts:Parser,path:string,content:Buffer,remaining:number):SymbolEntry[]{
  const kind=syntaxKind(path);
  const source=new TextDecoder('utf-8',{fatal:true}).decode(content);
  // Use a fixed synthetic filename; the compiler receives bytes only, not source paths, config or a host.
  const sf=ts.createSourceFile('reviewed.'+kind.toLowerCase(),source,ts.ScriptTarget.Latest,true,ts.ScriptKind[kind]);
  const diagnostics=(sf as TypeScript.SourceFile & {readonly parseDiagnostics: readonly TypeScript.Diagnostic[]}).parseDiagnostics;
  if(!Array.isArray(diagnostics)||diagnostics.length) throw new Error('Reviewed file has parser diagnostics.');
  const entries:SymbolEntry[]=[];
  const nameOf=(node:TypeScript.Node|undefined):string|undefined=>
    node&&(ts.isIdentifier(node)||ts.isPrivateIdentifier(node))?node.text:undefined;
  const exported=(node:TypeScript.Node):boolean=>ts.canHaveModifiers(node)&&
    (ts.getModifiers(node)?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)??false);
  const add=(node:TypeScript.Node,name:string|undefined,kind:SymbolEntry['kind'],container:string|null,exportedDeclaration:boolean)=>{
    if(name===undefined)return;
    if(entries.length>=MAX_FILE_SYMBOLS||entries.length>=remaining)throw new Error('Selected declaration limit exceeded.');
    const startLine=sf.getLineAndCharacterOfPosition(node.getStart(sf)).line+1;
    const endLine=sf.getLineAndCharacterOfPosition(Math.max(node.getStart(sf),node.getEnd()-1)).line+1;
    entries.push(SourceDeclarationSymbol.parse({name,kind,container,exported:exportedDeclaration,startLine,endLine}));
  };
  for(const statement of sf.statements){
    if(ts.isFunctionDeclaration(statement))add(statement,nameOf(statement.name),'function',null,exported(statement));
    else if(ts.isClassDeclaration(statement)){
      const name=nameOf(statement.name);
      add(statement,name,'class',null,exported(statement));
      if(name!==undefined)for(const member of statement.members){
        if(ts.isMethodDeclaration(member))add(member,nameOf(member.name),'method',name,false);
        else if(ts.isConstructorDeclaration(member))add(member,'constructor','constructor',name,false);
        else if(ts.isGetAccessorDeclaration(member))add(member,nameOf(member.name),'getter',name,false);
        else if(ts.isSetAccessorDeclaration(member))add(member,nameOf(member.name),'setter',name,false);
      }
    }else if(ts.isInterfaceDeclaration(statement))add(statement,nameOf(statement.name),'interface',null,exported(statement));
    else if(ts.isTypeAliasDeclaration(statement))add(statement,nameOf(statement.name),'type',null,exported(statement));
    else if(ts.isEnumDeclaration(statement))add(statement,nameOf(statement.name),'enum',null,exported(statement));
    else if(ts.isVariableStatement(statement))for(const declaration of statement.declarationList.declarations)
      add(declaration,nameOf(declaration.name),'variable',null,exported(statement));
  }
  return entries;
}
function assertSize(files:readonly IndexedFile[]){
  if(files.reduce((n,f)=>n+f.symbols.length,0)>MAX_SYMBOLS)throw new Error('Selected declaration limit exceeded.');
}
function bodyIdentity(body:z.output<typeof Body>):string{return digest({...body,files:sorted<IndexedFile>(body.files)});}
export function parseSourceNavigationJson(bytes:Uint8Array):unknown{
  if(!bytes.length||bytes.length>MAX_MANIFEST_BYTES)throw new Error('Source navigation artifact must be bounded JSON.');
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new Error('Invalid source navigation JSON.');}
}
/** Build the current static index after hashing every selected file. Reused
 * rows come only from an independently validated previous index and exact
 * selected file identity. The parser is never loaded for a fully reused index. */
async function buildReviewedIndex(snapshot:Snapshot,root:string,expected:SourceInventory,reused:ReadonlyMap<string,IndexedFile>){
  const isCSharp=expected.files.every(f=>language(f.path)==='csharp');
  if(!isCSharp&&expected.files.some(f=>language(f.path)==='csharp'))throw new Error('Mixed C# and TS/JS inventories are not supported in one index.');
  const files:IndexedFile[]=[...reused.values()];
  const requiresParser=files.length!==expected.files.length;
  const ts=requiresParser&&!isCSharp?await parser():undefined,cs=requiresParser&&isCSharp?await createCSharpParser():undefined;
  let remaining=MAX_SYMBOLS-files.reduce((n,f)=>n+f.symbols.length,0);
  const captureDeadline=Date.now()+15000;
  try{
    const actual=await inspectReviewedInventory(snapshot,root,expected,(choice,content)=>{
      const symbols=cs?readCSharpDeclarations(cs,content,remaining,captureDeadline):declarations(ts!,choice.path,content,remaining);
      remaining-=symbols.length;
      const reviewed=expected.files.find(f=>f.id===choice.id)!;
      files.push(File.parse({id:choice.id,resourceId:choice.resourceId,language:language(choice.path),digest:reviewed.digest,bytes:reviewed.bytes,symbols}));
    },choice=>!reused.has(choice.id));
    const body=Body.parse({indexVersion:isCSharp?2:1,project:actual.project,snapshotId:actual.snapshotId,inventoryId:actual.inventoryId,
      parserVersion:isCSharp?CSHARP_PARSER_VERSION:PARSER_VERSION,files:sorted(files)});
    assertSize(body.files);
    const index={...body,indexId:bodyIdentity(body)};
    if(Buffer.byteLength(JSON.stringify(index,null,2),'utf8')>MAX_MANIFEST_BYTES)throw new Error('Index byte limit exceeded.');
    return index;
  }finally{cs?.delete();}
}
/** Local-only syntax declarations from exact, guarded, reviewed source bytes. No module resolution or execution. */
export async function captureSourceNavigation(snapshot:Snapshot,root:string,inventory:unknown):Promise<SourceNavigationIndex>{
  try{return await buildReviewedIndex(snapshot,root,inventoryForSnapshot(snapshot,inventory),new Map());}
  catch(error){
    if(error instanceof SourceParserUnavailableError||error instanceof CSharpParserUnavailableError)throw error;
    throw new Error('Cannot index reviewed source: use a matching complete homogeneous C# or TS/JS inventory, stable canonical files, valid UTF-8 syntax and declaration limits.');
  }
}

/** Refingerprint all selected current source bytes, reparse only nonmatching
 * reviewed file identities, and generate the same index shape as capture.
 * No old filesystem roots are read. The caller must trust the old reviewed
 * artifacts; identity hashes are consistency checks, not signatures. */
export async function refreshSourceNavigation(before:Snapshot,beforeInventory:unknown,beforeIndex:unknown,
  current:Snapshot,root:string,currentInventory:unknown){
  try{
    const previous=inventoryForSnapshot(before,beforeInventory),old=validatedIndex(previous,beforeIndex);
    const expected=inventoryForSnapshot(current,currentInventory);
    if(previous.project.id!==expected.project.id||previous.project.example!==expected.project.example)
      throw new Error('Reviewed source refresh requires the same project.');
    const oldFiles=new Map(previous.files.map(f=>[f.id,f])),oldRows=new Map(old.files.map(f=>[f.id,f]));
    const newIds=new Set(expected.files.map(f=>f.id)),reused=new Map<string,IndexedFile>();
    for(const file of expected.files){
      const prior=oldFiles.get(file.id),row=oldRows.get(file.id);
      if(prior&&row&&prior.path===file.path&&prior.resourceId===file.resourceId&&prior.digest===file.digest&&prior.bytes===file.bytes&&
        row.language===language(file.path))reused.set(file.id,row);
    }
    const index=await buildReviewedIndex(current,root,expected,reused);
    return {index,report:{schema:'simcontext-source-navigation-refresh/v1' as const,
      evidence:'reviewed-index-row-reuse-and-current-selected-byte-check' as const,
      verifiedLive:false as const,beforeIndexId:old.indexId,indexId:index.indexId,
      beforeInventoryId:previous.inventoryId,inventoryId:expected.inventoryId,
      checkedFiles:expected.files.length,reusedFileIds:[...reused.keys()].sort(),
      parsedFileIds:expected.files.filter(f=>!reused.has(f.id)).map(f=>f.id).sort(),
      removedFileIds:previous.files.filter(f=>!newIds.has(f.id)).map(f=>f.id).sort()}};
  }catch(error){
    if(error instanceof SourceParserUnavailableError||error instanceof CSharpParserUnavailableError)throw error;
    throw new Error('Cannot refresh reviewed source index: use valid same-project prior artifacts, matching complete current reviewed inventory and stable canonical selected files.');
  }
}

function validatedIndex(expected:SourceInventory,raw:unknown):SourceNavigationIndex{
  const index=Index.parse(raw);
  const {indexId,...body}=index;
  if(index.project.id!==expected.project.id||index.project.example!==expected.project.example||
    index.snapshotId!==expected.snapshotId||index.inventoryId!==expected.inventoryId||bodyIdentity(body)!==indexId||
    index.files.length!==expected.files.length||new Set(index.files.map(f=>f.id)).size!==index.files.length||
    Buffer.byteLength(JSON.stringify(index,null,2),'utf8')>MAX_MANIFEST_BYTES)throw new Error('Invalid source index binding.');
  assertSize(index.files);
  for(const f of index.files){
    const entry=expected.files.find(e=>e.id===f.id);
    if(!entry||entry.resourceId!==f.resourceId||entry.digest!==f.digest||entry.bytes!==f.bytes||language(entry.path)!==f.language||
      f.symbols.some(s=>s.endLine>f.bytes+1||s.startLine>f.bytes+1||
        (index.indexVersion===1?
          (!['function','class','interface','type','enum','variable','method','constructor','getter','setter'].includes(s.kind)||
          ((s.kind==='method'||s.kind==='constructor'||s.kind==='getter'||s.kind==='setter')?(s.container===null||s.exported):s.container!==null)):
          (!['class','struct','record','interface','enum','delegate','method','constructor','property','field'].includes(s.kind)||
          (['method','constructor','property','field'].includes(s.kind)&&s.container===null)))))
      throw new Error('Invalid source index file mapping or declaration.');
  }
  return index;
}
const normalized=(v:string)=>v.normalize('NFC').toLowerCase();
interface LookupOptions {resourceIds?:readonly string[];maxResults?:number;maxBytes?:number;maxTokens?:number;}
/** Validate and clone selected artifacts once. Returned rows are new objects, no file reads or parser imports. */
export function createSourceNavigationLookup(snapshot:Snapshot,inventory:unknown,indexArtifact:unknown){
  const expected=inventoryForSnapshot(snapshot,inventory), index=validatedIndex(expected,indexArtifact);
  const known=new Set(snapshot.manifest.resources.map(r=>r.id));
  const paths=new Map(expected.files.map(f=>[f.id,f.path]));
  function collectCandidates(query:string,options:Pick<LookupOptions,'resourceIds'>={}){
    const needle=normalized(SourceDeclarationQuery.parse(query));
    const resourceIds=options.resourceIds===undefined?undefined:new Set(options.resourceIds);
    if(resourceIds&&[...resourceIds].some(id=>!known.has(id)))throw new Error('Unknown manifest resource ID.');
    return index.files.filter(file=>!resourceIds||resourceIds.has(file.resourceId)).flatMap(file=>file.symbols.flatMap(symbol=>{
      const name=normalized(symbol.name),qualified=normalized(symbol.container?symbol.container+'.'+symbol.name:symbol.name);
      const score=name===needle||qualified===needle?3:name.startsWith(needle)||qualified.startsWith(needle)?2:name.includes(needle)||qualified.includes(needle)?1:0;
      return score?[{score,fileId:file.id,resourceId:file.resourceId,path:paths.get(file.id)!,language:file.language,...symbol}]:[];
    })).sort((a,b)=>b.score-a.score||(a.fileId<b.fileId?-1:a.fileId>b.fileId?1:0)||a.startLine-b.startLine||a.endLine-b.endLine);
  }
  function search(query:string,options:LookupOptions={}){
    const candidates=collectCandidates(query,options);
    const matches:Omit<(typeof candidates)[number],'score'>[]=[];
    for(const {score,...row} of candidates){
      if(matches.length>=(options.maxResults??MAX_RESULTS))break;
      const payload=JSON.stringify([...matches,row]);
      if(Buffer.byteLength(payload,'utf8')<=(options.maxBytes??MAX_RESULT_BYTES)&&
        (options.maxTokens===undefined||countTokens(payload)<=options.maxTokens))matches.push(row);
    }
    return {schema:'simcontext-source-navigation-search/v1' as const,evidence:'reviewed-static-syntax-index' as const,
      project:{...index.project},snapshotId:index.snapshotId,inventoryId:index.inventoryId,indexId:index.indexId,parserVersion:index.parserVersion,
      verifiedLive:false as const,matched:candidates.length,returned:matches.length,projectedBytes:Buffer.byteLength(JSON.stringify(matches),'utf8'),matches};
  }
  const resourceIds=[...new Set(index.files.map(f=>f.resourceId))].sort();
  function coverage(){
    return {project:{...index.project},snapshotId:index.snapshotId,inventoryId:index.inventoryId,indexId:index.indexId,
      parserVersion:index.parserVersion,fileCount:index.files.length,declarationCount:index.files.reduce((n,f)=>n+f.symbols.length,0),
      resourceIds:[...resourceIds]};
  }
  // Clone only validated symbol metadata for local inspector; no source bodies or absolute paths.
  function reviewedFiles(){
    return index.files.map(file=>({id:file.id,resourceId:file.resourceId,path:paths.get(file.id)!,language:file.language,
      symbols:file.symbols.map(symbol=>({...symbol}))}));
  }
  // Internal bounded lookup; federation projects the complete reviewed candidate set globally.
  return {inventoryId:index.inventoryId,search,collectCandidates,coverage,reviewedFiles};
}
/** Search a selected static index; no source files, compiler or filesystem access required. */
export function searchSourceNavigation(snapshot:Snapshot,inventory:unknown,indexArtifact:unknown,query:string){
  try{return createSourceNavigationLookup(snapshot,inventory,indexArtifact).search(query);}
  catch{throw new Error('Cannot search reviewed source index: select matching project, inventory and bounded index, then a nonempty bounded symbol query.');}
}
export type SourceNavigationSearch=ReturnType<typeof searchSourceNavigation>;

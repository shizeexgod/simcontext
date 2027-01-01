import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createCSharpParser,readCSharpDeclarations} from '../source/csharp-navigation.js';

const req=createRequire(import.meta.url);
const peerVersions={'typescript':'5.9.3','@vscode/tree-sitter-wasm':'0.3.1','yaml':'2.8.3'} as const;
type PeerName=keyof typeof peerVersions;
type PeerStatus='ready'|'missing'|'metadata-unavailable'|'version-mismatch'|'self-test-failed';
type PeerReport={requiredVersion:string;installedVersion:string|null;status:PeerStatus};
export const DOCTOR_FEATURES=['portable','ts-js','csharp','unity-text','unity-context'] as const;
export type DoctorFeature=typeof DOCTOR_FEATURES[number];

async function assess(name:PeerName,selfTest:()=>Promise<boolean>):Promise<PeerReport>{
  const expected=peerVersions[name];
  // Resolve only fixed installed package manifests. Never emit the resolved path,
  // environment, error details or any arbitrary package metadata.
  let version:unknown;
  try{version=(req(name+'/package.json') as {version?:unknown}).version;}
  catch{
    try{req.resolve(name);return {requiredVersion:expected,installedVersion:null,status:'metadata-unavailable'};}
    catch{return {requiredVersion:expected,installedVersion:null,status:'missing'};}
  }
  const installedVersion=typeof version==='string'&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version)&&version.length<=64?version:null;
  if(installedVersion!==expected)return {requiredVersion:expected,installedVersion,status:'version-mismatch'};
  let ok=false;
  try{ok=await selfTest();}catch{/* No absolute paths or package exception details. */}
  return {requiredVersion:expected,installedVersion,status:ok?'ready':'self-test-failed'};
}
/** Local-only readiness check: perform tiny synthetic parser self-tests.
 * Does not discover projects, change host configuration or use a network. */
export async function checkInstallation(){
  const meta=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8')) as {version?:unknown};
  if(typeof meta.version!=='string'||!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(meta.version))
    throw new Error('Invalid installed package version.');
  const nodeMajor=Number(process.versions.node.split('.')[0]),nodeSupported=Number.isInteger(nodeMajor)&&nodeMajor>=20;
  const typescript=await assess('typescript',async()=>{
    const ts=await import('typescript');
    if(ts.version!==peerVersions.typescript)return false;
    const sf=ts.createSourceFile('doctor.ts','export function probe(): number { return 1; }',ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
    const first=sf.statements[0];return !!first&&ts.isFunctionDeclaration(first)&&first.name?.text==='probe';
  });
  const csharp=await assess('@vscode/tree-sitter-wasm',async()=>{
    const parser=await createCSharpParser();
    try{return readCSharpDeclarations(parser,Buffer.from('public class Probe { public int Read() => 1; }'),8)
      .some(d=>d.name==='Read'&&d.kind==='method'&&d.container==='Probe');}finally{parser.delete();}
  });
  const yaml=await assess('yaml',async()=>{
    const parser=await import('yaml');
    const doc=parser.parseDocument('probe: {fileID: 1, guid: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa, type: 3}',{schema:'failsafe',strict:true});
    return !doc.errors.length&&!doc.warnings.length&&parser.isMap(doc.contents)&&parser.isMap(doc.contents.get('probe',true));
  });
  const features:Record<DoctorFeature,boolean>={portable:nodeSupported,'ts-js':nodeSupported&&typescript.status==='ready',
    csharp:nodeSupported&&csharp.status==='ready','unity-text':nodeSupported&&yaml.status==='ready','unity-context':nodeSupported&&csharp.status==='ready'};
  return {schema:'simcontext-installation-check/v1' as const,packageVersion:meta.version,node:{major:nodeMajor,supported:nodeSupported},
    peers:{typescript,'@vscode/tree-sitter-wasm':csharp,yaml},features,verifiedHost:false as const,verifiedEditor:false as const};
}

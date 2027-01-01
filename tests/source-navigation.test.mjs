import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,captureSourceInventory,captureSourceNavigation,refreshSourceNavigation,searchSourceNavigation,parseSourceNavigationJson} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const fixture=fileURLToPath(new URL('../examples/source-navigation/',import.meta.url));
const snapshot=parseManifest(readFileSync(new URL('../examples/harbor-project.json',import.meta.url)));
const selection=JSON.parse(readFileSync(join(fixture,'source-files.json'),'utf8'));
const bytes=x=>Buffer.from(JSON.stringify(x));
const clone=structuredClone;
function stage(){
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-source-navigation-')));
  const p=join(dir,'reviewed root Việt');mkdirSync(p);
  const root=realpathSync.native(p);
  for(const f of selection.files){const dest=join(root,f.path);mkdirSync(dirname(dest),{recursive:true});copyFileSync(join(fixture,f.path),dest);}
  return {dir,root,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
const capture=(f,files=selection,snap=snapshot)=>captureSourceInventory(snap,f.root,files);
const index=(f,inventory)=>captureSourceNavigation(snapshot,f.root,inventory);
const search=(inventory,artifact,query)=>searchSourceNavigation(snapshot,inventory,artifact,query);
const symbols=(artifact,fileId)=>artifact.files.find(f=>f.id===fileId).symbols;
const match=(report,name)=>report.matches.find(s=>s.name===name);
const tsFile=selection.files[0],jsFile=selection.files[1];

test('real TS/JS syntax declaration spans and export modifiers are indexed without comments or bodies',async()=>{
  const f=stage();
  try{
    const inventory=await capture(f),artifact=await index(f,inventory);
    assert.equal(artifact.parserVersion,'5.9.3');
    assert.equal(artifact.snapshotId,snapshot.snapshotId);assert.equal(artifact.inventoryId,inventory.inventoryId);
    assert.deepEqual(await index(f,inventory),artifact);
    const s=symbols(artifact,tsFile.id);
    assert.deepEqual(s.map(x=>[x.name,x.kind,x.exported]),[
      ['StockEntry','interface',true],['StockChange','type',true],['StockEvent','enum',true],['defaultCapacity','variable',true],
      ['normalizeAmount','function',true],['HarborInventory','class',true],['constructor','constructor',false],['addItem','method',false],
      ['count','getter',false],['count','setter',false],['#privateUtility','method',false],['ƯớcLượng','function',false],['text','variable',false],
    ]);
    const method=match(search(inventory,artifact,'HarborInventory.addItem'),'addItem');
    assert.equal(method.fileId,tsFile.id);assert.equal(method.resourceId,tsFile.resourceId);assert.equal(method.path,tsFile.path);
    assert.equal(method.container,'HarborInventory');assert.equal(method.language,'typescript');
    assert.equal(method.startLine,19);assert.equal(method.endLine,24);
    const js=match(search(inventory,artifact,'startJob'),'startJob');
    assert.equal(js.language,'javascript');assert.equal(js.startLine,2);assert.equal(js.endLine,4);
    assert.equal(match(search(inventory,artifact,'HarborJobs'),'HarborJobs').exported,true);
    assert.equal(match(search(inventory,artifact,'ƯỚCLƯỢNG'.normalize('NFD')),'ƯớcLượng').kind,'function');
    assert.equal(search(inventory,artifact,'Decoy').matched,0);
    assert.equal(search(inventory,artifact,'FakeDeclaration').matched,0);
    assert.equal(search(inventory,artifact,'nestedHelper').matched,0);
    const serialized=JSON.stringify(artifact);
    for(const secret of [f.root,'return newAmount','not-exported-source-body','function Decoy','FakeDeclaration','nestedHelper'])assert.ok(!serialized.includes(secret));
    assert.equal(search(inventory,artifact,'addItem').verifiedLive,false);
  }finally{f.cleanup();}
});

test('same metadata changed declaration positions require fresh byte inventory, old matching index is explicitly static',async()=>{
  const f=stage();
  try{
    const before=await capture(f),prior=await index(f,before),original=readFileSync(join(f.root,tsFile.path),'utf8');
    writeFileSync(join(f.root,tsFile.path),'// Added lines\n\n'+original);
    await assert.rejects(index(f,before));
    const fresh=await capture(f),current=await index(f,fresh);
    assert.equal(fresh.snapshotId,before.snapshotId);
    assert.notEqual(fresh.inventoryId,before.inventoryId);assert.notEqual(current.indexId,prior.indexId);
    assert.throws(()=>search(fresh,prior,'addItem'));
    const old=match(search(before,prior,'addItem'),'addItem'), now=match(search(fresh,current,'addItem'),'addItem');
    assert.equal(now.startLine,old.startLine+2);assert.equal(now.endLine,old.endLine+2);
    assert.equal(search(before,prior,'addItem').verifiedLive,false);
  }finally{f.cleanup();}
});

test('unsupported source, malformed syntax, non-UTF8, bounds, stale/missing/symlink file evidence fail without raw errors',async()=>{
  const f=stage();
  const reject=async(p)=>assert.rejects(p,e=>!String(e).includes(f.root)&&!String(e).includes('hidden-private-text'));
  try{
    const file=join(f.root,tsFile.path),original=readFileSync(file);
    const supported=await capture(f);
    for(const invalid of [
      Buffer.from('const hidden = "hidden-private-text"; const x = ;'),
      Buffer.from([0xff]),
      Buffer.from(Array.from({length:65},(_,i)=>'const declaration'+i+' = '+i+';').join('\n')),
      Buffer.from('const '+ 'x'.repeat(121)+' = 1;'),
    ]){
      writeFileSync(file,invalid);await reject(index(f, await capture(f)));
    }
    writeFileSync(file,original);
    const many={...selection,files:Array.from({length:5},(_,i)=>({id:'budget-'+i,resourceId:tsFile.resourceId,path:'src/budget-'+i+'.ts'}))};
    for(const item of many.files)writeFileSync(join(f.root,item.path),Array.from({length:60},(_,j)=>'const name'+j+'=0;').join('\n'));
    await reject(index(f,await capture(f,many)));
    const wrongPath='src/unsupported.py';writeFileSync(join(f.root,wrongPath),'public class Unsupported {}');
    await reject(index(f,await capture(f,{...selection,files:[{...tsFile,path:wrongPath}]})));
    rmSync(file);await reject(index(f,supported));
    const incomplete=await capture(f);
    await reject(index(f,incomplete));
    // Use an ordinary reviewed in-root target; never read unrelated paths.
    if(process.platform!=='win32'){
      symlinkSync(join(f.root,jsFile.path),file);
      await reject(index(f,supported));
    }
    const invalid=clone(supported);invalid.files[0].path='../outside.ts';
    await reject(index(f,invalid));
  }finally{f.cleanup();}
});

test('search validates exact artifact binding and enforces deterministic result limits',async()=>{
  const f=stage();
  try{
    writeFileSync(join(f.root,tsFile.path),Array.from({length:40},(_,i)=>'export function find'+i+'() { return '+i+'; }').join('\n'));
    const inventory=await capture(f),artifact=await index(f,inventory),result=search(inventory,artifact,'find');
    assert.equal(result.matched,40);assert.equal(result.returned,20);
    assert.equal(result.projectedBytes,Buffer.byteLength(JSON.stringify(result.matches),'utf8'));
    assert.ok(result.projectedBytes<=8192);
    assert.deepEqual(result,search(inventory,artifact,'FIND'));
    assert.equal(search(inventory,artifact,'find19').matches[0].name,'find19');
    for(const mutate of [
      a=>a.files[0].resourceId='jobs',a=>a.files[0].symbols[0].startLine=99,a=>a.inventoryId='sha256:'+'a'.repeat(64),
      a=>a.files.push(clone(a.files[0])),a=>a.files[0].symbols[0].name='../secret',
    ]){
      const bad=clone(artifact);mutate(bad);assert.throws(()=>search(inventory,bad,'find'));
    }
    for(const q of ['', 'x'.repeat(121)])assert.throws(()=>search(inventory,artifact,q));
    assert.throws(()=>search(inventory,artifact,'a\nb'));
    assert.throws(()=>parseSourceNavigationJson(Buffer.alloc(256*1024+1)));
    assert.throws(()=>parseSourceNavigationJson(Buffer.from([0xff])));
    const another=clone(snapshot.manifest);another.project.id='other-project';
    const otherSnap=parseManifest(bytes(another));
    const otherInventory=await capture(f,{...selection,project:{...selection.project,id:'other-project'}},otherSnap);
    assert.throws(()=>searchSourceNavigation(otherSnap,otherInventory,artifact,'find'));
  }finally{f.cleanup();}
});

test('actual CLI captures and searches selected artifacts; source not executed, changed input refused',()=>{
  const f=stage();
  try{
    const manifest=join(f.dir,'context Việt.json'),files=join(f.dir,'reviewed.json'),inv=join(f.dir,'inventory.json'),out=join(f.dir,'index.json');
    writeFileSync(manifest,bytes(snapshot.manifest));writeFileSync(files,bytes(selection));
    // Valid JavaScript statement that would throw if the source were executed.
    writeFileSync(join(f.root,jsFile.path),'throw new Error("hidden-execution-decoy");\nexport function available() {}\n');
    const run=args=>spawnSync(process.execPath,[cli,...args],{cwd:f.dir,encoding:'utf8',timeout:10000});
    const captured=run(['--capture-source',manifest,f.root,files]);assert.equal(captured.status,0,captured.stderr);writeFileSync(inv,captured.stdout);
    const indexed=run(['--index-source',manifest,f.root,inv]);assert.equal(indexed.status,0,indexed.stderr);writeFileSync(out,indexed.stdout);
    assert.ok(!indexed.stdout.includes('hidden-execution-decoy'));
    const queried=run(['--search-source',manifest,inv,out,'available']);
    assert.equal(queried.status,0,queried.stderr);assert.equal(JSON.parse(queried.stdout).matches[0].startLine,2);
    writeFileSync(join(f.root,jsFile.path),'export function changed() {}');
    const stale=run(['--index-source',manifest,f.root,inv]);assert.equal(stale.status,1,stale.stderr);assert.equal(stale.stdout,'');
    const tamper=JSON.parse(indexed.stdout);tamper.files[0].symbols[0].name='altered';writeFileSync(out,bytes(tamper));
    const invalid=run(['--search-source',manifest,inv,out,'altered']);assert.equal(invalid.status,1);assert.equal(invalid.stdout,'');
  }finally{f.cleanup();}
});


test('incremental TS/JS refresh checks all selected bytes and exactly matches full recapture',async()=>{
  const f=stage();
  try{
    const before=await capture(f),prior=await index(f,before);
    const unchanged=await refreshSourceNavigation(snapshot,before,prior,snapshot,f.root,before);
    assert.deepEqual(unchanged.index,prior);assert.equal(unchanged.report.checkedFiles,2);
    assert.deepEqual(unchanged.report.reusedFileIds,[tsFile.id,jsFile.id].sort());assert.deepEqual(unchanged.report.parsedFileIds,[]);
    const original=readFileSync(join(f.root,tsFile.path),'utf8');
    writeFileSync(join(f.root,tsFile.path),'// new comment\n'+original);
    const current=await capture(f);
    const refreshed=await refreshSourceNavigation(snapshot,before,prior,snapshot,f.root,current);
    assert.deepEqual(refreshed.index,await index(f,current));
    assert.deepEqual(refreshed.report.reusedFileIds,[jsFile.id]);assert.deepEqual(refreshed.report.parsedFileIds,[tsFile.id]);
    assert.equal(refreshed.report.verifiedLive,false);
    assert.equal(match(search(current,refreshed.index,'addItem'),'addItem').startLine,20);
    // Even fully reused metadata requires rechecking every current selected byte.
    await assert.rejects(()=>refreshSourceNavigation(snapshot,before,prior,snapshot,f.root,before));
    const bad={...prior,indexId:'sha256:'+'0'.repeat(64)};
    await assert.rejects(()=>refreshSourceNavigation(snapshot,before,bad,snapshot,f.root,current));
    // New snapshot identity with the same reviewed files preserves reused rows but not old snapshot pins.
    const renamed=structuredClone(snapshot.manifest);renamed.project.name='Revised project label';
    const after=parseManifest(bytes(renamed)),afterInventory=await capture(f,selection,after);
    const metadataRefresh=await refreshSourceNavigation(snapshot,current,refreshed.index,after,f.root,afterInventory);
    assert.deepEqual(metadataRefresh.index,await captureSourceNavigation(after,f.root,afterInventory));
    assert.deepEqual(metadataRefresh.report.parsedFileIds,[]);assert.notEqual(metadataRefresh.index.snapshotId,prior.snapshotId);
  }finally{f.cleanup();}
});
test('refresh reparses moved/rebound/new selection, excludes removed rows, preserves exact index and refuses overwrite',async()=>{
  const f=stage();
  try{
    const before=await capture(f),prior=await index(f,before);
    const moved={...tsFile,path:'src/moved.ts'};copyFileSync(join(f.root,tsFile.path),join(f.root,moved.path));
    const extra={id:'new-file',resourceId:jsFile.resourceId,path:'src/extra.js'};
    writeFileSync(join(f.root,extra.path),'export const NewItem=1;');
    const current=await capture(f,{...selection,files:[moved,extra]});
    const report=await refreshSourceNavigation(snapshot,before,prior,snapshot,f.root,current);
    assert.deepEqual(report.index,await index(f,current));
    assert.deepEqual(report.report.reusedFileIds,[]);assert.deepEqual(report.report.parsedFileIds,[moved.id,extra.id].sort());
    assert.deepEqual(report.report.removedFileIds,[jsFile.id]);
    const paths=['manifest.json','before.json','old-index.json','current.json','new-index.json'].map(p=>join(f.dir,p));
    for(const [path,value] of [[paths[0],snapshot.manifest],[paths[1],before],[paths[2],prior],[paths[3],current]])writeFileSync(path,bytes(value));
    const args=['--refresh-source-index',paths[0],paths[1],paths[2],paths[0],f.root,paths[3],paths[4]];
    const run=()=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:15000});
    const first=run();assert.equal(first.status,0,first.stderr);assert.deepEqual(JSON.parse(first.stdout),report.report);
    assert.deepEqual(JSON.parse(readFileSync(paths[4],'utf8')),report.index);
    const saved=readFileSync(paths[4]);const again=run();assert.equal(again.status,1);assert.equal(again.stdout,'');assert.deepEqual(readFileSync(paths[4]),saved);
    // A source check cannot be replaced with an index consistency hash.
    rmSync(join(f.root,moved.path));await assert.rejects(()=>refreshSourceNavigation(snapshot,before,prior,snapshot,f.root,current));
  }finally{f.cleanup();}
});

test('one edited file among 48 reviewed files reparses one, rehashes 48, and equals full capture',async()=>{
  const f=stage();
  try{
    const files=Array.from({length:48},(_,i)=>({id:'module-'+i,resourceId:tsFile.resourceId,path:'src/module'+i+'.ts'}));
    for(let i=0;i<files.length;i++)writeFileSync(join(f.root,files[i].path),'export const value'+i+'='+i+';\n');
    const chosen={...selection,files},before=await capture(f,chosen),prior=await index(f,before);
    writeFileSync(join(f.root,files[17].path),'export const changedValue=42;\n');
    const after=await capture(f,chosen),incremental=await refreshSourceNavigation(snapshot,before,prior,snapshot,f.root,after);
    assert.equal(incremental.report.checkedFiles,48);assert.equal(incremental.report.reusedFileIds.length,47);
    assert.deepEqual(incremental.report.parsedFileIds,[files[17].id]);
    assert.deepEqual(incremental.index,await index(f,after));
    assert.equal(search(after,incremental.index,'changedValue').matched,1);
    assert.equal(search(after,incremental.index,'value17').matched,0);
    const different=structuredClone(snapshot.manifest);different.project.id='different-project';
    const other=parseManifest(bytes(different)),otherSelection={...chosen,project:{id:'different-project',example:true}};
    const foreign=await capture(f,otherSelection,other);
    await assert.rejects(()=>refreshSourceNavigation(snapshot,before,prior,other,f.root,foreign));
  }finally{f.cleanup();}
});

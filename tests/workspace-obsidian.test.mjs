import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,existsSync,symlinkSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,serializeWorkspaceBundle,exportWorkspaceObsidianVault} from '../dist/index.js';
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const example=new URL('../examples/',import.meta.url),read=p=>readFileSync(new URL(p,example)),json=p=>JSON.parse(read(p));
const plan=json('csharp-pong-review/task-plan.json');
const selections=[{moduleId:'game',snapshot:parseManifest(read('csharp-pong-review/manifest.json'))},{moduleId:'core',snapshot:parseManifest(read('workspace-map/core.json'))}];
const navigation=[{moduleId:'game',inventory:json('csharp-pong-review/inventory.json'),index:json('csharp-pong-review/index.json')}];
const bytes=Buffer.from(serializeWorkspaceBundle(plan,selections,navigation));
test('actual reviewed workspace vault has resolvable module, resource and Canvas links with static C# coverage',()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-workspace-vault-')),out=join(dir,'vault');
  try{
    const result=exportWorkspaceObsidianVault(bytes,out);assert.equal(result.verifiedLive,false);assert.equal(result.modules,2);
    assert.equal(result.indexedResources,4);assert.equal(result.files,result.resources+result.modules+2);
    const note=readFileSync(join(out,'modules/m-game/r-pong.md'),'utf8');
    assert.ok(note.includes('[[modules/m-core/r-core|core/core]]')&&note.includes('[[modules/m-game/r-paddle|game/paddle]]'));
    assert.ok(note.includes('"name": "_Ready"')&&note.includes('"startLine": 19'));
    assert.ok(!note.includes('private Paddle')&&!note.includes('illustrative-only')&&!note.includes('Pong script;'));
    assert.ok(readFileSync(join(out,'modules/m-core/r-core.md'),'utf8').includes('No reviewed source index'));
    const canvas=JSON.parse(readFileSync(join(out,'Workspace.canvas'),'utf8'));
    assert.equal(canvas.nodes.filter(n=>n.type==='file').length,result.resources);
    const nodes=new Map(canvas.nodes.map(n=>[n.id,n]));assert.equal(nodes.size,canvas.nodes.length);
    assert.equal(canvas.edges.length,result.dependencies);
    for(const n of canvas.nodes)if(n.type==='file')assert.ok(existsSync(join(out,n.file)));
    for(const e of canvas.edges)assert.ok(nodes.has(e.fromNode)&&nodes.has(e.toNode));
    assert.equal(canvas.edges.filter(e=>e.label==='cross-module dependency').length,1);
    assert.ok(canvas.edges.some(e=>nodes.get(e.fromNode).file==='modules/m-game/r-pong.md'&&nodes.get(e.toNode).file==='modules/m-core/r-core.md'));
    const index=readFileSync(join(out,'Workspace.md'),'utf8');assert.ok(index.includes(result.bundleId));assert.ok(index.includes('not live-synchronized'));
    assert.throws(()=>exportWorkspaceObsidianVault(bytes,out));assert.equal(readFileSync(join(out,'Workspace.md'),'utf8'),index);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('module-qualified reserved-name resources remain distinct; CLI refuses existing, symlink and invalid graph destinations',{timeout:30000},()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-vault-cli-')),bundle=join(dir,'bundle.json'),out=join(dir,'new');
  const run=destination=>spawnSync(process.execPath,[cli,'--export-workspace-obsidian',bundle,destination],{cwd:dir,encoding:'utf8',timeout:10000});
  const snap=id=>parseManifest(Buffer.from(JSON.stringify({manifestVersion:1,project:{id,name:id,sdkVersion:'1',example:true},resources:[
    {id:'con',kind:'shared',description:'private description',version:'1',dependencies:[]}],
    documentation:[],config:{name:id,tickRate:20,maxPlayers:8,resources:['con']},policy:{tickRate:{min:10,max:60},maxPlayers:{min:1,max:32}}})));
  const selected=[{moduleId:'con',snapshot:snap('first')},{moduleId:'nul',snapshot:snap('second')}];
  const reviewed={workspaceVersion:1,workspace:{id:'reserved-ids',example:true},modules:selected.map(({moduleId,snapshot})=>({id:moduleId,projectId:snapshot.manifest.project.id,snapshotId:snapshot.snapshotId})),
    links:[{consumer:{moduleId:'nul',resourceId:'con'},prerequisite:{moduleId:'con',resourceId:'con'}}]};
  try{
    writeFileSync(bundle,serializeWorkspaceBundle(reviewed,selected));
    const made=run(out);assert.equal(made.status,0,made.stderr);
    assert.ok(existsSync(join(out,'modules/m-con/r-con.md'))&&existsSync(join(out,'modules/m-nul/r-con.md')));
    assert.ok(readFileSync(join(out,'modules/m-nul/r-con.md'),'utf8').includes('[[modules/m-con/r-con|con/con]]'));
    const again=run(out);assert.equal(again.status,1);assert.equal(again.stdout,'');
    const empty=join(dir,'empty');mkdirSync(empty);assert.equal(run(empty).status,1);assert.deepEqual(readdirSync(empty),[]);
    const alias=join(dir,'alias');symlinkSync(empty,alias,process.platform==='win32'?'junction':'dir');
    assert.equal(run(alias).status,1);assert.deepEqual(readdirSync(empty),[]);
    const cyclic=structuredClone(reviewed);cyclic.links.push({consumer:{moduleId:'con',resourceId:'con'},prerequisite:{moduleId:'nul',resourceId:'con'}});
    writeFileSync(bundle,serializeWorkspaceBundle(cyclic,selected));
    const invalid=join(dir,'invalid');assert.equal(run(invalid).status,1);assert.equal(existsSync(invalid),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

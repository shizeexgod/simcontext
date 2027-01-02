import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,copyFileSync,readFileSync,writeFileSync,realpathSync,existsSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {parseManifest,captureSourceInventory,createGuardedManifestContext,createGuardedGodotContext,checkGuardedGodotContext} from '../dist/index.js';
const fixture=fileURLToPath(new URL('../examples/godot-native/',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const expected=parseManifest(readFileSync(new URL('../examples/context-evaluation/godot-native-context.json',import.meta.url)));
const engine=process.env.GODOT_BIN||'godot';
const write=(path,value)=>writeFileSync(path,JSON.stringify(value));
const scene='[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Resource" path="res://Data/Rules.tres" id="1_rules"]\n\n[node name="Workshop" type="Node3D"]\nmetadata/workshop_rules = ExtResource("1_rules")\n';
const resource='[gd_resource type="Resource" format=3]\n\n[resource]\nresource_name = "Reviewed Workshop rules"\n';

test('same installed reviewed native exporter works on two independent projects without executing an autoload',{timeout:120000},()=>{
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-godot-reviewed-')));
  try{
    const env={...process.env,GODOT_BIN:engine,XDG_CACHE_HOME:join(dir,'cache'),XDG_CONFIG_HOME:join(dir,'config'),XDG_DATA_HOME:join(dir,'data')};
    const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,env,encoding:'utf8',timeout:35000,maxBuffer:2*1024*1024});
    const original=join(dir,'original');mkdirSync(original);
    for(const f of ['project.godot','Arena.tscn','SpawnRules.tres','Decor.tres'])copyFileSync(join(fixture,f),join(original,f));
    const arenaOut=join(dir,'arena.json');
    const arena=run('--export-godot',original,join(fixture,'reviewed-selection.json'),arenaOut);
    assert.equal(arena.status,0,arena.stderr);
    assert.equal(arena.stdout.trim(),'Wrote reviewed Godot resource manifest.');
    const observed=parseManifest(readFileSync(arenaOut));
    assert.equal(observed.snapshotId,expected.snapshotId);
    // Independent tiny project, no copied or modified export script. Its main
    // scene and autoload would be executable if a SceneTree were started.
    const project=join(dir,'Workshop Việt');mkdirSync(project);mkdirSync(join(project,'Data'));mkdirSync(join(project,'Scenes'));
    writeFileSync(join(project,'project.godot'),'config_version=5\n\n[application]\nconfig/name="Reviewed Workshop"\nrun/main_scene="res://Scenes/Workshop.tscn"\n\n[autoload]\nSentinel="*res://Sentinel.gd"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n');
    writeFileSync(join(project,'Sentinel.gd'),'extends Node\nfunc _init():\n\tvar f = FileAccess.open("res://sentinel-ran.txt", FileAccess.WRITE)\n\tf.store_string("autoload executed")\n\tf.close()\n');
    writeFileSync(join(project,'Scenes','Workshop.tscn'),scene);
    writeFileSync(join(project,'Data','Rules.tres'),resource);
    writeFileSync(join(project,'Unused.tres'),resource);
    const selection={selectionVersion:1,project:{id:'reviewed-workshop',name:'Workshop',sdkVersion:'owner-picked',example:true},
      resources:[{path:'Scenes/Workshop.tscn',id:'workshop',kind:'asset',description:'Owner reviewed scene',version:'2'},
        {path:'Data/Rules.tres',id:'workshop-rules',kind:'configuration',description:'Owner reviewed rules',version:'3'}],
      documentation:[],config:{name:'owner-picked',tickRate:37,maxPlayers:5,resources:['workshop','workshop-rules']},
      policy:{tickRate:{min:10,max:60},maxPlayers:{min:1,max:20}}};
    const selected=join(dir,'reviewed selection.json'),out=join(dir,'workshop.json');write(selected,selection);
    const result=run('--export-godot',project,selected,out);assert.equal(result.status,0,result.stderr);
    const data=parseManifest(readFileSync(out)).manifest;
    assert.deepEqual(data.resources.map(r=>[r.id,r.dependencies]),[['workshop',['workshop-rules']],['workshop-rules',[]]]);
    assert.equal(data.project.id,'reviewed-workshop');assert.deepEqual(data.config,selection.config);
    assert.equal(existsSync(join(project,'sentinel-ran.txt')),false);
    assert.ok(!readFileSync(out,'utf8').includes('Unused'));assert.ok(!readFileSync(out,'utf8').includes('res://'));
    assert.ok(!readFileSync(out,'utf8').includes(project));
    const checked=run('--check-manifest',out);assert.equal(checked.status,0,checked.stderr);
    const graph=JSON.parse(checked.stdout).graph;assert.deepEqual(graph.loadOrder,['workshop-rules','workshop']);
    const html=join(dir,'inspector.html');assert.equal(run('--inspect',out,html).status,0);assert.ok(readFileSync(html,'utf8').includes('workshop-rules'));
    const saved=readFileSync(out);assert.equal(run('--export-godot',project,selected,out).status,1);assert.deepEqual(readFileSync(out),saved);
    assert.equal(run('--export-godot',project,selected,join(project,'unexpected.json')).status,1);
    assert.equal(existsSync(join(project,'unexpected.json')),false);

    // Actual dependency removed from selection: engine reports the unapproved
    // edge from the selected scene, not a guessed scan of nearby assets.
    const incomplete=structuredClone(selection);incomplete.resources.pop();incomplete.config.resources=['workshop'];write(selected,incomplete);
    const missing=join(dir,'missing.json'),refused=run('--export-godot',project,selected,missing);
    assert.equal(refused.status,1,refused.stderr);assert.match(refused.stderr,/dependency outside the reviewed resource selection/);
    assert.equal(existsSync(missing),false);
    assert.equal(existsSync(join(project,'sentinel-ran.txt')),false);

    // Strict metadata, duplicate/case aliases, traversal, unsupported file,
    // missing selected file and output destinations fail without artifact.
    for(const bad of [
      {...selection,command:'no'},
      {...selection,resources:[...selection.resources,{...selection.resources[0],id:'duplicate',path:'scenes/workshop.tscn'}]},
      {...selection,resources:[{...selection.resources[0],path:'../Outside.tscn'}]},
      {...selection,resources:[{...selection.resources[0],path:'Sentinel.gd'}]},
      {...selection,resources:[{...selection.resources[0],path:'Missing.tscn'}]},
      {...selection,policy:{...selection.policy,tickRate:{min:60,max:10}}},
    ]){
      write(selected,bad);assert.equal(run('--export-godot',project,selected,missing).status,1);assert.equal(existsSync(missing),false);
    }
    // A symlink to even an otherwise approved resource is not a reviewed path.
    if(process.platform!=='win32'){
      symlinkSync(join(project,'Data','Rules.tres'),join(project,'Alias.tres'));
      write(selected,{...selection,resources:[{...selection.resources[1],path:'Alias.tres'}]});
      assert.equal(run('--export-godot',project,selected,missing).status,1);assert.equal(existsSync(missing),false);
    }
    // Referenced tool script is an unsupported/unapproved external dependency.
    // Dependency metadata is enumerated, but the authored script must not run.
    writeFileSync(join(project,'Tool.gd'),'@tool\nextends Node3D\nfunc _init():\n\tvar f = FileAccess.open("res://tool-ran.txt", FileAccess.WRITE)\n\tf.store_string("tool executed")\n\tf.close()\n');
    writeFileSync(join(project,'Scenes','Workshop.tscn'),'[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://Tool.gd" id="1_tool"]\n\n[node name="Workshop" type="Node3D"]\nscript = ExtResource("1_tool")\n');
    write(selected,selection);const toolRefused=run('--export-godot',project,selected,missing);
    assert.equal(toolRefused.status,1,toolRefused.stderr);assert.match(toolRefused.stderr,/dependency outside the reviewed resource selection/);
    assert.equal(existsSync(missing),false);assert.equal(existsSync(join(project,'tool-ran.txt')),false);
    // Real scene edge changes after an explicit scene edit, no rescan.
    writeFileSync(join(project,'Scenes','Workshop.tscn'),'[gd_scene format=3]\n\n[node name="Workshop" type="Node3D"]\n');
    write(selected,selection);const changed=join(dir,'changed.json');
    assert.equal(run('--export-godot',project,selected,changed).status,0);
    assert.deepEqual(parseManifest(readFileSync(changed)).manifest.resources.find(r=>r.id==='workshop').dependencies,[]);
    assert.equal(existsSync(join(project,'sentinel-ran.txt')),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('selection v2 approves script edges without loading script dependencies; provenance is separately pinned',{timeout:120000},()=>{
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-godot-script-')));
  try{
    const project=join(dir,'Script Workshop');mkdirSync(project);mkdirSync(join(project,'Scripts'));
    const env={...process.env,GODOT_BIN:engine,XDG_CACHE_HOME:join(dir,'cache'),XDG_CONFIG_HOME:join(dir,'config'),XDG_DATA_HOME:join(dir,'data')};
    const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,env,encoding:'utf8',timeout:35000,maxBuffer:2*1024*1024});
    writeFileSync(join(project,'project.godot'),'config_version=5\n\n[application]\nconfig/name="Script Workshop"\nrun/main_scene="res://Workshop.tscn"\n');
    writeFileSync(join(project,'Workshop.tscn'),'[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://Scripts/Tool.gd" id="1_tool"]\n\n[node name="Workshop" type="Node3D"]\nscript = ExtResource("1_tool")\n');
    writeFileSync(join(project,'Scripts','Tool.gd'),'@tool\nextends Node3D\nconst Helper = preload("res://Scripts/Helper.gd")\nfunc _init():\n\tvar f = FileAccess.open("res://tool-ran.txt", FileAccess.WRITE)\n\tf.store_string("tool executed")\n\tf.close()\n');
    writeFileSync(join(project,'Scripts','Helper.gd'),'@tool\nextends RefCounted\nfunc _init():\n\tvar f = FileAccess.open("res://helper-ran.txt", FileAccess.WRITE)\n\tf.store_string("helper executed")\n\tf.close()\n');
    const selection={selectionVersion:2,project:{id:'script-workshop',name:'Script Workshop',sdkVersion:'reviewed',example:true},
      resources:[{path:'Workshop.tscn',id:'workshop',kind:'asset',description:'Owner reviewed scene',version:'1'},
        {path:'Scripts/Tool.gd',id:'tool-script',kind:'shared',description:'Owner reviewed script',version:'1',dependencies:['helper-script']},
        {path:'Scripts/Helper.gd',id:'helper-script',kind:'shared',description:'Owner reviewed helper',version:'1',dependencies:[]}],
      documentation:[],config:{name:'reviewed',tickRate:20,maxPlayers:4,resources:['workshop','tool-script','helper-script']},policy:{tickRate:{min:10,max:60},maxPlayers:{min:1,max:20}}};
    const selected=join(dir,'selection.json'),out=join(dir,'context.json');write(selected,selection);
    const exported=run('--export-godot',project,selected,out);assert.equal(exported.status,0,exported.stderr);
    const snapshot=parseManifest(readFileSync(out)),report=JSON.parse(exported.stdout);
    assert.deepEqual(snapshot.manifest.resources.map(r=>[r.id,r.dependencies]),[['helper-script',[]],['tool-script',['helper-script']],['workshop',['tool-script']]]);
    assert.deepEqual(report,{schema:'simcontext-godot-export-report/v1',selectionVersion:2,snapshotId:snapshot.snapshotId,projectId:'script-workshop',
      verifiedLive:false,engineEnumeratedResources:1,ownerDeclaredScriptResources:2,
      rows:[{resourceId:'helper-script',evidence:'owner-declared-script-dependencies',dependencies:[]},
        {resourceId:'tool-script',evidence:'owner-declared-script-dependencies',dependencies:['helper-script']},
        {resourceId:'workshop',evidence:'engine-external-dependency-metadata',dependencies:['tool-script']}]});
    assert.ok(!exported.stdout.includes('res://'));assert.ok(!exported.stdout.includes(project));assert.ok(!exported.stdout.includes('Tool.gd'));
    assert.equal(existsSync(join(project,'tool-ran.txt')),false);assert.equal(existsSync(join(project,'helper-ran.txt')),false);
    assert.equal(run('--check-manifest',out).status,0);
    const checked=JSON.parse(run('--check-manifest',out).stdout);
    assert.deepEqual(checked.graph.loadOrder,['helper-script','tool-script','workshop']);
    const saved=readFileSync(out);assert.equal(run('--export-godot',project,selected,out).status,1);assert.deepEqual(readFileSync(out),saved);

    const missing=join(dir,'missing.json');
    const omitted=structuredClone(selection);omitted.resources=omitted.resources.filter(r=>r.id!=='tool-script');write(selected,omitted);
    const refusal=run('--export-godot',project,selected,missing);assert.equal(refusal.status,1,refusal.stderr);
    assert.match(refusal.stderr,/dependency outside the reviewed resource selection/);
    const invalid=[
      { ...selection,selectionVersion:1 },
      { ...selection,resources:selection.resources.map(r=>r.id==='helper-script'?{...r,dependencies:undefined}:r) },
      { ...selection,resources:selection.resources.map(r=>r.id==='tool-script'?{...r,dependencies:['unknown-id']}:r) },
      { ...selection,resources:selection.resources.map(r=>r.id==='tool-script'?{...r,dependencies:['helper-script','helper-script']}:r) },
      { ...selection,resources:selection.resources.map(r=>r.id==='workshop'?{...r,dependencies:['helper-script']}:r) },
      { ...selection,resources:selection.resources.filter(r=>r.id!=='workshop') },
      { ...selection,resources:selection.resources.map(r=>r.id==='helper-script'?{...r,path:'../Helper.gd'}:r) },
      { ...selection,resources:selection.resources.map(r=>r.id==='helper-script'?{...r,path:'Scripts/Missing.gd'}:r) },
      { ...selection,resources:[...selection.resources,...Array.from({length:30},(_,n)=>({...selection.resources[2],id:'helper-'+n,path:'Scripts/Extra'+n+'.gd'}))]},
    ];
    for(const bad of invalid){write(selected,bad);const result=run('--export-godot',project,selected,missing);assert.equal(result.status,1,result.stderr);assert.equal(result.stdout,'');assert.equal(existsSync(missing),false);}
    // Remove the script's actual preload from disk without changing the reviewed manual declaration.
    // The metadata result must remain identical: the script declarations are not inferred from bodies.
    writeFileSync(join(project,'Scripts','Tool.gd'),'@tool\nextends Node3D\n');
    write(selected,selection);const changed=join(dir,'changed.json');const retained=run('--export-godot',project,selected,changed);
    assert.equal(retained.status,0,retained.stderr);assert.deepEqual(JSON.parse(retained.stdout),report);
    assert.equal(parseManifest(readFileSync(changed)).snapshotId,snapshot.snapshotId);
    assert.equal(existsSync(join(project,'tool-ran.txt')),false);assert.equal(existsSync(join(project,'helper-ran.txt')),false);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('native Godot export stays guarded by selected scene, rules, decoration and project bytes',{timeout:120000},async()=>{
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-native-guard-')));
  try{
    const project=join(dir,'project');mkdirSync(project);
    for(const f of ['project.godot','Arena.tscn','SpawnRules.tres','Decor.tres'])copyFileSync(join(fixture,f),join(project,f));
    const env={...process.env,GODOT_BIN:engine,XDG_CACHE_HOME:join(dir,'cache'),XDG_CONFIG_HOME:join(dir,'config'),XDG_DATA_HOME:join(dir,'data')};
    const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,env,encoding:'utf8',timeout:35000,maxBuffer:2*1024*1024});
    const manifest=join(dir,'context.json');const native=run('--export-godot',project,join(fixture,'reviewed-selection.json'),manifest);
    assert.equal(native.status,0,native.stderr);const snapshot=parseManifest(readFileSync(manifest));
    assert.equal(snapshot.snapshotId,expected.snapshotId);
    const files={sourceFilesVersion:1,project:{id:snapshot.manifest.project.id,example:true},snapshotId:snapshot.snapshotId,files:[
      {id:'arena-scene',resourceId:'arena',path:'Arena.tscn'},{id:'project-config',resourceId:'arena',path:'project.godot'},
      {id:'rules',resourceId:'spawn-rules',path:'SpawnRules.tres'},{id:'decor',resourceId:'decor',path:'Decor.tres'}]};
    const baseline=await captureSourceInventory(snapshot,project,files);const inventory=join(dir,'inventory.json');write(inventory,baseline);
    const guard=await createGuardedManifestContext(project,snapshot,baseline);assert.equal(guard.report.checkedFiles,4);
    const prepared=join(dir,'prepared');const preparedRun=run('--prepare-godot-context',project,join(fixture,'reviewed-selection.json'),prepared);
    assert.equal(preparedRun.status,0,preparedRun.stderr);
    const preparedReport=JSON.parse(preparedRun.stdout);assert.equal(preparedReport.snapshotId,snapshot.snapshotId);
    assert.equal(preparedReport.selectedResources,3);assert.equal(preparedReport.selectedFiles,4);assert.equal(preparedReport.engineVersion.major,4);
    assert.deepEqual(JSON.parse(readFileSync(join(prepared,'preparation.json'),'utf8')),preparedReport);
    assert.equal(run('--guarded-manifest-host-config',project,join(prepared,'manifest.json'),join(prepared,'inventory.json')).status,0);
    assert.equal(run('--prepare-godot-context',project,join(fixture,'reviewed-selection.json'),prepared).status,1);
    const preflight=()=>run('--check-guarded-manifest',project,join(prepared,'manifest.json'),join(prepared,'inventory.json'));
    assert.equal(preflight().status,0);

    assert.equal(run('--guarded-manifest-host-config',project,manifest,inventory).status,0);
    const rules=join(project,'SpawnRules.tres'),original=readFileSync(rules);writeFileSync(rules,Buffer.concat([original,Buffer.from('\n')]));
    const refreshed=join(dir,'context-refreshed.json');assert.equal(run('--export-godot',project,join(fixture,'reviewed-selection.json'),refreshed).status,0);
    assert.equal(parseManifest(readFileSync(refreshed)).snapshotId,snapshot.snapshotId);
    const refused=run('--guarded-manifest-host-config',project,manifest,inventory);assert.equal(refused.status,1);assert.equal(refused.stdout,'');
    const drift=preflight();assert.equal(drift.status,2,drift.stderr);
    const diagnosis=JSON.parse(drift.stdout);assert.deepEqual(diagnosis.changedResourceIds,['spawn-rules']);
    assert.deepEqual(diagnosis.reviewResourceIds,['arena','spawn-rules']);
    assert.equal(diagnosis.snapshotId,snapshot.snapshotId);assert.equal(diagnosis.verifiedEngine,false);
    const oldArtifacts=['manifest.json','source-files.json','inventory.json','preparation.json'].map(f=>[f,readFileSync(join(prepared,f))]);
    const next=join(dir,'prepared-refresh'),refresh=run('--refresh-godot-context',project,join(fixture,'reviewed-selection.json'),prepared,next);
    assert.equal(refresh.status,0,refresh.stderr);
    const comparison=JSON.parse(readFileSync(join(next,'comparison.json')));
    assert.equal(comparison.beforeSnapshotId,comparison.afterSnapshotId);
    assert.deepEqual(comparison.rows,[{resourceId:'spawn-rules',added:[],removed:[],changed:['SpawnRules.tres']}]);
    assert.deepEqual(comparison.impact.roots,['spawn-rules']);assert.deepEqual(comparison.impact.affected,['arena']);
    assert.equal(comparison.projectConfigChanged,false);
    assert.equal(run('--check-guarded-manifest',project,join(next,'manifest.json'),join(next,'inventory.json')).status,0);
    assert.equal(preflight().status,2);
    for(const [f,bytes] of oldArtifacts)assert.deepEqual(readFileSync(join(prepared,f)),bytes);
    assert.equal(run('--refresh-godot-context',project,join(fixture,'reviewed-selection.json'),prepared,join(prepared,'nested')).status,1);
    const foreign=JSON.parse(readFileSync(join(fixture,'reviewed-selection.json')));foreign.project.id='foreign-project';
    const wrong=join(dir,'foreign.json'),rejected=join(dir,'wrong-project-context');write(wrong,foreign);
    assert.equal(run('--refresh-godot-context',project,wrong,prepared,rejected).status,1);
    assert.equal(existsSync(rejected),false);

    writeFileSync(rules,original);assert.equal(run('--guarded-manifest-host-config',project,manifest,inventory).status,0);assert.equal(preflight().status,0);
    const config=join(project,'project.godot');writeFileSync(config,Buffer.concat([readFileSync(config),Buffer.from('\n')]));
    assert.equal(run('--guarded-manifest-host-config',project,manifest,inventory).status,1);
    const configDrift=preflight();assert.equal(configDrift.status,2);assert.deepEqual(JSON.parse(configDrift.stdout).changedFiles.map(f=>f.path),['project.godot']);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test('native Godot reads reviewed C# scene metadata without Mono; optional syntax index and guard bind the exact selected subset',{timeout:120000},async()=>{
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'simcontext-godot-csharp-')));
  try{
    const project=join(dir,'project');mkdirSync(project);
    const env={...process.env,GODOT_BIN:engine,XDG_CACHE_HOME:join(dir,'cache'),XDG_CONFIG_HOME:join(dir,'config'),XDG_DATA_HOME:join(dir,'data')};
    const run=(...args)=>spawnSync(process.execPath,[cli,...args],{cwd:dir,env,encoding:'utf8',timeout:35000,maxBuffer:2*1024*1024});
    writeFileSync(join(project,'project.godot'),'config_version=5\n[application]\nconfig/name="Metadata-only CSharp"\n');
    writeFileSync(join(project,'Player.tscn'),'[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://Player.cs" id="1_player"]\n[node name="Player" type="Node3D"]\nscript = ExtResource("1_player")\n');
    // No .NET restore or execution. The sentinel script body need not be compilable against any engine assembly for static indexing.
    const player='using Godot;\npublic partial class Player : Node3D\n{\n    public int Limit() => Rules.Read();\n}\n';
    writeFileSync(join(project,'Player.cs'),player);
    writeFileSync(join(project,'Player.cs.uid'),'uid://bba0o2sydwjoq\n');
    writeFileSync(join(project,'Rules.cs'),'public static class Rules { public static int Read() => 4; }\n');
    writeFileSync(join(project,'Unused.cs'),'public class Unselected { public void Ignore() {} }\n');
    const selection={selectionVersion:2,project:{id:'csharp-workshop',name:'CSharp Workshop',sdkVersion:'reviewed',example:true},
      resources:[{path:'Player.tscn',id:'scene',kind:'asset',description:'Reviewed scene',version:'1'},
        {path:'Player.cs',id:'player',kind:'shared',description:'Reviewed player',version:'1',dependencies:['rules']},
        {path:'Rules.cs',id:'rules',kind:'shared',description:'Reviewed rules',version:'1',dependencies:[]}],
      documentation:[],config:{name:'reviewed',tickRate:20,maxPlayers:4,resources:['scene','player','rules']},policy:{tickRate:{min:10,max:60},maxPlayers:{min:1,max:20}}};
    const selected=join(dir,'selection.json');write(selected,selection);
    const base=join(dir,'base'),plain=run('--prepare-godot-context',project,selected,base);
    assert.equal(plain.status,0,plain.stderr);const report=JSON.parse(plain.stdout),snapshot=parseManifest(readFileSync(join(base,'manifest.json')));
    assert.deepEqual(snapshot.manifest.resources.map(r=>[r.id,r.dependencies]),[['player',['rules']],['rules',[]],['scene',['player']]]);
    assert.equal(report.engineVersion.major,4);
    const installedVersion=spawnSync(engine,['--version'],{encoding:'utf8',env,timeout:10000}).stdout.trim();
    assert.ok(installedVersion.startsWith('4.'+report.engineVersion.minor+'.')||installedVersion.startsWith('4.'+report.engineVersion.minor+'-'));
    if(report.engineVersion.hash&&installedVersion.includes('.official.'))assert.ok(installedVersion.includes(report.engineVersion.hash.slice(0,9)));
    assert.equal(report.selectedFiles,5);assert.equal(report.scriptUidSidecars,1);assert.deepEqual(report.scriptUidNotPresent,['rules']);assert.equal(report.sourceNavigation,undefined);assert.equal(report.nativeMetadata.engineEnumeratedResources,1);assert.equal(report.nativeMetadata.ownerDeclaredScriptResources,2);
    const kitPreview=JSON.parse(readFileSync(join(base,'MCP-preview.json'))).mcpServers['simcontext-godot'];
    const config=run('--guarded-godot-context-host-config',project,base);
    assert.equal(config.status,0,config.stderr);assert.deepEqual(JSON.parse(config.stdout).mcpServers['simcontext-godot'],kitPreview);
    assert.deepEqual(kitPreview.args,[cli,'--guarded-godot-context',project,base]);
    const preflight=()=>run('--check-guarded-godot-context',project,base);
    const ready=preflight();assert.equal(ready.status,0,ready.stderr);assert.equal(JSON.parse(ready.stdout).expectedAbsentUidSidecars,1);
    assert.equal((await createGuardedGodotContext(project,base)).report.checkedUidSidecars,1);
    writeFileSync(join(project,'Unused.cs.uid'),'uid://bba0o2sydwjoa\n');assert.equal(preflight().status,0);
    const introduced=join(project,'Rules.cs.uid');writeFileSync(introduced,'uid://bba0o2sydwjoa\n');
    // The old generic byte-only guard cannot know the absent sidecar has appeared.
    assert.equal(run('--guarded-manifest-host-config',project,join(base,'manifest.json'),join(base,'inventory.json')).status,0);
    const changed=preflight();assert.equal(changed.status,2,changed.stderr);const check=JSON.parse(changed.stdout);
    assert.deepEqual(check.blockers,['selected-script-uid-appeared']);assert.deepEqual(check.appearedUidSidecars,[{resourceId:'rules',path:'Rules.cs.uid'}]);
    assert.deepEqual(check.reviewResourceIds,['player','rules','scene']);
    assert.equal(run('--guarded-godot-context-host-config',project,base).status,1);
    await assert.rejects(()=>createGuardedGodotContext(project,base),/UID sidecar appeared/);
    rmSync(introduced);assert.equal(preflight().status,0);

    const noScript=structuredClone(selection);noScript.resources=noScript.resources.slice(0,1);noScript.config.resources=['scene'];
    const omitted=join(dir,'omitted.json');write(omitted,noScript);const missing=join(dir,'missing');
    assert.equal(run('--prepare-godot-context',project,omitted,missing).status,1);assert.equal(existsSync(missing),false);
    assert.equal(run('--prepare-godot-context',project,omitted,missing,'--index-csharp').status,1);assert.equal(existsSync(missing),false);
    const doctor=run('--doctor'),available=JSON.parse(doctor.stdout).features.csharp;
    assert.equal(doctor.status,0,doctor.stderr);
    const indexed=join(dir,'indexed'),prepared=run('--prepare-godot-context',project,selected,indexed,'--index-csharp');
    if(!available){
      assert.equal(prepared.status,1,prepared.stderr);assert.match(prepared.stderr,/optional|C#|CSharp/i);assert.equal(existsSync(indexed),false);
    }else{
      assert.equal(prepared.status,0,prepared.stderr);const result=JSON.parse(prepared.stdout);
      assert.equal(result.inventoryId,report.inventoryId);assert.equal(result.sourceNavigation.indexedFiles,2);assert.equal(result.sourceNavigation.indexedDeclarations,4);
      const inv=JSON.parse(readFileSync(join(indexed,'inventory.json'))),nav=JSON.parse(readFileSync(join(indexed,'navigation-inventory.json'))),index=JSON.parse(readFileSync(join(indexed,'navigation-index.json')));
      assert.deepEqual(nav.files.map(f=>f.path),['Player.cs','Rules.cs']);assert.equal(nav.inventoryId,result.sourceNavigation.inventoryId);assert.equal(index.indexId,result.sourceNavigation.indexId);
      const guarded=await createGuardedManifestContext(project,snapshot,inv,{sourceNavigation:{inventory:nav,index}});
      const found=await guarded.adapter.invoke('search_source_declarations',{query:'Player.Limit'},new AbortController().signal);
      assert.deepEqual(found.data.matches.map(r=>[r.name,r.path,r.startLine,r.endLine]),[['Limit','Player.cs',4,4]]);
      const host=()=>run('--guarded-manifest-host-config',project,join(indexed,'manifest.json'),join(indexed,'inventory.json'),'--source-navigation',join(indexed,'navigation-inventory.json'),join(indexed,'navigation-index.json'));
      assert.equal(host().status,0);writeFileSync(join(project,'Player.cs'),player+'\n// disposable edit\n');
      assert.equal(host().status,1);writeFileSync(join(project,'Player.cs'),player);assert.equal(host().status,0);
      writeFileSync(join(project,'Player.cs.uid'),'uid://bba0o2sydwjoq\n\n');assert.equal(host().status,1);
      writeFileSync(join(project,'Player.cs.uid'),'uid://bba0o2sydwjoq\n');assert.equal(host().status,0);
    }
    const configOnly=join(dir,'config-only');writeFileSync(join(project,'project.godot'),readFileSync(join(project,'project.godot'),'utf8')+'\n');
    const changedConfig=run('--refresh-godot-context',project,selected,base,configOnly);
    assert.equal(changedConfig.status,0,changedConfig.stderr);
    const configDiff=JSON.parse(readFileSync(join(configOnly,'comparison.json')));
    assert.equal(configDiff.projectConfigChanged,true);assert.deepEqual(configDiff.rows,[]);
    assert.deepEqual(configDiff.impact.roots,[]);assert.equal(configDiff.impact.configurationImpactUnclassified,true);
    if(available){
      const oldBytes=readFileSync(join(indexed,'navigation-index.json'));
      const changedPlayer=player.replace('    public int Limit()', '    // revised\n    public int Limit()');
      writeFileSync(join(project,'Player.cs'),changedPlayer);
      writeFileSync(join(project,'Rules.cs.uid'),'uid://bba0o2sydwjoa\n');
      const updated=join(dir,'updated'),reindex=run('--refresh-godot-context',project,selected,indexed,updated);
      assert.equal(reindex.status,0,reindex.stderr);
      const report=JSON.parse(reindex.stdout),comparison=JSON.parse(readFileSync(join(updated,'comparison.json')));
      assert.deepEqual(report.refresh.navigation.reusedFileIds,['rules']);assert.deepEqual(report.refresh.navigation.parsedFileIds,['player']);
      assert.deepEqual(comparison.rows,[{resourceId:'player',added:[],removed:[],changed:['Player.cs']},{resourceId:'rules',added:['Rules.cs.uid'],removed:[],changed:[]}]);
      assert.deepEqual(comparison.impact.affected,['scene']);assert.equal(comparison.projectConfigChanged,true);
      const full=join(dir,'full-new'),fullRun=run('--prepare-godot-context',project,selected,full,'--index-csharp');
      assert.equal(fullRun.status,0,fullRun.stderr);
      for(const f of ['manifest.json','inventory.json','navigation-inventory.json','navigation-index.json'])
        assert.deepEqual(readFileSync(join(updated,f)),readFileSync(join(full,f)));
      assert.deepEqual(readFileSync(join(indexed,'navigation-index.json')),oldBytes);
      const fresh=await createGuardedManifestContext(project,parseManifest(readFileSync(join(updated,'manifest.json'))),
        JSON.parse(readFileSync(join(updated,'inventory.json'))),{sourceNavigation:{inventory:JSON.parse(readFileSync(join(updated,'navigation-inventory.json'))),
          index:JSON.parse(readFileSync(join(updated,'navigation-index.json')))}});
      const declaration=await fresh.adapter.invoke('search_source_declarations',{query:'Player.Limit'},new AbortController().signal);
      assert.deepEqual(declaration.data.matches.map(r=>[r.path,r.startLine]),[['Player.cs',5]]);
      const dedicated=await createGuardedGodotContext(project,updated);
      assert.equal(dedicated.report.checkedUidSidecars,2);assert.equal(dedicated.report.expectedAbsentUidSidecars,0);assert.equal(dedicated.report.sourceNavigation,true);
      const hit=await dedicated.adapter.invoke('search_source_declarations',{query:'Player.Limit'},new AbortController().signal);
      assert.deepEqual(hit.data.matches.map(r=>[r.path,r.startLine]),[['Player.cs',5]]);
      const checked=await checkGuardedGodotContext(project,updated);assert.equal(checked.ready,true);assert.equal(checked.navigationBindingChecked,true);
      assert.equal(run('--guarded-godot-context-host-config',project,updated).status,0);
      const navIndex=join(updated,'navigation-index.json'),navBytes=readFileSync(navIndex);rmSync(navIndex);
      assert.equal(run('--check-guarded-godot-context',project,updated).status,1);
      writeFileSync(navIndex,navBytes);

      const damaged=JSON.parse(oldBytes);damaged.indexId='sha256:'+'0'.repeat(64);
      writeFileSync(join(indexed,'navigation-index.json'),JSON.stringify(damaged));
      const invalid=join(dir,'invalid-refresh');assert.equal(run('--refresh-godot-context',project,selected,indexed,invalid).status,1);
      assert.equal(existsSync(invalid),false);
    }
    assert.equal(existsSync(join(project,'Unused.cs')),true);assert.equal(run('--prepare-godot-context',project,selected,base,'--index-csharp').status,1);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

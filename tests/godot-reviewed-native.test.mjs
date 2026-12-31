import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,copyFileSync,readFileSync,writeFileSync,realpathSync,existsSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {parseManifest} from '../dist/index.js';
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

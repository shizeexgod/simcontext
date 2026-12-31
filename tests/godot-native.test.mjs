import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseManifest } from '../dist/index.js';

const fixture = fileURLToPath(new URL('../examples/godot-native/', import.meta.url));
const cli = fileURLToPath(new URL('../dist/cli/index.js', import.meta.url));
const evaluationCases=fileURLToPath(new URL('../examples/context-evaluation/godot-cases.json',import.meta.url));
const reviewedNativeSnapshot=parseManifest(readFileSync(new URL('../examples/context-evaluation/godot-native-context.json',import.meta.url)));
const engine = process.env.GODOT_BIN || 'godot';
const files = ['project.godot','Arena.tscn','SpawnRules.tres','Decor.tres','export_context.gd'];

test('native Godot 4 dependency export follows real scene edits and refuses unapproved dependencies', {timeout:120000}, () => {
  const dir=mkdtempSync(join(tmpdir(),'simcontext-native-godot-'));
  try {
    const project=join(dir,'project');
    mkdirSync(project);
    for(const file of files) copyFileSync(join(fixture,file),join(project,file));
    const env={...process.env,XDG_CACHE_HOME:join(dir,'cache'),XDG_CONFIG_HOME:join(dir,'config'),XDG_DATA_HOME:join(dir,'data')};
    const run=(bin,args)=>spawnSync(bin,args,{encoding:'utf8',cwd:dir,env,timeout:30000,maxBuffer:2*1024*1024});
    const version=run(engine,['--version']);
    assert.equal(version.status,0,version.error?.message || version.stderr);
    assert.match(version.stdout,/4\./);
    console.log('Godot runtime:',version.stdout.trim());
    const exportTo=output=>run(engine,['--headless','--path',project,'--script','res://export_context.gd','--',output]);
    const check=output=>run(process.execPath,[cli,'--check-manifest',output]);
    const evaluate=output=>run(process.execPath,[cli,'--evaluate-context',output,evaluationCases]);
    const compare=(before,after)=>run(process.execPath,[cli,'--compare-context',before,after,evaluationCases]);
    const virtual=exportTo('res://unexpected.json');
    assert.equal(virtual.status,2);
    assert.equal(existsSync(join(project,'unexpected.json')),false);
    const original=join(dir,'original.json');
    const first=exportTo(original);
    assert.equal(first.status,0,first.error?.message || first.stderr);
    const nativeSnapshot=parseManifest(readFileSync(original));
    const manifest=nativeSnapshot.manifest;
    assert.equal(nativeSnapshot.snapshotId,reviewedNativeSnapshot.snapshotId);
    const quality=evaluate(original);assert.equal(quality.status,0,quality.stderr);
    assert.equal(JSON.parse(quality.stdout).passedCases,2);
    assert.deepEqual(manifest.resources.find(r=>r.id==='arena').dependencies,['spawn-rules']);
    assert.deepEqual(manifest.resources.find(r=>r.id==='decor').dependencies,[]);
    const result=check(original);
    assert.equal(result.status,0,result.stderr);
    const graph=JSON.parse(result.stdout).graph;
    assert.ok(graph.loadOrder.indexOf('spawn-rules')<graph.loadOrder.indexOf('arena'));
    const initial=readFileSync(original,'utf8');
    assert.equal(exportTo(original).status,2);
    assert.equal(readFileSync(original,'utf8'),initial);

    // The actual engine-reported edge must change after the scene is edited.
    const scene=join(project,'Arena.tscn');
    const initialScene=readFileSync(scene,'utf8');
    writeFileSync(scene,'[gd_scene format=3]\n\n[node name="Arena" type="Node3D"]\n');
    const noEdge=join(dir,'removed-edge.json');
    assert.equal(exportTo(noEdge).status,0);
    const modified=parseManifest(readFileSync(noEdge)).manifest;
    assert.deepEqual(modified.resources.find(r=>r.id==='arena').dependencies,[]);
    assert.equal(check(noEdge).status,0);
    const changedQuality=evaluate(noEdge);
    assert.equal(changedQuality.status,2,changedQuality.stderr);
    assert.ok(JSON.parse(changedQuality.stdout).cases.every(c=>c.issues.includes('prerequisite-ground-truth')));
    const paired=compare(original,noEdge);
    assert.equal(paired.status,2,paired.stderr);
    const regression=JSON.parse(paired.stdout);
    assert.equal(regression.baseline.passedCases,2);
    assert.equal(regression.candidate.passedCases,0);
    assert.equal(regression.regressedCases.length,2);
    assert.ok(regression.cases.every(c=>c.newPrerequisiteDrift.removed.includes('spawn-rules')));
    const recovered=compare(noEdge,original);
    assert.equal(recovered.status,0,recovered.stderr);
    assert.equal(JSON.parse(recovered.stdout).recoveredCases.length,2);

    // A resource existing in the test project but outside the explicit allowlist
    // must NOT silently enter the exported context.
    writeFileSync(join(project,'Private.tres'),'[gd_resource type="Resource" format=3]\n\n[resource]\nresource_name = "Unapproved synthetic example"\n');
    writeFileSync(scene,initialScene.replace('res://SpawnRules.tres','res://Private.tres'));
    const refused=join(dir,'refused.json');
    const unapproved=exportTo(refused);
    assert.equal(unapproved.status,2,unapproved.stderr);
    assert.match(unapproved.stderr,/not in the reviewed resource map/);
    assert.equal(existsSync(refused),false);

    // Deliberately incomplete snapshot (engine file still exists), not a missing disk file.
    const incomplete=join(dir,'incomplete.json');
    writeFileSync(incomplete,JSON.stringify({...manifest,resources:manifest.resources.filter(r=>r.id!=='spawn-rules')}));
    const broken=check(incomplete);
    assert.equal(broken.status,2,broken.stderr);
    const brokenGraph=JSON.parse(broken.stdout).graph;
    assert.equal(brokenGraph.valid,false);
    assert.deepEqual(brokenGraph.missing,[{resourceId:'arena',dependencyId:'spawn-rules'}]);
    assert.ok(brokenGraph.blocked.includes('arena'));
    const brokenQuality=evaluate(incomplete);
    assert.equal(brokenQuality.status,2,brokenQuality.stderr);
    assert.ok(JSON.parse(brokenQuality.stdout).cases.every(c=>c.issues.includes('invalid-required-scope')));
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
});

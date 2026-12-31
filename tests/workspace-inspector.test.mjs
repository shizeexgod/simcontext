import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseManifest,parseWorkspacePlanJson,generateWorkspaceInspectorHtml,checkWorkspacePlan,analyzeWorkspaceImpact} from '../dist/index.js';
const fixture=fileURLToPath(new URL('../examples/workspace-map/',import.meta.url));
const cli=fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
const plan=parseWorkspacePlanJson(readFileSync(join(fixture,'workspace.json')));
const selections=['core','services','client'].map(moduleId=>({moduleId,snapshot:parseManifest(readFileSync(join(fixture,moduleId+'.json')))}));
const clone=structuredClone,bytes=v=>Buffer.from(JSON.stringify(v));
const model=html=>JSON.parse(html.match(/<script type="application\/json" id="workspace-data">([\s\S]*?)<\/script>/)[1]);
const sha=s=>createHash('sha256').update(s).digest('base64');
const scriptBody=html=>html.match(/<script>([\s\S]*?)<\/script>/)[1];
const cssBody=html=>html.match(/<style>([\s\S]*?)<\/style>/)[1];

test('workspace HTML has exact reviewed minimal graph, deterministic pins and bounded self-contained source',()=>{
  const html=generateWorkspaceInspectorHtml(plan,selections),data=model(html);
  assert.equal(data.report.totalResources,46);assert.equal(data.report.valid,true);assert.equal(data.report.verifiedLive,false);
  assert.deepEqual(data.report,checkWorkspacePlan(plan,selections));
  assert.equal(data.nodes.length,46);
  const storage=data.nodes.find(n=>n.id==='core/storage');
  assert.deepEqual(storage.dependencies,['core/state']);
  assert.equal(data.nodes.find(n=>n.id==='services/inventory').dependencies.includes('core/storage'),true);
  assert.equal(data.nodes.find(n=>n.id==='client/inventory').dependencies.includes('services/inventory'),true);
  assert.ok(data.nodes.some(n=>n.id==='client/core')&&data.nodes.some(n=>n.id==='services/core'));
  assert.ok(!html.includes(fixture));assert.ok(!html.includes('Authored example'));
  assert.ok(Buffer.byteLength(html,'utf8')<512*1024);
  const reordered=clone(plan);reordered.modules.reverse();reordered.links.reverse();
  assert.equal(generateWorkspaceInspectorHtml(reordered,[...selections].reverse()),html);
  assert.match(html,/default-src 'none'/);assert.match(html,/connect-src 'none'/);
  assert.ok(html.includes("script-src 'sha256-"+sha(scriptBody(html))+"'"));
  assert.ok(html.includes("style-src 'sha256-"+sha(cssBody(html))+"'"));
  assert.doesNotMatch(html,/<(?:script|link|img)\b[^>]*(?:src|href)\s*=/i);
  assert.doesNotMatch(scriptBody(html),/\b(?:innerHTML|outerHTML|eval|fetch|XMLHttpRequest|WebSocket)\b/);
  // The fixed script compiles, but browser interaction is exercised separately in the optional local smoke.
  assert.doesNotThrow(()=>new Function(scriptBody(html)));
  assert.match(html,/name="viewport"/);
  assert.match(html,/aria-live="polite"/);
});

test('untrusted descriptions/config/docs never embedded; mismatched or malformed identities rejected',()=>{
  const m=clone(selections[0].snapshot.manifest);
  const marker='</script><img src=x onerror=alert(1)> & irrelevant private text';
  m.project.name=marker;m.resources[0].description=marker;m.config.name='not included';m.documentation=[{id:'core',language:'en',title:'private description',excerpt:marker}];
  const snap=parseManifest(bytes(m)),selected=[{moduleId:'core',snapshot:snap},...selections.slice(1)],p=clone(plan);
  p.modules.find(n=>n.id==='core').snapshotId=snap.snapshotId;
  const html=generateWorkspaceInspectorHtml(p,selected);
  for(const secret of [marker,'alert(1)','irrelevant private text','private description','not included'])assert.ok(!html.includes(secret));
  assert.equal(model(html).report.valid,true);
  const malicious=clone(p);malicious.workspace.id='</script><script>alert(1)</script>';
  assert.throws(()=>generateWorkspaceInspectorHtml(malicious,selected));
  assert.throws(()=>generateWorkspaceInspectorHtml(plan,selected)); // old pin
});

test('invalid reviewed graph diagnostic data is preserved and no complete impact is certified',()=>{
  const bad=clone(plan);bad.links.push({consumer:{moduleId:'core',resourceId:'core'},prerequisite:{moduleId:'client',resourceId:'core'}});
  const data=model(generateWorkspaceInspectorHtml(bad,selections));
  assert.equal(data.report.valid,false);assert.equal(data.report.graph.cycleCount,1);assert.equal(data.report.graph.blocked.length,46);
  assert.equal(analyzeWorkspaceImpact(bad,selections,'core/storage').impact,null);
  assert.ok(data.nodes.every(n=>n.blocked));
  assert.match(scriptBody(generateWorkspaceInspectorHtml(bad,selections)),/Transitive impact unavailable/);
});

test('CLI creates only explicit new HTML output, refuses overwrite/symlinks, bad pins or unsupported extension',()=>{
  const dir=mkdtempSync(join(tmpdir(),'simcontext-workspace-inspector-'));
  try{
    const p=join(dir,'reviewed plan Việt.json'),out=join(dir,'inspector Việt.html');
    writeFileSync(p,bytes(plan));
    const pairs=selections.flatMap(s=>[s.moduleId,join(fixture,s.moduleId+'.json')]);
    const run=(dest,inputs=pairs)=>spawnSync(process.execPath,[cli,'--inspect-workspace',p,dest,...inputs],{cwd:dir,encoding:'utf8',timeout:10000});
    const created=run(out);assert.equal(created.status,0,created.stderr);
    const original=readFileSync(out);assert.equal(model(original.toString()).report.totalResources,46);
    const exists=run(out);assert.equal(exists.status,1);assert.deepEqual(readFileSync(out),original);
    if(process.platform!=='win32'){
      const alias=join(dir,'alias.html');symlinkSync(out,alias);
      assert.equal(run(alias).status,1);assert.deepEqual(readFileSync(out),original);
    }
    const wrongExtension=join(dir,'wrong.txt');assert.equal(run(wrongExtension).status,1);assert.ok(!existsSync(wrongExtension));
    const wrongPin=clone(plan);wrongPin.modules[0].snapshotId='sha256:'+'0'.repeat(64);writeFileSync(p,bytes(wrongPin));
    const rejected=join(dir,'rejected.html');assert.equal(run(rejected).status,1);assert.ok(!existsSync(rejected));
    writeFileSync(p,bytes(plan));
    const incomplete=join(dir,'incomplete.html');assert.equal(run(incomplete,pairs.slice(0,4)).status,1);assert.ok(!existsSync(incomplete));
    assert.deepEqual(readFileSync(out),original);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

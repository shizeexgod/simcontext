// Local-only package verification. Does not publish or contact a live game server.
// Verified on Linux; Windows/macOS execution is a separate release gate.
import assert from 'node:assert/strict';
import {parseRetentionArgs, prepareRetention, retainVerifiedPackage} from './retained-package.mjs';
import {probeGodot,runInstalledNativeTests} from './godot-native-gate.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const retention = prepareRetention(root, parseRetentionArgs(process.argv.slice(2)));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const temp = mkdtempSync(join(tmpdir(), 'simcontext-pack-'));
// Required files that must always be in the published package.
// The full expected set is the dry-run pack list; we assert required ⊆ actual
// and that preview, archive, and tarball agree. New dist modules and examples
// no longer require a manual list update.
const required = [
  'docs/pilot.md','examples/arena-quickstart/README.md','examples/arena-quickstart/arena/Arena.tscn','examples/arena-quickstart/server/src/rules.ts','examples/arena-quickstart/context/workspace-plan.json','dist/project/arena-quickstart.js',
  'package.json', 'README.md', 'LICENSE', 'CHANGELOG.md','VERIFICATION.md','ROADMAP.md','docs/godot-pong-csharp-review.md','examples/csharp-pong-review/manifest.json','examples/csharp-pong-review/source-files.json','examples/csharp-pong-review/inventory.json','examples/csharp-pong-review/index.json','examples/csharp-pong-review/host-evaluation-suite.json','docs/host-evaluation.md','dist/context/host-evaluation.js',
  'schemas/project-manifest.v1.json',
  'examples/harbor-project.json', 'examples/harbor-handoff-notes.json', 'examples/context-evaluation/godot-native-context.json', 'examples/context-evaluation/godot-cases.json', 'examples/context-evaluation/unity-cases.json', 'docs/context-evaluation.md', 'dist/context/evaluation.js', 'dist/context/evaluation.d.ts', 'dist/handoff/reviewed.js', 'dist/handoff/reviewed.d.ts', 'dist/handoff/projection.js', 'dist/handoff/projection.d.ts', 'docs/handoff.md', 'examples/unity-reviewed/reviewed-export.json', 'examples/unity-reviewed/Assets/Scenes/Arena.unity', 'examples/unity-reviewed/Assets/Scenes/Arena.unity.meta', 'examples/unity-reviewed/Assets/Scenes/Training.unity', 'examples/unity-reviewed/Assets/Scenes/Training.unity.meta', 'examples/unity-reviewed/source-files.json', 'examples/unity-reviewed/source-handoff-notes.json', 'dist/source/inventory.js', 'dist/source/inventory.d.ts', 'dist/source/navigation.js', 'dist/source/navigation.d.ts','dist/source/csharp-navigation.js','dist/source/csharp-navigation.d.ts','examples/unity-reviewed/Assets/Scripts/Movement.cs','examples/unity-reviewed/Assets/Scripts/ArenaSpawner.cs', 'docs/source-navigation.md', 'examples/source-navigation/source-files.json', 'examples/source-navigation/src/inventory.ts', 'examples/source-navigation/src/jobs.js', 'docs/source-inventory.md', 'dist/adapters/unity/reviewed-export.js','dist/adapters/unreal/reviewed-export.js','examples/unreal-reviewed/reviewed-export.json','examples/unreal-reviewed/capture_selected_packages.py','examples/unreal-reviewed/selection.json','docs/unreal-reviewed.md','dist/adapters/unity/prepare-context.js','dist/adapters/unity/prepare-context.d.ts','examples/unity-reviewed/mirror-basic-context/manifest.json','examples/unity-reviewed/mirror-basic-context/source-files.json','examples/unity-reviewed/mirror-basic-context/inventory.json','examples/unity-reviewed/mirror-basic-context/index.json','dist/adapters/unity/text-capture.js','dist/adapters/unity/text-capture.d.ts','examples/unity-reviewed/text-selection.json','examples/unity-reviewed/mirror-basic-selection.json','examples/unity-reviewed/mirror-basic-candidate.json','examples/unity-reviewed/mirror-basic-provenance.json','examples/unity-reviewed/mirror-basic-asset-revision.json','dist/adapters/unity/asset-revision.js','dist/adapters/unity/guarded-context.js','docs/unity-asset-revision.md',
  'examples/godot-native/project.godot', 'examples/godot-native/export_context.gd', 'examples/godot-native/export_reviewed_context.gd','examples/godot-native/reviewed-selection.json','examples/godot-native/bomber-review-selection.json','examples/godot-native/bomber-prepared/inventory.json','examples/godot-native/bomber-prepared/source-files.json','examples/godot-native/bomber-prepared/preparation.json','examples/context-evaluation/bomber-context.json','examples/context-evaluation/bomber-cases.json','examples/context-evaluation/bomber-provenance.json','docs/godot-bomber-review.md','dist/adapters/godot/native.js','dist/adapters/godot/prepare-context.js','dist/adapters/godot/native.d.ts',
  'examples/godot-native/Arena.tscn', 'examples/godot-native/SpawnRules.tres',
  'examples/godot-native/Decor.tres', 'examples/godot-native/README.md',
  'examples/unity-editor/com.flov.simcontext/CHANGELOG.md','examples/unity-editor/com.flov.simcontext/CHANGELOG.md.meta','examples/unity-editor/com.flov.simcontext/Editor/FloV.SimContext.Editor.asmdef','examples/unity-editor/com.flov.simcontext/Editor/FloV.SimContext.Editor.asmdef.meta','examples/unity-editor/com.flov.simcontext/Editor/SimContextCaptureWindow.cs','examples/unity-editor/com.flov.simcontext/Editor/SimContextCaptureWindow.cs.meta','examples/unity-editor/com.flov.simcontext/Editor.meta','examples/unity-editor/com.flov.simcontext/LICENSE.md','examples/unity-editor/com.flov.simcontext/LICENSE.md.meta','examples/unity-editor/com.flov.simcontext/README.md','examples/unity-editor/com.flov.simcontext/README.md.meta','examples/unity-editor/com.flov.simcontext/package.json','examples/unity-editor/com.flov.simcontext/package.json.meta','examples/unity-editor/README.md','examples/unity-editor/synthetic-editor-capture.json','examples/unity-editor/native-acceptance/run.mjs','examples/unity-editor/native-acceptance/AcceptanceNode.cs','examples/unity-editor/native-acceptance/AcceptanceBatch.cs','examples/unity-editor/native-acceptance/run-scene.mjs','examples/unity-editor/native-acceptance/SceneAcceptanceBatch.cs','examples/unity-editor/native-acceptance/SceneAcceptanceComponent.cs','dist/adapters/unity/native-acceptance.js','dist/adapters/guarded.js','docs/guarded-manifest.md','dist/adapters/unity/editor-capture.js','dist/index.js', 'dist/index.d.ts','dist/doctor/check.js','dist/doctor/check.d.ts',
  'dist/cli/index.js',
  'dist/mcp/server.js',
  'dist/context/adaptive.js',
  'dist/context/ranking.js',
  'dist/inspector/generate.js', 'dist/inspector/workspace.js', 'dist/inspector/workspace.d.ts', 'docs/workspace-inspector.md', 'docs/workspace-bundle.md', 'dist/project/workspace-freshness.js','dist/project/workspace-freshness.d.ts','dist/project/workspace-handoff.js','dist/project/workspace-handoff.d.ts','docs/workspace-handoff.md','dist/project/workspace-bundle.js', 'dist/project/workspace-bundle.d.ts', 'dist/project/workspace-diff.js', 'dist/project/workspace-diff.d.ts','dist/obsidian/workspace.js','dist/obsidian/workspace.d.ts','dist/project/task-evaluation.js','dist/project/task-evaluation.d.ts','examples/csharp-pong-review/task-plan.json','examples/csharp-pong-review/task-cases.json','dist/project/task-brief.js','dist/project/task-brief.d.ts','dist/project/revision-brief.js','dist/project/revision-brief.d.ts', 'docs/workspace-diff.md',
  'dist/project/diff.js', 'dist/project/diff.d.ts', 'docs/snapshot-diff.md', 'dist/project/workspace.js', 'dist/project/workspace.d.ts', 'dist/contracts/workspace.js', 'dist/contracts/workspace.d.ts', 'dist/mcp/workspace.js', 'dist/mcp/workspace.d.ts', 'docs/workspace-map.md', 'examples/workspace-map/workspace.json', 'examples/workspace-map/core.json', 'examples/workspace-map/services.json', 'examples/workspace-map/client.json', 'examples/workspace-map/navigation/client/source-files.json', 'examples/workspace-map/navigation/client/src/inventory.ts', 'examples/workspace-map/navigation/services/source-files.json', 'examples/workspace-map/navigation/services/src/inventory.ts',
];

function runNpm(args, cwd = root, json = false) {
  return execFileSync(npm, args, {cwd, encoding:'utf8', shell: process.platform === 'win32',
    stdio: json ? ['ignore','pipe','inherit'] : 'inherit', timeout:120000});
}
try {
  runNpm(['run','build']);
  const opts = ['--json','--ignore-scripts'];
  const [preview] = JSON.parse(runNpm(['pack','--dry-run',...opts], root, true));
  const [archive] = JSON.parse(runNpm(['pack',...opts,'--pack-destination',temp], root, true));
  const previewFiles = preview.files.map(f=>f.path).sort();
  const archiveFiles = archive.files.map(f=>f.path).sort();
  assert.deepEqual(previewFiles, archiveFiles, 'dry-run and pack file lists differ');
  for (const req of required) assert.ok(archiveFiles.includes(req), `missing required file: ${req}`);
  const tarball = resolve(temp,archive.filename);
  const actual = execFileSync('tar',['-tzf',tarball],{encoding:'utf8'}).trim().split(/\r?\n/).map(s=>s.replace(/^package\//,'')).sort();
  assert.deepEqual(actual, archiveFiles, 'tarball contents differ from pack listing');
  const installed = join(temp,'installed');
  // Place the package and test client in an empty project, not the source checkout.
  const { mkdirSync } = await import('node:fs'); mkdirSync(installed);
  writeFileSync(join(installed,'package.json'),JSON.stringify({name:'simcontext-pack-test',version:'0.0.0',private:true,type:'module'}));
  const smoke = readFileSync(join(root,'tests','stdio.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)");
  writeFileSync(join(installed,'smoke.test.mjs'),smoke);
  const manifestSmoke=readFileSync(join(root,'tests','manifest.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/harbor-project.json',import.meta.url)","new URL('./node_modules/simcontext/examples/harbor-project.json',import.meta.url)");
  writeFileSync(join(installed,'manifest.test.mjs'),manifestSmoke);
  const diffSmoke=readFileSync(join(root,'tests','snapshot-diff.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/harbor-project.json',import.meta.url)","new URL('./node_modules/simcontext/examples/harbor-project.json',import.meta.url)");
  writeFileSync(join(installed,'snapshot-diff.test.mjs'),diffSmoke);
  const hostSmoke=readFileSync(join(root,'tests','host-config.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/node-multiplayer/export-manifest.mjs',import.meta.url)","new URL('./node_modules/simcontext/examples/node-multiplayer/export-manifest.mjs',import.meta.url)");
  writeFileSync(join(installed,'host-config.test.mjs'),hostSmoke);
  const unitySmoke=readFileSync(join(root,'tests','unity-reviewed.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/',import.meta.url)");
  writeFileSync(join(installed,'unity-reviewed.test.mjs'),unitySmoke);
  const unrealSmoke=readFileSync(join(root,'tests','unreal-reviewed.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unreal-reviewed/',import.meta.url)","new URL('./node_modules/simcontext/examples/unreal-reviewed/',import.meta.url)");
  writeFileSync(join(installed,'unreal-reviewed.test.mjs'),unrealSmoke);
  const handoffSmoke=readFileSync(join(root,'tests','reviewed-handoff.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/harbor-project.json',import.meta.url)","new URL('./node_modules/simcontext/examples/harbor-project.json',import.meta.url)")
    .replace("new URL('../examples/harbor-handoff-notes.json',import.meta.url)","new URL('./node_modules/simcontext/examples/harbor-handoff-notes.json',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/reviewed-export.json',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/reviewed-export.json',import.meta.url)");
  writeFileSync(join(installed,'reviewed-handoff.test.mjs'),handoffSmoke);
  const mcpHandoffSmoke=readFileSync(join(root,'tests','mcp-handoff.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/harbor-project.json',import.meta.url)","new URL('./node_modules/simcontext/examples/harbor-project.json',import.meta.url)")
    .replace("new URL('../examples/harbor-handoff-notes.json',import.meta.url)","new URL('./node_modules/simcontext/examples/harbor-handoff-notes.json',import.meta.url)");
  writeFileSync(join(installed,'mcp-handoff.test.mjs'),mcpHandoffSmoke);
  const evaluationSmoke=readFileSync(join(root,'tests','context-evaluation.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/context-evaluation/',import.meta.url)","new URL('./node_modules/simcontext/examples/context-evaluation/',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/reviewed-export.json',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/reviewed-export.json',import.meta.url)");
  writeFileSync(join(installed,'context-evaluation.test.mjs'),evaluationSmoke);
  const comparisonSmoke=readFileSync(join(root,'tests','context-comparison.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/context-evaluation/',import.meta.url)","new URL('./node_modules/simcontext/examples/context-evaluation/',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/reviewed-export.json',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/reviewed-export.json',import.meta.url)");
  writeFileSync(join(installed,'context-comparison.test.mjs'),comparisonSmoke);
  const sourceSmoke=readFileSync(join(root,'tests','source-inventory.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/',import.meta.url)");
  writeFileSync(join(installed,'source-inventory.test.mjs'),sourceSmoke);
  const sourceHandoffSmoke=readFileSync(join(root,'tests','source-handoff.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/',import.meta.url)");
  writeFileSync(join(installed,'source-handoff.test.mjs'),sourceHandoffSmoke);
  const navigationSmoke=readFileSync(join(root,'tests','source-navigation.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/source-navigation/',import.meta.url)","new URL('./node_modules/simcontext/examples/source-navigation/',import.meta.url)")
    .replace("new URL('../examples/harbor-project.json',import.meta.url)","new URL('./node_modules/simcontext/examples/harbor-project.json',import.meta.url)");
  writeFileSync(join(installed,'source-navigation.test.mjs'),navigationSmoke);
  const navMcpSmoke=readFileSync(join(root,'tests','mcp-source-navigation.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/source-navigation/',import.meta.url)","new URL('./node_modules/simcontext/examples/source-navigation/',import.meta.url)")
    .replace("new URL('../examples/harbor-project.json',import.meta.url)","new URL('./node_modules/simcontext/examples/harbor-project.json',import.meta.url)");
  writeFileSync(join(installed,'mcp-source-navigation.test.mjs'),navMcpSmoke);
  const workspaceSmoke=readFileSync(join(root,'tests','workspace-map.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/workspace-map/',import.meta.url)","new URL('./node_modules/simcontext/examples/workspace-map/',import.meta.url)");
  writeFileSync(join(installed,'workspace-map.test.mjs'),workspaceSmoke);
  const workspaceMcpSmoke=readFileSync(join(root,'tests','mcp-workspace.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/workspace-map/',import.meta.url)","new URL('./node_modules/simcontext/examples/workspace-map/',import.meta.url)");
  writeFileSync(join(installed,'mcp-workspace.test.mjs'),workspaceMcpSmoke);
  const workspaceNavSmoke=readFileSync(join(root,'tests','mcp-workspace-navigation.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/workspace-map/',import.meta.url)","new URL('./node_modules/simcontext/examples/workspace-map/',import.meta.url)");
  writeFileSync(join(installed,'mcp-workspace-navigation.test.mjs'),workspaceNavSmoke);
  const inspectorSmoke=readFileSync(join(root,'tests','workspace-inspector.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/workspace-map/',import.meta.url)","new URL('./node_modules/simcontext/examples/workspace-map/',import.meta.url)");
  writeFileSync(join(installed,'workspace-inspector.test.mjs'),inspectorSmoke);
  const inspectorNavSmoke=readFileSync(join(root,'tests','workspace-inspector-navigation.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/workspace-map/',import.meta.url)","new URL('./node_modules/simcontext/examples/workspace-map/',import.meta.url)");
  writeFileSync(join(installed,'workspace-inspector-navigation.test.mjs'),inspectorNavSmoke);
  runNpm(['install','--ignore-scripts','--no-fund','--no-audit',tarball,'@modelcontextprotocol/client@2.6.0'],installed);
  assert.ok(!existsSync(join(installed,'node_modules','typescript')), 'Optional parser was unexpectedly installed.');
  assert.ok(!existsSync(join(installed,'node_modules','@vscode','tree-sitter-wasm')), 'Optional C# parser was unexpectedly installed.');
  assert.ok(!existsSync(join(installed,'node_modules','yaml')), 'Optional Unity text parser was unexpectedly installed.');
  const installedCli=join(installed,'node_modules','simcontext','dist','cli','index.js');
  const doctorBefore=spawnSync(process.execPath,[installedCli,'--doctor'],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(doctorBefore.status,0,doctorBefore.stderr);
  const minimalDoctor=JSON.parse(doctorBefore.stdout);
  assert.equal(minimalDoctor.features.portable,true);
  for(const peer of Object.values(minimalDoctor.peers))assert.equal(peer.status,'missing');
  const requireMissing=spawnSync(process.execPath,[installedCli,'--doctor','--require','unity-context'],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(requireMissing.status,2);assert.equal(JSON.parse(requireMissing.stdout).features['unity-context'],false);

  // Verify the actionable missing-parser error on a valid captured inventory, not invalid placeholder input.
  const {realpathSync}=await import('node:fs');
  const versionOutput=spawnSync(process.execPath,[installedCli,'--version'],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(versionOutput.status,0,versionOutput.stderr);assert.equal(versionOutput.stdout.trim(),archive.version);
  const exampleRoot=realpathSync.native(join(installed,'node_modules','simcontext','examples','source-navigation'));
  const exampleManifest=join(installed,'node_modules','simcontext','examples','harbor-project.json');
  const invPath=join(installed,'navigation-inventory.json');
  const inv=spawnSync(process.execPath,[installedCli,'--capture-source',exampleManifest,exampleRoot,join(exampleRoot,'source-files.json')],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(inv.status,0,inv.stderr);writeFileSync(invPath,inv.stdout);
  const unavailable=spawnSync(process.execPath,[installedCli,'--index-source',exampleManifest,exampleRoot,invPath],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(unavailable.status,1);assert.equal(unavailable.stdout,'');assert.match(unavailable.stderr,/requires optional TypeScript 5\.9\.3/);
  // Build a static index using the pinned source-checkout parser, then prove installed
  // artifact search works in the package consumer without the optional peer.
  const idxPath=join(installed,'navigation-index.json');
  const indexed=spawnSync(process.execPath,[join(root,'dist','cli','index.js'),'--index-source',exampleManifest,exampleRoot,invPath],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(indexed.status,0,indexed.stderr);writeFileSync(idxPath,indexed.stdout);
  // Full zero-change refresh must work without optional TS parser; a changed
  // reviewed file still needs the parser, and stale bytes never pass as reused.
  const refreshedIndex=join(installed,'refreshed-index.json');
  const refreshed=spawnSync(process.execPath,[installedCli,'--refresh-source-index',exampleManifest,invPath,idxPath,exampleManifest,exampleRoot,invPath,refreshedIndex],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(refreshed.status,0,refreshed.stderr);
  assert.deepEqual(JSON.parse(refreshed.stdout).parsedFileIds,[]);assert.equal(JSON.parse(refreshed.stdout).reusedFileIds.length,2);
  assert.deepEqual(JSON.parse(readFileSync(refreshedIndex,'utf8')),JSON.parse(indexed.stdout));
  const refreshCopy=join(installed,'refresh-copy');cpSync(exampleRoot,refreshCopy,{recursive:true});
  const refreshFile=join(refreshCopy,'src','inventory.ts');writeFileSync(refreshFile,'// changed\n'+readFileSync(refreshFile,'utf8'));
  const copyRoot=realpathSync.native(refreshCopy),copyIndex=join(installed,'copy-index.json'),copyInventory=join(installed,'copy-inventory.json');
  const staleRefresh=spawnSync(process.execPath,[installedCli,'--refresh-source-index',exampleManifest,invPath,idxPath,exampleManifest,copyRoot,invPath,copyIndex],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(staleRefresh.status,1);assert.ok(!existsSync(copyIndex));
  const newCapture=spawnSync(process.execPath,[installedCli,'--capture-source',exampleManifest,copyRoot,join(copyRoot,'source-files.json')],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(newCapture.status,0,newCapture.stderr);writeFileSync(copyInventory,newCapture.stdout);
  const changedWithoutParser=spawnSync(process.execPath,[installedCli,'--refresh-source-index',exampleManifest,invPath,idxPath,exampleManifest,copyRoot,copyInventory,copyIndex],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(changedWithoutParser.status,1);assert.match(changedWithoutParser.stderr,/requires optional TypeScript 5\.9\.3/);assert.ok(!existsSync(copyIndex));
  const searchWithoutParser=spawnSync(process.execPath,[installedCli,'--search-source',exampleManifest,invPath,idxPath,'HarborInventory.addItem'],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(searchWithoutParser.status,0,searchWithoutParser.stderr);
  assert.equal(JSON.parse(searchWithoutParser.stdout).matches[0].startLine,19);
  // Official MCP client against the installed package with no parser present.
  const parserFreeMcp=join(installed,'parser-free-navigation.test.mjs');
  writeFileSync(parserFreeMcp,`
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {Outputs,TOOL_NAMES,countTokens} from 'simcontext';
test('installed MCP navigation does not need the optional parser',async()=>{
  const client=new Client({name:'installed-parser-free-navigation',version:'1.0.0'});
  try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:${JSON.stringify([installedCli,'--manifest',exampleManifest,'--source-navigation',invPath,idxPath])}}));
    assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...TOOL_NAMES,'search_source_declarations'].sort());
    const found=await client.callTool({name:'search_source_declarations',arguments:{query:'HarborInventory.addItem',resourceIds:['inventory'],maxTokens:700}});
    assert.equal(found.isError??false,false);
    const data=Outputs.search_source_declarations.parse(found.structuredContent).data;
    assert.equal(data.verifiedLive,false);
    assert.equal(data.matches[0].startLine,19);
    assert.equal(data.matches[0].endLine,24);
    assert.equal(data.exactTokens,countTokens(JSON.stringify(data.matches)));
  }finally{await client.close();}
});
`);
  // A real C# syntax index captured by the source checkout; the installed
  // consumer must search it via CLI and official MCP without the WASM peer.
  const unityRoot=realpathSync.native(join(installed,'node_modules','simcontext','examples','unity-reviewed'));
  const noYaml=spawnSync(process.execPath,[installedCli,'--capture-unity-text',unityRoot,join(unityRoot,'text-selection.json'),join(installed,'no-yaml.json')],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(noYaml.status,1);assert.equal(noYaml.stdout,'');assert.match(noYaml.stderr,/requires optional yaml 2\.8\.3/);assert.ok(!existsSync(join(installed,'no-yaml.json')));
  const noPrepare=spawnSync(process.execPath,[installedCli,'--prepare-unity-context',unityRoot,join(unityRoot,'reviewed-export.json'),join(installed,'no-prepare')],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(noPrepare.status,1);assert.equal(noPrepare.stdout,'');assert.match(noPrepare.stderr,/requires optional @vscode\/tree-sitter-wasm 0\.3\.1/);assert.ok(!existsSync(join(installed,'no-prepare')));
  const mirrorContext=join(unityRoot,'mirror-basic-context');
  const mirrorLookup=spawnSync(process.execPath,[installedCli,'--search-source',join(mirrorContext,'manifest.json'),join(mirrorContext,'inventory.json'),join(mirrorContext,'index.json'),'OnStartClient'],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(mirrorLookup.status,0,mirrorLookup.stderr);
  assert.deepEqual(JSON.parse(mirrorLookup.stdout).matches.map(r=>[r.container,r.name,r.startLine,r.endLine]),[['Player','OnStartClient',124,139]]);
  const csManifest=join(installed,'csharp-manifest.json'),csInventory=join(installed,'csharp-inventory.json'),csIndex=join(installed,'csharp-index.json');
  const importUnity=spawnSync(process.execPath,[installedCli,'--import-unity',join(unityRoot,'reviewed-export.json')],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(importUnity.status,0,importUnity.stderr);writeFileSync(csManifest,importUnity.stdout);
  const csCaptured=spawnSync(process.execPath,[installedCli,'--capture-source',csManifest,unityRoot,join(unityRoot,'source-files.json')],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(csCaptured.status,0,csCaptured.stderr);writeFileSync(csInventory,csCaptured.stdout);
  const noCsParser=spawnSync(process.execPath,[installedCli,'--index-source',csManifest,unityRoot,csInventory],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(noCsParser.status,1);assert.equal(noCsParser.stdout,'');assert.match(noCsParser.stderr,/requires optional @vscode\/tree-sitter-wasm 0\.3\.1/);
  const csIndexed=spawnSync(process.execPath,[join(root,'dist','cli','index.js'),'--index-source',csManifest,unityRoot,csInventory],{cwd:installed,encoding:'utf8',timeout:15000});
  assert.equal(csIndexed.status,0,csIndexed.stderr);writeFileSync(csIndex,csIndexed.stdout);
  const csRefreshedIndex=join(installed,'csharp-refreshed-index.json');
  const csRefreshed=spawnSync(process.execPath,[installedCli,'--refresh-source-index',csManifest,csInventory,csIndex,csManifest,unityRoot,csInventory,csRefreshedIndex],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(csRefreshed.status,0,csRefreshed.stderr);assert.deepEqual(JSON.parse(csRefreshed.stdout).parsedFileIds,[]);
  assert.deepEqual(JSON.parse(readFileSync(csRefreshedIndex,'utf8')),JSON.parse(csIndexed.stdout));
  const csSearch=spawnSync(process.execPath,[installedCli,'--search-source',csManifest,csInventory,csIndex,'Movement.ReadWalkSpeed'],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(csSearch.status,0,csSearch.stderr);assert.equal(JSON.parse(csSearch.stdout).matches[0].language,'csharp');assert.equal(JSON.parse(csSearch.stdout).matches[0].startLine,7);
  writeFileSync(join(installed,'parser-free-csharp-navigation.test.mjs'),`
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {Outputs,countTokens} from 'simcontext';
test('installed C# navigation searches v2 artifacts without optional parser',async()=>{
  const client=new Client({name:'parser-free-csharp',version:'1.0.0'});
  try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:${JSON.stringify([installedCli,'--manifest',csManifest,'--source-navigation',csInventory,csIndex])}}));
    const r=await client.callTool({name:'search_source_declarations',arguments:{query:'Movement.ReadWalkSpeed'}});
    assert.equal(r.isError??false,false);
    const data=Outputs.search_source_declarations.parse(r.structuredContent).data;
    assert.equal(data.parserVersion,'csharp-wasm-0.3.1');
    assert.deepEqual(data.matches.map(m=>[m.language,m.startLine,m.endLine]),[['csharp',7,10]]);
    assert.equal(data.verifiedLive,false);assert.equal(data.exactTokens,countTokens(JSON.stringify(data.matches)));
  }finally{await client.close();}
});
`);
  // Independent public C# fixture is portable and needs neither source nor parser.
  const pongRoot=join(installed,'node_modules','simcontext','examples','csharp-pong-review');
  const pong=spawnSync(process.execPath,[installedCli,'--search-source',join(pongRoot,'manifest.json'),join(pongRoot,'inventory.json'),join(pongRoot,'index.json'),'Ball.ResetBall'],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(pong.status,0,pong.stderr);
  assert.equal(JSON.parse(pong.stdout).indexId,'sha256:f4900f7e1cb9a8137f4c69c917bf3e63dc057e28575d0d35d3014ae7a15016ad');
  assert.deepEqual(JSON.parse(pong.stdout).matches.map(r=>[r.language,r.startLine,r.endLine,r.exported]),[['csharp',90,96,false]]);
  // Capture the two authored module indexes with the source checkout parser;
  // the installed consumer gets only reviewed inventory/index JSON, with no TypeScript peer.
  const workspaceRoot=join(installed,'node_modules','simcontext','examples','workspace-map');
  const workspaceArgs=['--workspace',join(workspaceRoot,'workspace.json'),...['core','services','client'].flatMap(id=>[id,join(workspaceRoot,id+'.json')])];
  for(const moduleId of ['services','client']){
    const moduleRoot=realpathSync.native(join(workspaceRoot,'navigation',moduleId));
    const manifest=join(workspaceRoot,moduleId+'.json'),invFile=join(installed,moduleId+'-source-inventory.json'),idxFile=join(installed,moduleId+'-source-index.json');
    const captured=spawnSync(process.execPath,[installedCli,'--capture-source',manifest,moduleRoot,join(moduleRoot,'source-files.json')],{cwd:installed,encoding:'utf8',timeout:10000});
    assert.equal(captured.status,0,captured.stderr);writeFileSync(invFile,captured.stdout);
    const indexed=spawnSync(process.execPath,[join(root,'dist','cli','index.js'),'--index-source',manifest,moduleRoot,invFile],{cwd:installed,encoding:'utf8',timeout:10000});
    assert.equal(indexed.status,0,indexed.stderr);writeFileSync(idxFile,indexed.stdout);
    workspaceArgs.push('--module-source',moduleId,invFile,idxFile);
  }
  writeFileSync(join(installed,'parser-free-workspace-navigation.test.mjs'),`
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {WorkspaceOutputs,WORKSPACE_TOOL_NAMES,countTokens} from 'simcontext';
test('installed workspace MCP declaration federation needs no optional parser',async()=>{
  const client=new Client({name:'installed-parser-free-workspace-navigation',version:'1.0.0'});
  try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:${JSON.stringify([installedCli,...workspaceArgs])}}));
    assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES,'search_workspace_declarations'].sort());
    const result=await client.callTool({name:'search_workspace_declarations',arguments:{query:'DockInventory.reserveItem'}});
    assert.equal(result.isError??false,false);
    const data=WorkspaceOutputs.search_workspace_declarations.parse(result.structuredContent);
    assert.equal(data.verifiedLive,false);assert.equal(data.indexedModules,2);assert.equal(data.selectedModules,3);
    assert.deepEqual(data.rows.map(r=>[r.qualifiedResourceId,r.startLine,r.endLine]),[['client/inventory',6,8],['services/inventory',4,8]]);
    assert.equal(data.exactTokens,countTokens(JSON.stringify(data.rows)));
  }finally{await client.close();}
});
`);
  // The same explicit precomputed indexes must also produce the visual report
  // from the clean consumer without the optional TypeScript parser.
  const inspectorOut=join(installed,'parser-free-workspace-inspector.html');
  const inspectorArgs=['--inspect-workspace',workspaceArgs[1],inspectorOut,...workspaceArgs.slice(2)];
  const generatedInspector=spawnSync(process.execPath,[installedCli,...inspectorArgs],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(generatedInspector.status,0,generatedInspector.stderr);
  const inspectorData=JSON.parse(readFileSync(inspectorOut,'utf8').match(/<script type="application\/json" id="workspace-data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(inspectorData.sourceNavigation.verifiedLive,false);
  assert.deepEqual(inspectorData.sourceNavigation.bindings.map(b=>b.moduleId),['client','services']);
  assert.deepEqual(inspectorData.sourceNavigation.files.flatMap(f=>f.symbols.filter(s=>s.name==='reserveItem').map(s=>[f.moduleId,s.startLine,s.endLine])),[['client',6,8],['services',4,8]]);
  console.log('Verified parser-free installed Workspace Inspector with reviewed module declaration metadata.');
  execFileSync(process.execPath,['--test','smoke.test.mjs','manifest.test.mjs','snapshot-diff.test.mjs','host-config.test.mjs','unity-reviewed.test.mjs','unreal-reviewed.test.mjs','reviewed-handoff.test.mjs','mcp-handoff.test.mjs','context-evaluation.test.mjs','context-comparison.test.mjs','source-inventory.test.mjs','source-handoff.test.mjs','parser-free-navigation.test.mjs','parser-free-csharp-navigation.test.mjs','workspace-map.test.mjs','mcp-workspace.test.mjs','parser-free-workspace-navigation.test.mjs','workspace-inspector.test.mjs'],{cwd:installed,stdio:'inherit',timeout:60000,env:{PATH:process.env.PATH??'',SystemRoot:process.env.SystemRoot??''}});
  console.log('Optional parser absent: normal SDK/MCP suite passed; index command returned actionable refusal.');
  // One portable bundle suffices for the installed consumer with no parser or input pair paths.
  const portable=join(installed,'workspace-bundle.json'),portableHtml=join(installed,'bundle-inspector.html');
  const packed=spawnSync(process.execPath,[installedCli,'--export-workspace-bundle',workspaceArgs[1],portable,...workspaceArgs.slice(2)],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(packed.status,0,packed.stderr);
  const portableInspector=spawnSync(process.execPath,[installedCli,'--inspect-workspace-bundle',portable,portableHtml],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(portableInspector.status,0,portableInspector.stderr);
  assert.deepEqual(JSON.parse(readFileSync(portableHtml,'utf8').match(/<script type="application\/json" id="workspace-data">([\s\S]*?)<\/script>/)[1]),inspectorData);
  const bundleSmoke=readFileSync(join(root,'tests','workspace-bundle.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/workspace-map/',import.meta.url)","new URL('./node_modules/simcontext/examples/workspace-map/',import.meta.url)");
  writeFileSync(join(installed,'workspace-bundle.test.mjs'),bundleSmoke);
  const workspaceFreshness=readFileSync(join(root,'tests','workspace-freshness.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/csharp-pong-review/',import.meta.url)","new URL('./node_modules/simcontext/examples/csharp-pong-review/',import.meta.url)");
  writeFileSync(join(installed,'workspace-freshness.test.mjs'),workspaceFreshness);
  execFileSync(process.execPath,['--test','workspace-freshness.test.mjs'],{cwd:installed,stdio:'inherit',timeout:60000});
  // Re-run real MCP assertions through the one-file bundle before installing TypeScript.
  writeFileSync(join(installed,'parser-free-workspace-bundle.test.mjs'),readFileSync(join(installed,'parser-free-workspace-navigation.test.mjs'),'utf8')
    .replace(JSON.stringify([installedCli,...workspaceArgs]),JSON.stringify([installedCli,'--workspace-bundle',portable])));
  execFileSync(process.execPath,['--test','parser-free-workspace-bundle.test.mjs'],{cwd:installed,stdio:'inherit',timeout:30000});
  const portableDiff=spawnSync(process.execPath,[installedCli,'--diff-workspace-bundles',portable,portable],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(portableDiff.status,0,portableDiff.stderr);
  const diffReport=JSON.parse(portableDiff.stdout);
  assert.equal(diffReport.impact.roots.count,0);
  assert.equal(diffReport.source.groups.find(g=>g.status==='matching-selected').count,2);
  const diffTest=readFileSync(join(root,'tests','workspace-diff.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/workspace-map/',import.meta.url)","new URL('./node_modules/simcontext/examples/workspace-map/',import.meta.url)");
  writeFileSync(join(installed,'workspace-diff.test.mjs'),diffTest);
  // Prepare one real method-body change with the checkout's parser, then give
  // the installed stdio server only two explicit portable bundles.
  const editedRoot=join(installed,'edited-private-fixture');mkdirSync(editedRoot);mkdirSync(join(editedRoot,'src'));
  const originalService=join(workspaceRoot,'navigation','services');
  const originalCode=readFileSync(join(originalService,'src','inventory.ts'),'utf8');
  const editedCode=originalCode.replace('return true;','return false;');assert.notEqual(editedCode,originalCode);
  writeFileSync(join(editedRoot,'src','inventory.ts'),editedCode);
  writeFileSync(join(editedRoot,'source-files.json'),readFileSync(join(originalService,'source-files.json')));
  const editedManifest=join(workspaceRoot,'services.json'),editedInv=join(installed,'edited-inventory.json'),editedIdx=join(installed,'edited-index.json');
  const capturedEdit=spawnSync(process.execPath,[installedCli,'--capture-source',editedManifest,realpathSync.native(editedRoot),join(editedRoot,'source-files.json')],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(capturedEdit.status,0,capturedEdit.stderr);writeFileSync(editedInv,capturedEdit.stdout);
  const indexedEdit=spawnSync(process.execPath,[join(root,'dist','cli','index.js'),'--index-source',editedManifest,realpathSync.native(editedRoot),editedInv],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(indexedEdit.status,0,indexedEdit.stderr);writeFileSync(editedIdx,indexedEdit.stdout);
  const editedBundle=join(installed,'edited-workspace-bundle.json');
  const editedArgs=workspaceArgs.slice(2).map(arg=>arg===join(installed,'services-source-inventory.json')?editedInv:arg===join(installed,'services-source-index.json')?editedIdx:arg);
  const exportedEdit=spawnSync(process.execPath,[installedCli,'--export-workspace-bundle',workspaceArgs[1],editedBundle,...editedArgs],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(exportedEdit.status,0,exportedEdit.stderr);
  rmSync(editedRoot,{recursive:true,force:true});rmSync(editedInv);rmSync(editedIdx);
  writeFileSync(join(installed,'parser-free-revision-brief.test.mjs'),`
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {WorkspaceOutputs,WORKSPACE_TOOL_NAMES,countTokens} from 'simcontext';
test('installed optional revision brief finds actual source-only change without optional parser',async()=>{
  const client=new Client({name:'installed-revision-brief',version:'1.0.0'});
  try{
    await client.connect(new StdioClientTransport({command:process.execPath,args:${JSON.stringify([installedCli,'--workspace-bundle',editedBundle,'--baseline',portable])}}));
    assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),[...WORKSPACE_TOOL_NAMES,'search_workspace_declarations','get_workspace_revision_brief'].sort());
    const result=await client.callTool({name:'get_workspace_revision_brief',arguments:{category:'roots'}});
    assert.equal(result.isError??false,false);
    const data=WorkspaceOutputs.get_workspace_revision_brief.parse(result.structuredContent);
    assert.equal(data.beforePlanId,data.afterPlanId);assert.notEqual(data.beforeBundleId,data.afterBundleId);
    assert.deepEqual(data.rows,[{kind:'root',qualifiedId:'services/inventory'}]);
    assert.equal(data.sourceCoverage.knownChangedResources,1);assert.equal(data.verifiedLive,false);
    assert.equal(data.exactTokens,countTokens(JSON.stringify(data.rows)));
    const impact=WorkspaceOutputs.get_workspace_revision_brief.parse((await client.callTool({name:'get_workspace_revision_brief',arguments:{category:'after-impact'}})).structuredContent);
    assert.ok(impact.rows.some(r=>r.qualifiedId==='client/inventory'&&r.relation==='direct-dependent'));
  }finally{await client.close();}
});
`);
  execFileSync(process.execPath,['--test','parser-free-revision-brief.test.mjs'],{cwd:installed,stdio:'inherit',timeout:30000});
  // Same true method-only revision, rendered offline from the installed parser-free CLI.
  const compareHtml=join(installed,'revision-inspector.html');
  const compareRender=spawnSync(process.execPath,[installedCli,'--inspect-workspace-bundle',editedBundle,compareHtml,'--baseline',portable],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(compareRender.status,0,compareRender.stderr);
  const visualRevision=JSON.parse(readFileSync(compareHtml,'utf8').match(/<script type="application\/json" id="workspace-data">([\s\S]*?)<\/script>/)[1]).revision;
  assert.deepEqual(visualRevision.impact.roots.rows,['services/inventory']);
  assert.ok(visualRevision.impact.after.direct.rows.includes('client/inventory'));
  assert.equal(visualRevision.source.knownChangedResources,1);assert.equal(visualRevision.beforePlanId,visualRevision.afterPlanId);
  const inspectorRevisionTest=readFileSync(join(root,'tests','workspace-revision-inspector.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/workspace-map/',import.meta.url)","new URL('./node_modules/simcontext/examples/workspace-map/',import.meta.url)");
  writeFileSync(join(installed,'workspace-revision-inspector.test.mjs'),inspectorRevisionTest);
  execFileSync(process.execPath,['--test','workspace-revision-inspector.test.mjs'],{cwd:installed,stdio:'inherit',timeout:30000});
  const scopeTest=readFileSync(join(root,'tests','workspace-task-scope.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)");
  writeFileSync(join(installed,'workspace-task-scope.test.mjs'),scopeTest);
  execFileSync(process.execPath,['--test','workspace-task-scope.test.mjs'],{cwd:installed,stdio:'inherit',timeout:60000});
  const taskBriefTest=readFileSync(join(root,'tests','workspace-task-brief.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/',import.meta.url)","new URL('./node_modules/simcontext/examples/',import.meta.url)");
  writeFileSync(join(installed,'workspace-task-brief.test.mjs'),taskBriefTest);
  execFileSync(process.execPath,['--test','workspace-task-brief.test.mjs'],{cwd:installed,stdio:'inherit',timeout:60000});
  const taskEvalTest=readFileSync(join(root,'tests','workspace-task-evaluation.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/',import.meta.url)","new URL('./node_modules/simcontext/examples/',import.meta.url)");
  writeFileSync(join(installed,'workspace-task-evaluation.test.mjs'),taskEvalTest);
  execFileSync(process.execPath,['--test','workspace-task-evaluation.test.mjs'],{cwd:installed,stdio:'inherit',timeout:60000});
  const workspaceVaultTest=readFileSync(join(root,'tests','workspace-obsidian.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/',import.meta.url)","new URL('./node_modules/simcontext/examples/',import.meta.url)");
  writeFileSync(join(installed,'workspace-obsidian.test.mjs'),workspaceVaultTest);
  execFileSync(process.execPath,['--test','workspace-obsidian.test.mjs'],{cwd:installed,stdio:'inherit',timeout:60000});
  const mirrorMcpTest=readFileSync(join(root,'tests','unity-mirror-mcp.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/mirror-basic-context/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/mirror-basic-context/',import.meta.url)");
  writeFileSync(join(installed,'unity-mirror-mcp.test.mjs'),mirrorMcpTest);
  execFileSync(process.execPath,['--test','unity-mirror-mcp.test.mjs'],{cwd:installed,stdio:'inherit',timeout:30000});
  const revisionTest=readFileSync(join(root,'tests','workspace-revision-brief.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/workspace-map/',import.meta.url)","new URL('./node_modules/simcontext/examples/workspace-map/',import.meta.url)");
  writeFileSync(join(installed,'workspace-revision-brief.test.mjs'),revisionTest);
  const csharpTests=readFileSync(join(root,'tests','csharp-navigation.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/',import.meta.url)")
    .replace("new URL('../examples/source-navigation/',import.meta.url)","new URL('./node_modules/simcontext/examples/source-navigation/',import.meta.url)")
    .replace("new URL('../examples/harbor-project.json',import.meta.url)","new URL('./node_modules/simcontext/examples/harbor-project.json',import.meta.url)");
  writeFileSync(join(installed,'csharp-navigation.test.mjs'),csharpTests);
  const unityTextTests=readFileSync(join(root,'tests','unity-text.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/',import.meta.url)");
  writeFileSync(join(installed,'unity-text.test.mjs'),unityTextTests);
  const unityPrepareTests=readFileSync(join(root,'tests','unity-prepare.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/',import.meta.url)");
  writeFileSync(join(installed,'unity-prepare.test.mjs'),unityPrepareTests);
  const unityEditorTests=readFileSync(join(root,'tests','unity-editor-capture.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unity-editor/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-editor/',import.meta.url)");
  writeFileSync(join(installed,'unity-editor-capture.test.mjs'),unityEditorTests);
  const hostEvaluationTests=readFileSync(join(root,'tests','host-evaluation.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/csharp-pong-review/',import.meta.url)","new URL('./node_modules/simcontext/examples/csharp-pong-review/',import.meta.url)");
  writeFileSync(join(installed,'host-evaluation.test.mjs'),hostEvaluationTests);
  const unityNativeAcceptance=readFileSync(join(root,'tests','unity-native-acceptance.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unity-editor/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-editor/',import.meta.url)");
  writeFileSync(join(installed,'unity-native-acceptance.test.mjs'),unityNativeAcceptance);
  // The portable bridge envelope does not require a parser or Unity.
  execFileSync(process.execPath,['--test','unity-editor-capture.test.mjs','host-evaluation.test.mjs','unity-native-acceptance.test.mjs'],{cwd:installed,stdio:'inherit',timeout:60000});
  runNpm(['install','--ignore-scripts','--no-fund','--no-audit','typescript@5.9.3','@vscode/tree-sitter-wasm@0.3.1','yaml@2.8.3'],installed);
  const unityRevisionTests=readFileSync(join(root,'tests','unity-asset-revision.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/',import.meta.url)");
  writeFileSync(join(installed,'unity-asset-revision.test.mjs'),unityRevisionTests);
  const unityGuardTests=readFileSync(join(root,'tests','unity-guarded-context.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/unity-reviewed/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-reviewed/',import.meta.url)")
    .replace("new URL('../examples/unity-editor/native-acceptance/run-scene.mjs',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-editor/native-acceptance/run-scene.mjs',import.meta.url)");
  writeFileSync(join(installed,'unity-guarded-context.test.mjs'),unityGuardTests);
  const genericGuardTests=readFileSync(join(root,'tests','guarded-manifest.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/godot-native/',import.meta.url)","new URL('./node_modules/simcontext/examples/godot-native/',import.meta.url)")
    .replace("new URL('../examples/context-evaluation/godot-native-context.json',import.meta.url)","new URL('./node_modules/simcontext/examples/context-evaluation/godot-native-context.json',import.meta.url)")
    .replace("new URL('../examples/context-evaluation/bomber-context.json',import.meta.url)","new URL('./node_modules/simcontext/examples/context-evaluation/bomber-context.json',import.meta.url)")
    .replace("new URL('../examples/source-navigation/',import.meta.url)","new URL('./node_modules/simcontext/examples/source-navigation/',import.meta.url)")
    .replace("new URL('../examples/harbor-project.json',import.meta.url)","new URL('./node_modules/simcontext/examples/harbor-project.json',import.meta.url)");
  writeFileSync(join(installed,'guarded-manifest.test.mjs'),genericGuardTests);
  const unityEditorSyntax=readFileSync(join(root,'tests','unity-editor-syntax.test.mjs'),'utf8')
    .replace("new URL('../examples/unity-editor/',import.meta.url)","new URL('./node_modules/simcontext/examples/unity-editor/',import.meta.url)");
  writeFileSync(join(installed,'unity-editor-syntax.test.mjs'),unityEditorSyntax);
  const doctorAfter=spawnSync(process.execPath,[installedCli,'--doctor'],{cwd:installed,encoding:'utf8',timeout:10000});
  assert.equal(doctorAfter.status,0,doctorAfter.stderr);
  const allReady=JSON.parse(doctorAfter.stdout);assert.ok(Object.values(allReady.features).every(Boolean));
  for(const peer of Object.values(allReady.peers))assert.equal(peer.status,'ready');
  // Deliberately corrupt only this fresh disposable test consumer; restore
  // exact bytes before further package checks.
  const yamlMeta=join(installed,'node_modules','yaml','package.json'),yamlOriginal=readFileSync(yamlMeta);
  const grammarPath=join(installed,'node_modules','@vscode','tree-sitter-wasm','wasm','tree-sitter-c-sharp.wasm'),grammarOriginal=readFileSync(grammarPath);
  try{
    const badMeta=JSON.parse(yamlOriginal.toString('utf8'));badMeta.version='9.9.9';
    writeFileSync(yamlMeta,JSON.stringify(badMeta));
    const corrupt=Buffer.from(grammarOriginal);corrupt[0]^=1;writeFileSync(grammarPath,corrupt);
    const badDoctor=spawnSync(process.execPath,[installedCli,'--doctor','--require','unity-context'],{cwd:installed,encoding:'utf8',timeout:10000});
    assert.equal(badDoctor.status,2,badDoctor.stderr);
    const report=JSON.parse(badDoctor.stdout);
    assert.equal(report.peers.yaml.status,'version-mismatch');assert.equal(report.peers['@vscode/tree-sitter-wasm'].status,'self-test-failed');
    assert.equal(report.features.portable,true);assert.equal(report.features['unity-context'],false);
  }finally{writeFileSync(yamlMeta,yamlOriginal);writeFileSync(grammarPath,grammarOriginal);}

  execFileSync(process.execPath,['--test','source-navigation.test.mjs','mcp-source-navigation.test.mjs','mcp-workspace-navigation.test.mjs','workspace-inspector-navigation.test.mjs','workspace-bundle.test.mjs','workspace-diff.test.mjs','workspace-revision-brief.test.mjs','csharp-navigation.test.mjs','unity-text.test.mjs','unity-prepare.test.mjs','unity-editor-syntax.test.mjs','unity-asset-revision.test.mjs','unity-guarded-context.test.mjs','guarded-manifest.test.mjs'],{cwd:installed,stdio:'inherit',timeout:90000,env:{PATH:process.env.PATH??'',SystemRoot:process.env.SystemRoot??''}});
  // Native execution is optional; exercise the installed worker from an empty
  // consumer where a trusted local Godot binary is actually available.
  if(probeGodot())runInstalledNativeTests(root,installed);
  else console.log('Optional native Godot package verification skipped: no working local Godot 4 binary.');
  const retained = retainVerifiedPackage(root, retention, tarball, JSON.parse(readFileSync(join(root,'package.json'),'utf8')), archive, archiveFiles.length);
  if (retained) console.log(`Retained verified archive: ${retained.sha256} (SHA-256)`);
  console.log(`Verified the installable archive: ${archiveFiles.length} files; integrity ${archive.integrity}`);
} finally { rmSync(temp,{recursive:true,force:true}); }

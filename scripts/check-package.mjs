// Local-only package verification. Does not publish or contact a live game server.
// Verified on Linux; Windows/macOS execution is a separate release gate.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const temp = mkdtempSync(join(tmpdir(), 'simcontext-pack-'));
// Required files that must always be in the published package.
// The full expected set is the dry-run pack list; we assert required ⊆ actual
// and that preview, archive, and tarball agree. New dist modules and examples
// no longer require a manual list update.
const required = [
  'package.json', 'README.md', 'LICENSE', 'CHANGELOG.md',
  'schemas/project-manifest.v1.json',
  'examples/harbor-project.json', 'examples/harbor-handoff-notes.json', 'examples/context-evaluation/godot-native-context.json', 'examples/context-evaluation/godot-cases.json', 'examples/context-evaluation/unity-cases.json', 'docs/context-evaluation.md', 'dist/context/evaluation.js', 'dist/context/evaluation.d.ts', 'dist/handoff/reviewed.js', 'dist/handoff/reviewed.d.ts', 'dist/handoff/projection.js', 'dist/handoff/projection.d.ts', 'docs/handoff.md', 'examples/unity-reviewed/reviewed-export.json', 'examples/unity-reviewed/Assets/Scenes/Arena.unity', 'examples/unity-reviewed/Assets/Scenes/Arena.unity.meta', 'examples/unity-reviewed/Assets/Scenes/Training.unity', 'examples/unity-reviewed/Assets/Scenes/Training.unity.meta', 'examples/unity-reviewed/source-files.json', 'examples/unity-reviewed/source-handoff-notes.json', 'dist/source/inventory.js', 'dist/source/inventory.d.ts', 'docs/source-inventory.md', 'dist/adapters/unity/reviewed-export.js',
  'examples/godot-native/project.godot', 'examples/godot-native/export_context.gd',
  'examples/godot-native/Arena.tscn', 'examples/godot-native/SpawnRules.tres',
  'examples/godot-native/Decor.tres', 'examples/godot-native/README.md',
  'dist/index.js', 'dist/index.d.ts',
  'dist/cli/index.js',
  'dist/mcp/server.js',
  'dist/context/adaptive.js',
  'dist/context/ranking.js',
  'dist/inspector/generate.js',
  'dist/project/diff.js', 'dist/project/diff.d.ts', 'docs/snapshot-diff.md',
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
  runNpm(['install','--ignore-scripts','--no-fund','--no-audit',tarball,'@modelcontextprotocol/client@2.6.0'],installed);
  execFileSync(process.execPath,['--test','smoke.test.mjs','manifest.test.mjs','snapshot-diff.test.mjs','host-config.test.mjs','unity-reviewed.test.mjs','reviewed-handoff.test.mjs','mcp-handoff.test.mjs','context-evaluation.test.mjs','context-comparison.test.mjs','source-inventory.test.mjs','source-handoff.test.mjs'],{cwd:installed,stdio:'inherit',timeout:60000,env:{PATH:process.env.PATH??'',SystemRoot:process.env.SystemRoot??''}});
  console.log(`Verified the installable archive: ${archiveFiles.length} files; integrity ${archive.integrity}`);
} finally { rmSync(temp,{recursive:true,force:true}); }

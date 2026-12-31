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
const expected = [
  'package.json', 'README.md', 'README.ru.md', 'NOTICE.md', 'SECURITY.md', 'CHANGELOG.md', 'LICENSE',
  'docs/adapters.md', 'docs/architecture.md', 'docs/tools-reference.md', 'docs/security-model.md', 'docs/release-gate.md', 'docs/manifest.md', 'docs/host-setup.md',
  'schemas/project-manifest.v1.json',
  'examples/harbor-project.json', 'examples/arena-project.json', 'examples/large-project.json',
  'examples/node-multiplayer/export-manifest.mjs', 'examples/node-multiplayer/resources.js',
  'examples/godot-style/README.md', 'examples/godot-style/export-manifest.mjs', 'examples/godot-style/resources.gd.example',
  'examples/colyseus-style/README.md', 'examples/colyseus-style/export-manifest.mjs', 'examples/colyseus-style/rooms.js',
  ...['index', 'contracts/index', 'adapters/demo', 'adapters/snapshot', 'project/manifest', 'project/graph', 'mcp/server', 'cli/index', 'context/adaptive', 'context/tokens', 'context/ranking', 'inspector/generate'].flatMap(s => [`dist/${s}.js`, `dist/${s}.d.ts`]),
].sort();

function runNpm(args, cwd = root, json = false) {
  return execFileSync(npm, args, {cwd, encoding:'utf8', shell: process.platform === 'win32',
    stdio: json ? ['ignore','pipe','inherit'] : 'inherit', timeout:120000});
}
try {
  runNpm(['run','build']);
  const opts = ['--json','--ignore-scripts'];
  const [preview] = JSON.parse(runNpm(['pack','--dry-run',...opts], root, true));
  const [archive] = JSON.parse(runNpm(['pack',...opts,'--pack-destination',temp], root, true));
  assert.deepEqual(preview.files.map(f=>f.path).sort(), expected);
  assert.deepEqual(archive.files.map(f=>f.path).sort(), expected);
  const tarball = resolve(temp,archive.filename);
  const actual = execFileSync('tar',['-tzf',tarball],{encoding:'utf8'}).trim().split(/\r?\n/).map(s=>s.replace(/^package\//,'')).sort();
  assert.deepEqual(actual,expected);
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
  runNpm(['install','--ignore-scripts','--no-fund','--no-audit',tarball,'@modelcontextprotocol/client@2.6.0'],installed);
  execFileSync(process.execPath,['--test','smoke.test.mjs','manifest.test.mjs'],{cwd:installed,stdio:'inherit',timeout:60000,env:{PATH:process.env.PATH??'',SystemRoot:process.env.SystemRoot??''}});
  console.log(`Verified the exact installable archive: ${expected.length} files; integrity ${archive.integrity}`);
} finally { rmSync(temp,{recursive:true,force:true}); }

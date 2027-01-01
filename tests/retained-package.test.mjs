import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseRetentionArgs, prepareRetention, retainVerifiedPackage } from '../scripts/retained-package.mjs';

const sha = (algorithm, bytes, encoding) => createHash(algorithm).update(bytes).digest(encoding);
function fixture(t) {
  const temp = mkdtempSync(join(tmpdir(), 'simcontext-retention-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, 'checkout'); mkdirSync(root);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q'); writeFileSync(join(root, 'README.md'), 'fixture');
  git('add', 'README.md'); git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Fixture');
  const target = join(temp, 'verified');
  const archivePath = join(temp, 'test.tgz'), bytes = Buffer.from('exact archive bytes');
  writeFileSync(archivePath, bytes);
  const info = { name: 'simcontext', version: '0.15.0' };
  const archive = { ...info, size: bytes.length, integrity: 'sha512-' + sha('sha512', bytes, 'base64') };
  return { root, target, archivePath, bytes, info, archive, git };
}
// Unit-test the retention primitive without inheriting the surrounding workflow SHA.
function localFixture(t) {
  const old = process.env.GITHUB_ACTIONS;
  delete process.env.GITHUB_ACTIONS;
  t.after(() => { if (old === undefined) delete process.env.GITHUB_ACTIONS; else process.env.GITHUB_ACTIONS = old; });
  return fixture(t);
}
test('retention is explicit; exact bytes, commit, tree and digest survive read-back', t => {
  const f = localFixture(t);
  assert.equal(parseRetentionArgs([]), null);
  assert.throws(() => parseRetentionArgs(['--retain-tested-package']), /Usage/);
  assert.equal(prepareRetention(f.root, null), null);
  const prepared = prepareRetention(f.root, f.target);
  const result = retainVerifiedPackage(f.root, prepared, f.archivePath, f.info, f.archive, 2);
  assert.equal(result.sourceCommit, f.git('rev-parse', 'HEAD'));
  assert.equal(result.sourceTree, f.git('rev-parse', 'HEAD^{tree}'));
  assert.equal(result.sha256, sha('sha256', f.bytes, 'hex'));
  assert.deepEqual(readFileSync(join(f.target, 'simcontext.tgz')), f.bytes);
  assert.deepEqual(JSON.parse(readFileSync(join(f.target, 'verification.json'))), result);
  assert.throws(() => prepareRetention(f.root, f.target), /already exists/);
});
test('refuses dirty input, existing build output, checkout-contained targets and bad integrity', t => {
  const f = localFixture(t);
  assert.throws(() => prepareRetention(f.root, join(f.root, 'out')), /outside/);
  writeFileSync(join(f.root, 'README.md'), 'changed');
  assert.throws(() => prepareRetention(f.root, f.target), /clean Git/);
  f.git('checkout', '--', 'README.md');
  mkdirSync(join(f.root, 'dist'));
  assert.throws(() => prepareRetention(f.root, f.target), /fresh checkout/);
  rmSync(join(f.root, 'dist'), { recursive: true });
  const prepared = prepareRetention(f.root, f.target);
  assert.throws(() => retainVerifiedPackage(f.root, prepared, f.archivePath, f.info, { ...f.archive, integrity: 'bad' }, 2), /integrity/);
  assert.equal(existsSync(f.target), false);
  writeFileSync(join(f.root, 'README.md'), 'second commit');
  f.git('add', 'README.md'); f.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Second');
  assert.throws(() => retainVerifiedPackage(f.root, prepared, f.archivePath, f.info, f.archive, 2), /revision changed/);
  assert.equal(existsSync(f.target), false);
});

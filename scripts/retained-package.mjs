// Developer-only proof of exactly the npm archive that passed package smoke tests.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

const git = (root, args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', timeout: 10000 }).trim();
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const integrity = bytes => 'sha512-' + createHash('sha512').update(bytes).digest('base64');

export function parseRetentionArgs(args) {
  if (args.length === 0) return null;
  assert.ok(args.length === 2 && args[0] === '--retain-tested-package' && args[1].trim(),
    'Usage: npm run test:package -- [--retain-tested-package NEW_DIRECTORY]');
  return resolve(args[1]);
}

function assertNewDestination(root, destination) {
  const parent = realpathSync.native(dirname(destination));
  const target = join(parent, basename(destination));
  const inside = relative(realpathSync.native(root), target);
  assert.ok(inside && (inside === '..' || inside.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) || isAbsolute(inside)),
    'Retained package destination must be outside the checkout.');
  // lstat sees dangling symlinks too.
  try { lstatSync(target); assert.fail('Retained package destination already exists.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  return target;
}

function sourceIdentity(root) {
  // Native realpath expands Windows 8.3 aliases (e.g. RUNNER~1).
  // Compare canonical directory identity, not Git's presentation spelling.
  assert.equal(relative(realpathSync.native(git(root, ['rev-parse', '--show-toplevel'])), realpathSync.native(root)), '', 'Expected the repository root.');
  assert.equal(git(root, ['status', '--porcelain=v1', '--untracked-files=all']), '', 'Retention requires a clean Git checkout.');
  const sourceCommit = git(root, ['rev-parse', 'HEAD']);
  const sourceTree = git(root, ['rev-parse', 'HEAD^{tree}']);
  if (process.env.GITHUB_ACTIONS === 'true') assert.equal(sourceCommit, process.env.GITHUB_SHA, 'Checkout does not match GitHub Actions SHA.');
  return { sourceCommit, sourceTree };
}

export function prepareRetention(root, destination) {
  if (destination === null) return null;
  const target = assertNewDestination(root, destination);
  assert.ok(!existsSync(join(root, 'dist')), 'Retention requires a fresh checkout without a pre-existing dist directory.');
  return { target, ...sourceIdentity(root) };
}

export function retainVerifiedPackage(root, prepared, tarball, packageInfo, archive, fileCount) {
  if (!prepared) return null;
  const target = assertNewDestination(root, prepared.target);
  const identity = sourceIdentity(root);
  assert.deepEqual(identity, { sourceCommit: prepared.sourceCommit, sourceTree: prepared.sourceTree }, 'Source revision changed during verification.');
  const bytes = readFileSync(tarball);
  assert.ok(bytes.length > 0, 'Package archive is empty.');
  assert.equal(bytes.length, archive.size, 'Package size differs from npm pack output.');
  assert.equal(integrity(bytes), archive.integrity, 'Package integrity differs from npm pack output.');
  assert.equal(archive.name, packageInfo.name, 'Package name differs.');
  assert.equal(archive.version, packageInfo.version, 'Package version differs.');
  const manifest = {
    formatVersion: 1, ...identity, packageName: packageInfo.name, packageVersion: packageInfo.version,
    archive: 'simcontext.tgz', sizeBytes: bytes.length, sha256: sha256(bytes), integrity: archive.integrity, fileCount,
  };
  // The destination is created only after all verification passed. Never overwrite.
  mkdirSync(target);
  const archivePath = join(target, manifest.archive), manifestPath = join(target, 'verification.json');
  let wroteArchive = false, wroteManifest = false;
  try {
    writeFileSync(archivePath, bytes, { flag: 'wx' }); wroteArchive = true;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' }); wroteManifest = true;
    assert.deepEqual(readFileSync(archivePath), bytes, 'Retained archive read-back mismatch.');
    assert.deepEqual(JSON.parse(readFileSync(manifestPath, 'utf8')), manifest, 'Retained manifest read-back mismatch.');
  } catch (error) {
    // Only remove the exact files we just created, and never recursively delete.
    if (wroteArchive) rmSync(archivePath, { force: true });
    if (wroteManifest) rmSync(manifestPath, { force: true });
    throw error;
  }
  return manifest;
}

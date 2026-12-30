import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DemoAdapter, Inputs, Outputs, TOOL_NAMES, CONTRACT_VERSION } from '../dist/index.js';
const adapter = new DemoAdapter();
const invoke = (name, input) => adapter.invoke(name, Inputs[name].parse(input), new AbortController().signal);
test('all seven capability names and demo contract are explicit', async () => {
  assert.deepEqual([...adapter.capabilities], [...TOOL_NAMES]);
  const project = await invoke('get_project_info', {});
  assert.equal(project.source, 'synthetic-demo');
  assert.equal(project.example, true);
  assert.match(project.snapshotId,/^sha256:[a-f0-9]{64}$/);
  assert.equal(project.contractVersion, CONTRACT_VERSION);
  assert.equal(project.data.resources.length, 3);
  for (const resource of project.data.resources) assert.ok(Outputs.inspect_resource.safeParse(await invoke('inspect_resource', { resourceId: resource.id })).success);
});
test('docs search is language-aware, bounded, case-insensitive', async () => {
  const en = await invoke('search_sdk_docs', { query: 'DEMO', limit: 1 });
  assert.equal(en.data.matches.length, 1);
  assert.equal(en.data.matches[0].language, 'en');
  const ru = await invoke('search_sdk_docs', { query: 'ДЕМО', language: 'ru' });
  assert.ok(ru.data.matches.length > 0);
  assert.ok(ru.data.matches.every(d => d.language === 'ru'));
  const absent = await invoke('search_sdk_docs', { query: 'missing synthetic term' });
  assert.deepEqual(absent.data.matches, []);
});
test('resource lookup rejects unknown IDs and path-shaped arguments', async () => {
  await assert.rejects(() => invoke('inspect_resource', {resourceId:'does-not-exist'}), {code:'not_available'});
  for (const path of ['../etc', '/etc/passwd', 'C:\\secret', '.env'])
    assert.equal(Inputs.inspect_resource.safeParse({resourceId:path}).success, false);
});
test('valid example and invalid hypothetical config are read-only and precise', async () => {
  assert.equal((await invoke('validate_project_config', {})).data.valid, true);
  const config = { name:'', tickRate:0, maxPlayers:1.5, resources:['demo-ui','unknown','unknown'] };
  const before = JSON.stringify(config);
  const result = await invoke('validate_project_config', { config });
  assert.equal(result.data.valid, false);
  assert.deepEqual(result.data.issues.map(x=>x.code), ['NAME_REQUIRED','TICK_RANGE','PLAYERS_RANGE','DUPLICATE_RESOURCE','UNKNOWN_RESOURCE','MISSING_DEPENDENCY']);
  assert.equal(JSON.stringify(config), before);
  assert.equal(JSON.stringify(result).includes('unknown'), false, 'do not echo resource IDs');
});
test('status and diagnostics never claim live service availability', async () => {
  assert.equal((await invoke('get_dev_status',{})).data.live, false);
  const d = await invoke('get_diagnostics', {level:'warning',limit:1});
  assert.equal(d.data.live, false);
  assert.equal(d.data.entries.length,1);
  assert.equal(d.data.entries[0].level,'warning');
  assert.deepEqual((await invoke('get_diagnostics',{level:'error'})).data.entries,[]);
});
test('strict schemas reject unknown fields and excessive inputs', () => {
  assert.equal(Inputs.get_project_info.safeParse({ root: '/tmp' }).success, false);
  assert.equal(Inputs.search_sdk_docs.safeParse({query:'x'.repeat(129)}).success, false);
  assert.equal(Inputs.search_sdk_docs.safeParse({query:'x',limit:11}).success, false);
  assert.equal(Inputs.get_diagnostics.safeParse({limit:21}).success, false);
  assert.equal(Inputs.validate_project_config.safeParse({config:{apiKey:'synthetic-secret'}}).success, false);
});
test('aborted invocation returns explicit timeout', async () => {
  const ctrl = new AbortController(); ctrl.abort();
  await assert.rejects(() => adapter.invoke('get_project_info', {}, ctrl.signal), {code:'timeout'});
});

// Required native gates use the same authored test files as the optional local package check.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

export function probeGodot(){
  const binary=process.env.GODOT_BIN||'godot';
  const result=spawnSync(binary,['--version'],{encoding:'utf8',timeout:10000,maxBuffer:256*1024});
  const version=result.stdout?.trim();
  if(result.error||result.status!==0||!version||!/^4\./.test(version))return null;
  return version;
}
export function requireGodot(){
  const version=probeGodot();
  assert.ok(version,'A working Godot 4 executable is required; set GODOT_BIN to a trusted local binary.');
  const expected=process.env.SIMCONTEXT_GODOT_EXPECTED_VERSION;
  if(expected)assert.equal(version,expected,'Godot engine version does not match the required pin.');
  console.log('Required native Godot version:',version);
  return version;
}
export function runNativeTests(cwd,files,minimum){
  requireGodot();
  const result=spawnSync(process.execPath,['--test','--test-reporter=tap',...files],{
    cwd,encoding:'utf8',timeout:120000,maxBuffer:2*1024*1024,env:process.env,
  });
  if(result.stdout)process.stdout.write(result.stdout);
  if(result.stderr)process.stderr.write(result.stderr);
  assert.equal(result.error,undefined,'Native test process did not complete.');
  assert.equal(result.status,0,'Native test process failed.');
  verifyNativeTap(result.stdout,minimum);
}
export function verifyNativeTap(stdout,minimum){
  // Fail even if Node reports success for an empty or skipped native suite.
  const summary=(field)=>{
    const matches=[...stdout.matchAll(new RegExp('^# '+field+' (\\d+)\\r?$','gm'))];
    assert.equal(matches.length,1,'Missing or ambiguous TAP summary: '+field);
    return Number(matches[0][1]);
  };
  const total=summary('tests'),passed=summary('pass');
  assert.ok(total>=minimum,'Expected native tests did not run.');
  assert.equal(passed,total,'Not every native test passed.');
  for(const field of ['fail','cancelled','skipped','todo'])assert.equal(summary(field),0,'Native test gate does not allow '+field+' tests.');
}
export function runInstalledNativeTests(root,installed){
  const nativeTest=readFileSync(join(root,'tests','godot-reviewed-native.test.mjs'),'utf8')
    .replace("from '../dist/index.js'","from 'simcontext'")
    .replace("new URL('../dist/cli/index.js',import.meta.url)","new URL('./node_modules/simcontext/dist/cli/index.js',import.meta.url)")
    .replace("new URL('../examples/godot-native/',import.meta.url)","new URL('./node_modules/simcontext/examples/godot-native/',import.meta.url)")
    .replace("new URL('../examples/context-evaluation/godot-native-context.json',import.meta.url)","new URL('./node_modules/simcontext/examples/context-evaluation/godot-native-context.json',import.meta.url)");
  assert.ok(!nativeTest.includes("from '../dist/index.js'") && nativeTest.includes("from 'simcontext'"),'Installed native test must use the installed package.');
  writeFileSync(join(installed,'godot-reviewed-native.test.mjs'),nativeTest);
  runNativeTests(installed,['godot-reviewed-native.test.mjs'],4);
  console.log('Verified installed native Godot exporter; no skipped tests.');
}

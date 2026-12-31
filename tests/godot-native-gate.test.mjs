import assert from 'node:assert/strict';
import {test} from 'node:test';
import {verifyNativeTap} from '../scripts/godot-native-gate.mjs';

const summary=(tests,pass,{fail=0,cancelled=0,skipped=0,todo=0}={})=>
  `TAP version 13\n1..${tests}\n# tests ${tests}\n# pass ${pass}\n# fail ${fail}\n# cancelled ${cancelled}\n# skipped ${skipped}\n# todo ${todo}\n`;
test('required native TAP gate refuses empty, skipped, missing and ambiguous summaries',()=>{
  assert.doesNotThrow(()=>verifyNativeTap(summary(3,3),3));
  assert.doesNotThrow(()=>verifyNativeTap(summary(3,3).replaceAll('\n','\r\n'),3));
  assert.throws(()=>verifyNativeTap(summary(0,0),3),/did not run/);
  assert.throws(()=>verifyNativeTap(summary(2,2),3),/did not run/);
  assert.throws(()=>verifyNativeTap(summary(3,2,{skipped:1}),3),/Not every/);
  assert.throws(()=>verifyNativeTap(summary(3,3,{todo:1}),3),/todo/);
  assert.throws(()=>verifyNativeTap(summary(3,3).replace('# skipped 0\n',''),3),/Missing or ambiguous/);
  assert.throws(()=>verifyNativeTap(summary(3,3)+'# tests 3\n',3),/Missing or ambiguous/);
});

// Focused, required native integration target. No registry publication, no full redundant Node suite.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {requireGodot,runNativeTests,runInstalledNativeTests} from './godot-native-gate.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const mode=process.argv[2];
assert.ok(process.argv.length===3&&['--source','--package'].includes(mode),'Choose exactly --source or --package.');
requireGodot(); // Refuse before native tests or packing/installing if the engine is absent or wrong.
if(mode==='--source'){
  runNativeTests(root,['tests/godot-native.test.mjs','tests/godot-reviewed-native.test.mjs'],5);
}else{
  const temp=mkdtempSync(join(tmpdir(),'simcontext-native-package-'));
  const npm=process.platform==='win32'?'npm.cmd':'npm';
  const runNpm=(args,cwd,json=false)=>execFileSync(npm,args,{cwd,encoding:'utf8',shell:process.platform==='win32',
    stdio:json?['ignore','pipe','inherit']:'inherit',timeout:120000});
  try{
    const [archive]=JSON.parse(runNpm(['pack','--json','--ignore-scripts','--pack-destination',temp],root,true));
    const tarball=resolve(temp,archive.filename);
    const installed=join(temp,'consumer');mkdirSync(installed);
    writeFileSync(join(installed,'package.json'),JSON.stringify({name:'simcontext-native-install-test',version:'0.0.0',private:true,type:'module'}));
    runNpm(['install','--ignore-scripts','--no-fund','--no-audit','--no-package-lock',tarball],installed);
    assert.ok(existsSync(join(installed,'node_modules/simcontext/examples/godot-native/export_reviewed_context.gd')),'Installed native worker missing.');
    assert.ok(!existsSync(join(installed,'node_modules/typescript')),'Native runtime must not need the optional TypeScript parser.');
    runInstalledNativeTests(root,installed);
    console.log('Required native install verification archive integrity:',archive.integrity);
  }finally{rmSync(temp,{recursive:true,force:true});}
}

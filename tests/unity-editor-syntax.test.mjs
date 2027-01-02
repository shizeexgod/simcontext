// Syntax contract only. Never describe this as Unity compilation.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url);
const example=new URL('../examples/unity-editor/',import.meta.url);
test('bundled Editor candidate parses with the pinned C# grammar, not a Unity compiler',async()=>{
  const module=(await import('@vscode/tree-sitter-wasm')).default;
  const grammar=readFileSync(require.resolve('@vscode/tree-sitter-wasm/wasm/tree-sitter-c-sharp.wasm'));
  assert.equal(createHash('sha256').update(grammar).digest('hex'),'d12d85996c25957b4c1b71e26db2d7cc8a294997b60642e9c2a3b031b2c66dd3');
  await module.Parser.init({locateFile:()=>require.resolve('@vscode/tree-sitter-wasm/wasm/tree-sitter.wasm')});
  const language=await module.Language.load(new Uint8Array(grammar));
  const parser=new module.Parser();parser.setLanguage(language);
  try{for(const file of ['com.flov.simcontext/Editor/SimContextCaptureWindow.cs','native-acceptance/AcceptanceNode.cs','native-acceptance/AcceptanceBatch.cs','native-acceptance/SceneAcceptanceBatch.cs','native-acceptance/SceneAcceptanceComponent.cs']){
    const text=readFileSync(new URL(file,example),'utf8');
    const tree=parser.parse(text);
    try{assert.ok(tree);assert.equal(tree.rootNode.hasError,false,file+': '+tree.rootNode.toString());}finally{tree?.delete();}
  }}finally{parser.delete();}
});

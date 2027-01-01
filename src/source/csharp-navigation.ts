// Optional C# syntax frontend. It never resolves projects, compiles, or runs C#.
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import type * as TreeSitter from '@vscode/tree-sitter-wasm';
import {SourceDeclarationSymbol} from '../contracts/index.js';

export const CSHARP_PARSER_VERSION='csharp-wasm-0.3.1' as const;
const PACKAGE_VERSION='0.3.1';
const GRAMMAR_SHA256='d12d85996c25957b4c1b71e26db2d7cc8a294997b60642e9c2a3b031b2c66dd3';
const req=createRequire(import.meta.url);
type SymbolEntry=ReturnType<typeof SourceDeclarationSymbol.parse>;
export class CSharpParserUnavailableError extends Error{
  constructor(){super('C# source indexing requires optional @vscode/tree-sitter-wasm 0.3.1. Install it explicitly alongside SimContext.');}
}
export async function createCSharpParser(){
  try{
    const meta=req('@vscode/tree-sitter-wasm/package.json') as {version:string};
    if(meta.version!==PACKAGE_VERSION)throw new Error('Unexpected parser package version.');
    const grammar=readFileSync(req.resolve('@vscode/tree-sitter-wasm/wasm/tree-sitter-c-sharp.wasm'));
    if(createHash('sha256').update(grammar).digest('hex')!==GRAMMAR_SHA256)throw new Error('Unexpected C# grammar digest.');
    const module=(await import('@vscode/tree-sitter-wasm')).default as unknown as typeof TreeSitter;
    await module.Parser.init({locateFile:()=>req.resolve('@vscode/tree-sitter-wasm/wasm/tree-sitter.wasm')});
    const language=await module.Language.load(new Uint8Array(grammar));
    const parser=new module.Parser();try{parser.setLanguage(language);}catch(error){parser.delete();throw error;}
    return parser;
  }catch{throw new CSharpParserUnavailableError();}
}
/** Only named declarations in namespaces and type bodies; no method/local syntax traversal. */
export function readCSharpDeclarations(parser:TreeSitter.Parser,content:Buffer,remaining:number,captureDeadline=Date.now()+15000):SymbolEntry[]{
  const source=new TextDecoder('utf-8',{fatal:true}).decode(content),deadline=Math.min(Date.now()+5000,captureDeadline);
  if(Date.now()>=deadline)throw new Error('Reviewed C# capture deadline exceeded.');
  const tree=parser.parse(source,null,{progressCallback:()=>Date.now()>deadline});
  if(!tree)throw new Error('C# syntax parsing incomplete.');
  try{
    if(tree.rootNode.hasError)throw new Error('Reviewed C# file has parser diagnostics.');
    const entries:SymbolEntry[]=[];
    const named=(node:TreeSitter.Node)=>node.namedChildren.filter((n):n is TreeSitter.Node=>n!==null);
    const ident=(node:TreeSitter.Node)=>node.childForFieldName('name')?.text.replace(/^@/,'');
    const publicModifier=(node:TreeSitter.Node)=>named(node).some(n=>n.type==='modifier'&&n.text==='public');
    const add=(node:TreeSitter.Node,name:string|undefined,kind:SymbolEntry['kind'],container:string|null,exported:boolean)=>{
      if(!name)throw new Error('A reviewed C# declaration has no supported identifier.');
      if(entries.length>=64||entries.length>=remaining)throw new Error('Selected declaration limit exceeded.');
      const startLine=node.startPosition.row+1,endLine=Math.max(startLine,node.endPosition.row+(node.endPosition.column===0?0:1));
      entries.push(SourceDeclarationSymbol.parse({name,kind,container,exported,startLine,endLine}));
    };
    const typeKinds=new Map<string,SymbolEntry['kind']>([['class_declaration','class'],['struct_declaration','struct'],['interface_declaration','interface'],['record_declaration','record'],['enum_declaration','enum'],['delegate_declaration','delegate']]);
    const memberKinds=new Map<string,SymbolEntry['kind']>([['method_declaration','method'],['constructor_declaration','constructor'],['property_declaration','property']]);
    function visit(node:TreeSitter.Node,container:string|null,depth:number){
      if(depth>32)throw new Error('Reviewed C# nesting limit exceeded.');
      if(['preproc_nullable','preproc_region','preproc_endregion','preproc_pragma','preproc_line','preproc_define','preproc_undef'].includes(node.type))return;
      if(node.type.startsWith('preproc_'))throw new Error('Conditional or unsupported declaration syntax must be reviewed separately.');
      if(node.type==='compilation_unit'||node.type==='declaration_list'){
        for(const child of named(node))visit(child,container,depth+1);return;
      }
      if(node.type==='namespace_declaration'){
        const body=node.childForFieldName('body');if(body)visit(body,container,depth+1);return;
      }
      if(node.type==='file_scoped_namespace_declaration')return;
      const type=typeKinds.get(node.type);
      if(type){
        const name=ident(node);add(node,name,type,container,publicModifier(node));
        const body=node.childForFieldName('body');
        if(body&&node.type!=='enum_declaration')visit(body,name!,depth+1);
        return;
      }
      if(!container)return;
      const member=memberKinds.get(node.type);
      if(member){add(node,ident(node),member,container,publicModifier(node));return;}
      if(node.type==='field_declaration'){
        const declaration=named(node).find(n=>n.type==='variable_declaration');
        if(declaration)for(const d of named(declaration).filter(n=>n.type==='variable_declarator'))
          add(d,ident(d),'field',container,publicModifier(node));
      }
    }
    visit(tree.rootNode,null,0);
    return entries;
  }finally{tree.delete();}
}

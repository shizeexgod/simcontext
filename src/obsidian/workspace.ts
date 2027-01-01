import {mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {parseWorkspaceBundle} from '../project/workspace-bundle.js';
import {createWorkspaceInspectorModel} from '../project/workspace.js';
import {ObsidianDestinationError} from './export.js';

const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
// Explicit prefixes avoid Windows reserved device names and namespaces keep
// equal resource IDs from different modules distinct.
const modulePath=(id:string)=>'modules/m-'+id;
const resourcePath=(id:string)=>{
  const [moduleId,resourceId]=id.split('/') as [string,string];
  return modulePath(moduleId)+'/r-'+resourceId;
};
const link=(id:string)=>'[['+resourcePath(id)+'|'+id+']]';
const safeJson=(value:unknown)=>JSON.stringify(value,null,2).replace(/[`<>&]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
const list=(ids:readonly string[])=>ids.length?ids.map(id=>'- '+link(id)).join('\n'):'_None._';

/** Build a new standalone Obsidian vault from a reviewed portable workspace.
 * No live project reads, config, descriptions, raw code or automatic vault edits. */
export function exportWorkspaceObsidianVault(bytes:Uint8Array,outDirectory:string){
  const bundle=parseWorkspaceBundle(bytes),model=createWorkspaceInspectorModel(bundle.plan,bundle.selections,bundle.navigation);
  if(!model.report.valid)throw new Error('Workspace vault export requires a valid reviewed graph.');
  const {report,nodes,sourceNavigation}=model;
  const outDir=resolve(outDirectory);
  const notes=new Map<string,string>();
  const fileNodes:object[]=[],groups:object[]=[];
  const nodeIds=new Map(nodes.map((node,i)=>[node.id,'resource-'+i]));
  const edgeRows:{from:string;to:string}[]=[];
  const indexedFiles=sourceNavigation?.files??[];
  const indexedResources=new Set(indexedFiles.map(file=>file.moduleId+'/'+file.resourceId));
  for(const [mi,module] of report.modules.entries()){
    const moduleNodes=nodes.filter(r=>r.moduleId===module.id);
    const binding=sourceNavigation?.bindings.find(b=>b.moduleId===module.id);
    notes.set(modulePath(module.id)+'/Module.md',[
      '# Module '+module.id,'','Reviewed snapshot: `'+module.snapshotId+'`',
      'Source index: '+(binding?'`'+binding.indexId+'`':'not selected'),
      '', '## Selected resources','',list(moduleNodes.map(n=>n.id)),'',
    ].join('\n'));
    const x=mi*620,y=-40,height=100+Math.ceil(moduleNodes.length/2)*160;
    groups.push({id:'module-'+mi,type:'group',label:module.id,x,y,width:590,height});
    for(const [i,n] of moduleNodes.entries()){
      const files=indexedFiles.filter(f=>f.moduleId===n.moduleId&&f.resourceId===n.resourceId).sort((a,b)=>compare(a.id,b.id));
      const symbols=files.flatMap(f=>f.symbols.map(s=>({path:f.path,language:f.language,name:s.name,kind:s.kind,container:s.container,startLine:s.startLine,endLine:s.endLine})));
      const sample=symbols.slice(0,32);
      const consumers=nodes.filter(other=>other.dependencies.includes(n.id)).map(other=>other.id);
      notes.set(resourcePath(n.id)+'.md',[
        '# '+n.id,'','Kind: `'+n.kind+'`','Reviewed snapshot only. Verify source before edits.',
        '', '## Depends on','',list(n.dependencies),
        '', '## Direct consumers (see backlinks)','',consumers.length?consumers.map(id=>'- `'+id+'`').join('\n'):'_None._',
        '', '## Static declarations','',
        files.length?'Showing '+sample.length+' of '+symbols.length+' reviewed declarations in '+files.length+' selected files.':
          'No reviewed source index for this resource.',
        ...(sample.length?['','```json',safeJson(sample),'```']:[]),'',
      ].join('\n'));
      fileNodes.push({id:nodeIds.get(n.id),type:'file',file:resourcePath(n.id)+'.md',
        x:x+25+(i%2)*275,y:y+65+Math.floor(i/2)*160,width:250,height:120});
      for(const dep of n.dependencies)edgeRows.push({from:n.id,to:dep});
    }
  }
  const canvas={nodes:[...groups,...fileNodes],edges:edgeRows.map((e,i)=>({id:'edge-'+i,fromNode:nodeIds.get(e.from),fromSide:'right',
    toNode:nodeIds.get(e.to),toSide:'left',label:e.from.split('/')[0]===e.to.split('/')[0]?'depends on':'cross-module dependency'}))};
  notes.set('Workspace.md',[
    '# Workspace '+report.workspace.id,'','Static reviewed workspace; not live-synchronized.','',
    'Bundle: `'+bundle.bundleId+'`','Plan: `'+report.workspacePlanId+'`',
    'Selected resources: '+nodes.length+' · reviewed index coverage: '+indexedResources.size+'/'+nodes.length,
    'Dependencies: '+edgeRows.length+' · cross-module: '+report.declaredInterModuleLinks,
    '', '## Modules','',report.modules.map(m=>'- [['+modulePath(m.id)+'/Module|'+m.id+']]').join('\n'),
    '', 'Open [[Workspace.canvas|workspace canvas]] or Graph view. Links go from consumers to prerequisites.','',
  ].join('\n'));
  notes.set('Workspace.canvas',JSON.stringify(canvas,null,2)+'\n');
  // Do not adopt or modify a pre-existing directory (even an empty one).
  // Build the entire bounded projection before creating any files.
  try{mkdirSync(outDir);}catch(error){if((error as NodeJS.ErrnoException).code==='EEXIST')throw new ObsidianDestinationError();throw error;}
  mkdirSync(join(outDir,'modules'));
  for(const module of report.modules)mkdirSync(join(outDir,modulePath(module.id)));
  for(const [file,content] of notes)writeFileSync(join(outDir,file),content,{encoding:'utf8',flag:'wx'});
  return {bundleId:bundle.bundleId,verifiedLive:false as const,files:notes.size,resources:nodes.length,
    modules:report.modules.length,dependencies:edgeRows.length,indexedResources:indexedResources.size};
}

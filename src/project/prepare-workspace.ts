import {lstatSync,mkdirSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {z} from 'zod';
import {ResourceId} from '../contracts/index.js';
import {captureSourceInventory,parseSourceInventoryJson,type SourceInventory} from '../source/inventory.js';
import {captureSourceNavigation,type SourceNavigationIndex} from '../source/navigation.js';
import {MAX_MANIFEST_BYTES} from './manifest.js';
import {parseWorkspaceBundle,serializeWorkspaceBundle} from './workspace-bundle.js';
import {createGuardedWorkspaceContext} from './workspace-freshness.js';
import {checkWorkspacePlan,type WorkspaceSelection,type WorkspaceNavigationSelection} from './workspace.js';

export interface WorkspacePreparationSelection extends WorkspaceSelection {
  root:string;
  sourceFiles:unknown;
  navigationFileIds?:readonly string[];
}
const FileIds=z.array(ResourceId).min(1).max(64).refine(ids=>new Set(ids).size===ids.length,'Choose distinct reviewed navigation file IDs.');
const owns=(root:string,path:string)=>{
  const local=relative(root,path);
  return local===''||!isAbsolute(local)&&local!=='..'&&!local.startsWith('..'+sep);
};
const choices=(inventory:SourceInventory)=>({sourceFilesVersion:1 as const,project:inventory.project,
  snapshotId:inventory.snapshotId,files:inventory.files.map(({id,resourceId,path})=>({id,resourceId,path}))});

/** Prepare a complete guarded workspace with only explicit reviewed selections.
 * No project discovery, engine launch, source writes, live/atomic claim or
 * automatic host configuration. A new directory is created only after all
 * selected bytes, optional declaration subsets and the composed graph pass. */
export async function prepareWorkspaceContext(plan:unknown,selections:readonly WorkspacePreparationSelection[],outputDirectory:string){
  const initial=parseWorkspaceBundle(Buffer.from(serializeWorkspaceBundle(plan,selections),'utf8'));
  if(!checkWorkspacePlan(initial.plan,initial.selections).valid)throw new Error('Resolve the reviewed workspace graph before preparation.');
  const destination=resolve(outputDirectory);
  if(realpathSync.native(dirname(destination))!==dirname(destination))throw new Error('Choose a new canonical output directory.');
  try{lstatSync(destination);throw new Error('Choose a new output directory.');}
  catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  // Clone and bind all caller-provided metadata before asynchronous source reads.
  const owned=initial.selections.map(({moduleId,snapshot})=>{
    const input=selections.find(s=>s.moduleId===moduleId)!;
    const root=resolve(input.root);
    if(realpathSync.native(root)!==root||!lstatSync(root).isDirectory()||owns(root,destination))
      throw new Error('Choose canonical project roots and output outside every selected root.');
    const raw=Buffer.from(JSON.stringify(input.sourceFiles),'utf8');
    if(raw.length>MAX_MANIFEST_BYTES)throw new Error('Reviewed source selection exceeds its byte limit.');
    const selected=parseSourceInventoryJson(raw);
    const navigationFileIds=input.navigationFileIds===undefined?undefined:FileIds.parse(input.navigationFileIds);
    return {moduleId,snapshot,root,selected,navigationFileIds};
  });
  const modules:{moduleId:string;inventory:SourceInventory;root:string;snapshot:WorkspaceSelection['snapshot'];
    navigation?:{inventory:SourceInventory;index:SourceNavigationIndex}}[]=[];
  const navigation:WorkspaceNavigationSelection[]=[];
  for(const m of owned){
    const inventory=await captureSourceInventory(m.snapshot,m.root,m.selected);
    if(!inventory.complete||new Set(inventory.files.map(f=>f.resourceId)).size!==m.snapshot.manifest.resources.length)
      throw new Error('Complete reviewed file coverage is required for every workspace module.');
    let indexed:undefined|{inventory:SourceInventory;index:SourceNavigationIndex};
    if(m.navigationFileIds){
      const ids=new Set(m.navigationFileIds),selection=choices(inventory);
      const files=selection.files.filter(f=>ids.has(f.id));
      if(files.length!==ids.size)throw new Error('Navigation IDs must belong to the explicit reviewed file selection.');
      const indexInventory=await captureSourceInventory(m.snapshot,m.root,{...selection,files});
      const index=await captureSourceNavigation(m.snapshot,m.root,indexInventory);
      indexed={inventory:indexInventory,index};navigation.push({moduleId:m.moduleId,...indexed});
    }
    modules.push({moduleId:m.moduleId,inventory,root:m.root,snapshot:m.snapshot,...(indexed?{navigation:indexed}:{})});
  }
  const bundle=serializeWorkspaceBundle(initial.plan,initial.selections,navigation);
  // Recheck all module inventories against the final bundle, including exact
  // navigation subsets. This detects drift rather than silently combining it.
  const {report:freshness}=await createGuardedWorkspaceContext(Buffer.from(bundle,'utf8'),modules);
  const prepared={schema:'simcontext-workspace-preparation/v1' as const,evidence:'reviewed-graph-and-selected-byte-checks' as const,
    verifiedLive:false as const,verifiedEngine:false as const,atomicWorkspaceCheck:false as const,
    bundleId:freshness.bundleId,workspacePlanId:freshness.workspacePlanId,
    checkedFiles:freshness.coverage.checkedFiles,coveredResources:freshness.coverage.coveredResources,
    modules:modules.map(m=>({moduleId:m.moduleId,snapshotId:m.snapshot.snapshotId,inventoryId:m.inventory.inventoryId,
      inventoryFile:'module-'+m.moduleId+'.inventory.json',sourceFilesFile:'module-'+m.moduleId+'.source-files.json',
      indexedFiles:m.navigation?.index.files.length??0,
      indexedDeclarations:m.navigation?.index.files.reduce((n,f)=>n+f.symbols.length,0)??0,
      ...(m.navigation?{navigationInventoryFile:'module-'+m.moduleId+'.navigation-inventory.json',
        navigationIndexFile:'module-'+m.moduleId+'.navigation-index.json',indexId:m.navigation.index.indexId}: {})})),
    bundleFile:'workspace.bundle.json'};
  const outputs=new Map<string,string>([['workspace.bundle.json',bundle]]);
  const add=(name:string,data:unknown)=>outputs.set(name,JSON.stringify(data,null,2)+'\n');
  for(const m of modules){
    const prefix='module-'+m.moduleId;
    add(prefix+'.inventory.json',m.inventory);add(prefix+'.source-files.json',choices(m.inventory));
    if(m.navigation){add(prefix+'.navigation-inventory.json',m.navigation.inventory);add(prefix+'.navigation-index.json',m.navigation.index);}
  }
  add('freshness.json',freshness);add('preparation.json',prepared);
  // No overwrite or adoption of existing directories. A filesystem write
  // failure can leave incomplete new output; no automatic deletion.
  if(realpathSync.native(dirname(destination))!==dirname(destination))throw new Error('Output parent changed.');
  mkdirSync(destination);
  for(const [name,data] of outputs)writeFileSync(join(destination,name),data,{encoding:'utf8',flag:'wx'});
  return prepared;
}

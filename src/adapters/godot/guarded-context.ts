import {lstatSync,realpathSync} from 'node:fs';
import {isAbsolute,join,relative,resolve,sep} from 'node:path';
import {parseManifest,readExplicitJson} from '../../project/manifest.js';
import {inventoryForSnapshot,parseSourceInventoryJson} from '../../source/inventory.js';
import {parseSourceNavigationJson,createSourceNavigationLookup} from '../../source/navigation.js';
import {analyzeImpact} from '../../project/impact.js';
import {checkGuardedManifest,createGuardedManifestContext} from '../guarded.js';
import {GodotExportError} from './native.js';

const exists=(path:string)=>{
  try{lstatSync(path);return true;}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return false;throw error;}
};
const inside=(root:string,path:string)=>{const r=relative(root,path);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep));};
type Options={handoff?:{artifact:unknown;sourceRevision?:string}};

/** Validate only fixed, explicitly chosen kit artifacts and their exact
 * resource-to-file mapping. Neither the preparation report nor a saved host
 * preview is trusted as an authorization or runtime assertion. */
async function loadKit(root:string,directory:string){
  const project=resolve(root),kit=resolve(directory);
  if(realpathSync.native(project)!==project||!lstatSync(project).isDirectory()||
    realpathSync.native(kit)!==kit||!lstatSync(kit).isDirectory()||inside(project,kit)||inside(kit,project))
    throw new GodotExportError('Choose separate canonical Godot project and prepared context directories.');
  const snapshot=parseManifest(await readExplicitJson(join(kit,'manifest.json')));
  const inventory=inventoryForSnapshot(snapshot,parseSourceInventoryJson(await readExplicitJson(join(kit,'inventory.json'))));
  const primary=snapshot.manifest.resources.map(r=>inventory.files.find(f=>f.id===r.id&&f.resourceId===r.id&&f.path!=='project.godot'&&!f.path.endsWith('.uid')));
  if(primary.some(f=>!f)||!inventory.files.some(f=>f.path==='project.godot'))
    throw new GodotExportError('Prepared Godot kit must cover each reviewed resource and project.godot.');
  const selected=primary.map(f=>f!),scripts=selected.filter(f=>/\.(?:gd|cs)$/.test(f.path));
  const allowed=new Map(scripts.map(f=>[f.path+'.uid',f.resourceId]));
  const companions=inventory.files.filter(f=>!selected.includes(f)&&f.path!=='project.godot');
  if(companions.some(f=>allowed.get(f.path)!==f.resourceId))
    throw new GodotExportError('Unexpected reviewed Godot file or unmatched script UID sidecar.');
  const absent=scripts.filter(f=>!companions.some(c=>c.path===f.path+'.uid')).map(f=>({resourceId:f.resourceId,path:f.path+'.uid'}));
  const navInventory=join(kit,'navigation-inventory.json'),navIndex=join(kit,'navigation-index.json');
  const hasInventory=exists(navInventory),hasIndex=exists(navIndex);
  if(hasInventory!==hasIndex)throw new GodotExportError('Select both matching C# navigation artifacts or neither.');
  let navigation:undefined|{inventory:ReturnType<typeof inventoryForSnapshot>;index:unknown};
  if(hasInventory){
    const reviewed=inventoryForSnapshot(snapshot,parseSourceInventoryJson(await readExplicitJson(navInventory)));
    const csharp=scripts.filter(f=>f.path.endsWith('.cs'));
    if(reviewed.files.length!==csharp.length||reviewed.files.some(f=>!csharp.some(s=>s.id===f.id&&s.resourceId===f.resourceId&&
      s.path===f.path&&s.bytes===f.bytes&&s.digest===f.digest)))
      throw new GodotExportError('C# navigation does not match the exact reviewed script subset.');
    const index=parseSourceNavigationJson(await readExplicitJson(navIndex));
    createSourceNavigationLookup(snapshot,reviewed,index);navigation={inventory:reviewed,index};
  }
  return {project,kit,snapshot,inventory,absent,companions,navigation};
}
type Kit=Awaited<ReturnType<typeof loadKit>>;
/** Only check exact neighboring names of selected scripts. This is an
 * observation at startup, not a watcher or a proof of whole-project coverage. */
function appeared(kit:Kit){
  return kit.absent.filter(f=>exists(join(kit.project,...f.path.split('/'))));
}
export async function checkGuardedGodotContext(root:string,directory:string){
  const kit=await loadKit(root,directory),before=appeared(kit);
  const base=await checkGuardedManifest(kit.project,kit.snapshot,kit.inventory);
  const after=appeared(kit),newUids=[...new Map([...before,...after].map(row=>[row.resourceId,row])).values()];
  const review=base.reviewResourceIds===null?null:[...new Set([...base.reviewResourceIds,...newUids.flatMap(row=>
    [row.resourceId,...analyzeImpact(kit.snapshot.manifest.resources,row.resourceId).allAffected])])].sort();
  return {schema:'simcontext-guarded-godot-check/v1' as const,evidence:'prepared-selected-files-and-adjacent-uid-presence' as const,
    ready:base.ready&&newUids.length===0,verifiedLive:false as const,verifiedEngine:false as const,
    snapshotId:kit.snapshot.snapshotId,inventoryId:kit.inventory.inventoryId,
    blockers:[...base.blockers,...(newUids.length?['selected-script-uid-appeared']:[])],
    checkedUidSidecars:kit.companions.length,expectedAbsentUidSidecars:kit.absent.length,
    appearedUidSidecars:newUids,changedFiles:base.changedFiles,reviewResourceIds:review,
    navigationBindingChecked:!!kit.navigation};
}
export async function createGuardedGodotContext(root:string,directory:string,options:Options={}){
  const handoff=options.handoff?structuredClone(options.handoff):undefined;
  const kit=await loadKit(root,directory);
  if(appeared(kit).length)throw new GodotExportError('A selected script UID sidecar appeared. Refresh the reviewed Godot context before starting.');
  const guarded=await createGuardedManifestContext(kit.project,kit.snapshot,kit.inventory,{
    ...(kit.navigation?{sourceNavigation:kit.navigation}:{}),...(handoff?{handoff}:{})});
  if(appeared(kit).length)throw new GodotExportError('A selected script UID sidecar appeared during guarded startup. Refresh the reviewed Godot context.');
  return {adapter:guarded.adapter,report:{...guarded.report,schema:'simcontext-godot-startup-guard/v1' as const,
    evidence:'prepared-selected-files-and-adjacent-uid-presence' as const,checkedUidSidecars:kit.companions.length,
    expectedAbsentUidSidecars:kit.absent.length}};
}

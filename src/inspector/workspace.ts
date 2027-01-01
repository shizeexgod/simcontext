import { createHash } from 'node:crypto';
import type { WorkspaceOutput } from '../contracts/workspace.js';
import { parseWorkspaceBundle } from '../project/workspace-bundle.js';
import {checkWorkspaceFreshness,type WorkspaceFreshnessReport,type WorkspaceFreshnessSelection} from '../project/workspace-freshness.js';
import {checkWorkspaceHandoffScope} from '../project/workspace-handoff.js';
import { compareWorkspaceBundles,type WorkspaceBundleDiff } from '../project/workspace-diff.js';
import { createWorkspaceInspectorModel, type WorkspaceSelection, type WorkspaceNavigationSelection } from '../project/workspace.js';

const STYLES=String.raw`
:root{color-scheme:dark;--bg:#0b1018;--panel:#131b27;--panel2:#192334;--border:#2b374b;--text:#edf3fb;--muted:#a9b9ce;--accent:#72e9ca;--accent-bg:#163b36;--warn:#ffc486;--warn-bg:#403121;--danger:#ffb6ae;--danger-bg:#452d32;--focus:#fff2a6;--line:#7293a9}
:root[data-theme="light"]{color-scheme:light;--bg:#f4f7fa;--panel:#fff;--panel2:#edf2f7;--border:#cdd6e1;--text:#182639;--muted:#4d627b;--accent:#006b55;--accent-bg:#d8f4e9;--warn:#8a4c09;--warn-bg:#fff0d9;--danger:#9a3026;--danger-bg:#fde9e7;--focus:#174fa0;--line:#768da2}
*{box-sizing:border-box} body{margin:0;background:var(--bg);color:var(--text);font:14px/1.55 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
button,input,select{font:inherit;color:inherit}button{cursor:pointer}button:focus-visible,input:focus-visible,select:focus-visible,[tabindex]:focus-visible{outline:2px solid var(--focus);outline-offset:3px}
.shell{max-width:1500px;margin:auto;padding:28px clamp(16px,3vw,40px) 56px}
.header{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:26px}.eyebrow{font-size:11px;font-weight:750;letter-spacing:.14em;text-transform:uppercase;color:var(--accent);margin:0 0 4px}.header h1{font-size:clamp(24px,3vw,34px);line-height:1.15;margin:0;overflow-wrap:anywhere}.muted{color:var(--muted)}.header p{margin:6px 0 0}
.pill,.theme,.small-btn{border:1px solid var(--border);border-radius:8px;background:var(--panel2);padding:8px 12px;color:var(--text)}.theme{flex-shrink:0}.pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:650;white-space:nowrap}.healthy{background:var(--accent-bg);color:var(--accent);border-color:var(--accent)}.invalid{background:var(--danger-bg);color:var(--danger);border-color:var(--danger)}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:0 0 18px}.stat{border:1px solid var(--border);background:var(--panel);border-radius:12px;padding:15px 18px;min-width:0}.stat span{display:block;color:var(--muted);font-size:12px}.stat b{display:block;font-size:24px;line-height:1.4;font-weight:650;overflow-wrap:anywhere}.stat small{color:var(--muted)}.stat .pill{display:inline-flex}.stat .healthy{color:var(--accent)}.stat .invalid{color:var(--danger)}
.warning{border:1px solid var(--danger);background:var(--danger-bg);color:var(--danger);padding:12px 16px;border-radius:10px;margin-bottom:18px}.warning[hidden]{display:none}
.layout{display:grid;grid-template-columns:minmax(245px,300px) minmax(0,1fr);gap:16px;align-items:start}.panel{background:var(--panel);border:1px solid var(--border);border-radius:14px;min-width:0}.section{padding:16px}.section+.section{border-top:1px solid var(--border)}h2,h3,h4{margin:0;font-weight:650}h2{font-size:16px}h3{font-size:15px}h4{font-size:13px}.section-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-bottom:12px}.section-help{font-size:12px;color:var(--muted);margin:5px 0 12px}
.module-list{display:flex;flex-direction:column;gap:7px}.module{width:100%;text-align:left;border:1px solid var(--border);border-radius:9px;background:var(--panel2);padding:9px 11px;display:block}.module[aria-pressed="true"]{border-color:var(--accent);background:var(--accent-bg)}.module-line{display:flex;justify-content:space-between;gap:8px;align-items:baseline}.module strong{overflow-wrap:anywhere}.pin{font:11px/1.6 ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--muted);overflow-wrap:anywhere}
.controls{display:flex;gap:8px;align-items:center;margin-bottom:10px}.controls input{width:100%;min-width:0;border:1px solid var(--border);border-radius:8px;background:var(--bg);padding:9px 10px}.controls input::placeholder{color:var(--muted)}.controls button{flex-shrink:0}.result-count{font-size:12px;color:var(--muted);margin:4px 0 8px}.resource-list{max-height:522px;overflow:auto;display:flex;flex-direction:column;gap:4px;scrollbar-color:var(--border) var(--panel)}
.resource{width:100%;text-align:left;background:transparent;border:1px solid transparent;border-radius:8px;padding:8px 10px;display:block}.resource:hover,.link:hover,.module:hover{background:var(--panel2);border-color:var(--border)}.resource[aria-pressed="true"]{border-color:var(--accent);background:var(--accent-bg)}.resource strong,.link{overflow-wrap:anywhere}.resource small{display:block;color:var(--muted);font-size:11px}.status{font-size:11px;color:var(--muted)}.blocked{color:var(--danger)}.empty{color:var(--muted);padding:10px 0}
.selection{display:flex;justify-content:space-between;align-items:start;gap:12px;flex-wrap:wrap}.selection h2{font-size:22px;overflow-wrap:anywhere}.selection-meta{margin:4px 0 0;color:var(--muted)}.section-label{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);font-weight:700;margin:0 0 4px}
.graph-scroller{overflow:auto;border:1px solid var(--border);border-radius:10px;background:var(--bg);scrollbar-color:var(--border) var(--bg)}.graph{display:block;min-width:620px;width:100%;height:auto}.graph .graph-label{fill:var(--muted);font-size:14px;font-weight:600}.graph .node-label{fill:var(--text);font-size:14px;font-weight:650}.graph .node-sub{fill:var(--muted);font-size:12px}.graph .node-rect{fill:var(--panel2);stroke:var(--border);stroke-width:1.5}.graph .node-main{fill:var(--accent-bg);stroke:var(--accent)}.graph .node-blocked{stroke:var(--danger)}.graph .node-select{cursor:pointer}.graph .node-select:hover .node-rect,.graph .node-select:focus .node-rect{stroke:var(--accent);stroke-width:3}.graph .edge{fill:none;stroke:var(--line);stroke-width:2}.graph .arrow{fill:var(--line)}
.legend{display:flex;gap:12px;flex-wrap:wrap;margin-top:8px;color:var(--muted);font-size:12px}.legend strong{color:var(--text)}.details{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px}.detail-card{border:1px solid var(--border);border-radius:9px;padding:12px;background:var(--panel2);min-width:0}.detail-card h3{margin-bottom:5px}.detail-card ul{list-style:none;padding:0;margin:0;max-height:250px;overflow:auto;scrollbar-color:var(--border) var(--panel2)}.detail-card li{margin:0}.link{border:1px solid transparent;background:transparent;color:var(--accent);border-radius:6px;text-align:left;padding:5px 6px;width:100%;display:block}.count{color:var(--muted);font-size:12px;font-weight:500}.section-note{margin:10px 0 0;color:var(--muted)}.diagnostics{padding:0;margin:10px 0 0;list-style:none}.diagnostics li{border-bottom:1px solid var(--border);padding:7px 0;overflow-wrap:anywhere}.diagnostics li:last-child{border-bottom:0}.provenance{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:18px;color:var(--muted);font-size:12px}.provenance code{overflow-wrap:anywhere}
.declaration-panel[hidden],#jump-declarations[hidden]{display:none}.selection-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}button:disabled{opacity:.55;cursor:not-allowed}.decl-controls{display:grid;grid-template-columns:minmax(0,1fr) minmax(180px,auto);gap:10px;margin:12px 0}.decl-controls label{display:block;font-size:12px;color:var(--muted);margin:0 0 4px}.decl-controls input,.decl-controls select{width:100%;min-width:0;border:1px solid var(--border);border-radius:8px;background:var(--bg);padding:9px 10px}.decl-list{display:grid;gap:6px;max-height:380px;overflow:auto;scrollbar-color:var(--border) var(--panel)}.decl-row{width:100%;text-align:left;background:var(--panel2);border:1px solid var(--border);border-radius:8px;padding:9px 11px;display:block}.decl-row:hover{border-color:var(--accent)}.decl-row strong,.decl-row small{display:block;overflow-wrap:anywhere}.decl-row small{font-size:12px;color:var(--muted)}.decl-row .location{font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--accent);overflow-wrap:anywhere}.decl-pins{margin-top:12px}.decl-pins summary{cursor:pointer;color:var(--muted);font-size:12px}.decl-pins ul{list-style:none;margin:8px 0 0;padding:0}.decl-pins li{overflow-wrap:anywhere;padding:6px 0;border-bottom:1px solid var(--border)}.decl-pins code{display:block;font-size:11px;color:var(--muted);overflow-wrap:anywhere}
@media(max-width:850px){.layout{grid-template-columns:1fr}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.resource-list{max-height:260px}.module-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.header{align-items:flex-start}.section{padding:14px}}
@media(max-width:470px){.shell{padding:18px 12px 32px}.header{gap:10px}.header h1{font-size:24px}.theme{font-size:12px;padding:7px 9px}.stats{gap:8px}.stat{padding:12px}.stat b{font-size:20px}.details{grid-template-columns:1fr}.module-list{grid-template-columns:repeat(2,minmax(0,1fr))}.selection h2{font-size:19px}.decl-controls{grid-template-columns:1fr}}
`;

const SCRIPT=String.raw`
'use strict';
const model=JSON.parse(document.getElementById('workspace-data').textContent);
const report=model.report,nodes=model.nodes;
const byId=new Map(nodes.map(node=>[node.id,node]));
const reverse=new Map(nodes.map(node=>[node.id,[]]));
const uniqueSorted=values=>[...new Set(values)].sort();
for(const node of nodes)for(const dep of node.dependencies)if(reverse.has(dep))reverse.get(dep).push(node.id);
for(const [id,list] of reverse)reverse.set(id,uniqueSorted(list));
const byModule=new Map(report.modules.map(module=>[module.id,module]));
const $=id=>document.getElementById(id);
function el(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
function replace(node,...children){node.replaceChildren(...children);}
function set(id,text){$(id).textContent=String(text);}
const initial=[...nodes].sort((a,b)=>reverse.get(b.id).length-reverse.get(a.id).length||(a.id<b.id?-1:a.id>b.id?1:0))[0];
let selected=initial?initial.id:null,moduleFilter=null,query='';
const sourceNavigation=model.sourceNavigation;
let declarationScope='selected',declarationQuery='',declarationOffset=0;
set('workspace-title',report.workspace.id);
set('scope-label',report.workspace.example?'Illustrative fixture · reviewed static snapshot':'Reviewed static workspace snapshot');
set('modules-count',report.modules.length);set('resources-count',nodes.length);set('links-count',report.declaredInterModuleLinks);set('blocked-count',report.graph.blocked.length);
set('ready-count',report.graph.loadOrder.length+' loadable resources');
set('health-label',report.valid?'Graph valid':'Graph invalid');
$('health-label').classList.add(report.valid?'healthy':'invalid');
set('plan-id',report.workspacePlanId);
const warning=$('warning');
if(!report.valid){warning.hidden=false;warning.textContent='The selected graph is invalid. Direct declared neighbors can be inspected, but transitive impact is withheld until missing, duplicate or cyclic dependencies are reviewed.';}
const theme=$('theme');let light=window.matchMedia('(prefers-color-scheme: light)').matches;
function setTheme(){document.documentElement.dataset.theme=light?'light':'dark';theme.textContent=light?'Dark mode':'Light mode';theme.setAttribute('aria-pressed',String(light));}
theme.addEventListener('click',()=>{light=!light;setTheme();});setTheme();
function visible(){const q=query.trim().toLowerCase();return nodes.filter(n=>(!moduleFilter||n.moduleId===moduleFilter)&&(!q||n.id.toLowerCase().includes(q)||n.kind.toLowerCase().includes(q)));}
function renderModules(){
  const buttons=[null,...report.modules.map(m=>m.id)].map(id=>{
    const module=id===null?null:byModule.get(id),button=el('button',undefined,'module');button.type='button';button.setAttribute('aria-pressed',String(moduleFilter===id));
    const line=el('span',undefined,'module-line');line.append(el('strong',module?module.id:'All modules'),el('span',module?String(module.resourceCount):String(nodes.length),'muted'));button.append(line);
    if(module){const pin=el('div',module.snapshotId.slice(0,19)+'…','pin');pin.title=module.snapshotId;pin.setAttribute('aria-label','Snapshot '+module.snapshotId);button.append(el('span',module.projectId,'status'),pin);}else button.append(el('div','Selected reviewed scope','status'));
    button.addEventListener('click',()=>{moduleFilter=id;refreshFilter();const same=[...$('module-list').children].find(b=>b.getAttribute('aria-pressed')==='true');if(same)same.focus();});return button;
  });replace($('module-list'),...buttons);
}
function renderList(){
  const rows=visible();set('result-count',rows.length+' of '+nodes.length+' resources');
  const items=rows.map(n=>{
    const b=el('button',undefined,'resource');b.type='button';b.dataset.resource=n.id;b.setAttribute('aria-pressed',String(n.id===selected));
    b.append(el('strong',n.id),el('small',n.kind+(n.blocked?' · blocked':' · load '+n.loadPosition),n.blocked?'blocked':''));
    b.addEventListener('click',()=>choose(n.id,true));return b;
  });
  replace($('resource-list'),...(items.length?items:[el('p','No matching resources. Try another module or clear the search.','empty')]));
}
function focusSelection(){const button=[...$('resource-list').querySelectorAll('button')].find(b=>b.dataset.resource===selected);if(button)button.focus();else $('selected-title').focus();}
function choose(id,focus){if(!byId.has(id))return;selected=id;declarationOffset=0;renderList();renderDetail();if(focus)focusSelection();}
function refreshFilter(){const rows=visible();if(!rows.some(n=>n.id===selected))selected=rows.length?rows[0].id:null;declarationOffset=0;renderModules();renderList();renderDetail();}
$('search').addEventListener('input',e=>{query=e.target.value;refreshFilter();});
$('clear').addEventListener('click',()=>{query='';moduleFilter=null;$('search').value='';refreshFilter();$('search').focus();});
function closure(root,neighbors){const visited=new Set([root]),queue=[root];for(let i=0;i<queue.length;i++)for(const next of neighbors(queue[i]))if(byId.has(next)&&!visited.has(next)){visited.add(next);queue.push(next);}visited.delete(root);return [...visited].sort();}
function relationButton(id){const b=el('button',id,'link');b.type='button';b.addEventListener('click',()=>choose(id,true));return b;}
function detailCard(title,ids){const card=el('section',undefined,'detail-card'),h=el('h3',title+' ');h.append(el('span','('+ids.length+')','count'));card.append(h);
  if(!ids.length){card.append(el('p','None in selected scope','empty'));return card;}
  const ul=el('ul');for(const id of ids){const li=el('li');if(byId.has(id))li.append(relationButton(id));else li.append(el('span',id+' · missing','blocked'));ul.append(li);}card.append(ul);return card;
}
function svg(tag,attrs,text){const item=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,val] of Object.entries(attrs))item.setAttribute(key,String(val));if(text!==undefined)item.textContent=text;return item;}
function graphNode(graph,id,x,y,main){
  const n=byId.get(id),group=svg('g',{'class':main?'':'node-select',transform:'translate('+x+' '+y+')'});
  const name=n?n.resourceId:id.split('/').at(-1),sub=n?n.moduleId:'missing';
  group.append(svg('rect',{x:-104,y:-24,width:208,height:48,rx:8,'class':'node-rect'+(main?' node-main':'')+(n?.blocked||!n?' node-blocked':'')}));
  const truncate=t=>t.length>23?t.slice(0,21)+'…':t;
  group.append(svg('text',{x:0,y:-3,'text-anchor':'middle','class':'node-label'},truncate(name)));
  group.append(svg('text',{x:0,y:15,'text-anchor':'middle','class':'node-sub'},truncate(sub)));
  group.append(svg('title',{},id));
  if(!main&&n){group.setAttribute('role','button');group.setAttribute('tabindex','0');group.setAttribute('aria-label','Inspect '+id);group.addEventListener('click',()=>choose(id,true));group.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(id,true);}});}
  graph.append(group);
}
function renderGraph(node,left,right){
  const graph=$('graph'),limit=8,L=left.slice(0,limit),R=right.slice(0,limit),height=Math.max(260,95+Math.max(L.length,R.length)*62),mid=Math.floor(height/2);
  graph.setAttribute('viewBox','0 0 850 '+height);graph.setAttribute('height',String(height));
  const defs=svg('defs',{}),marker=svg('marker',{id:'arrow',viewBox:'0 0 10 10',refX:8,refY:5,markerWidth:5,markerHeight:5,orient:'auto-start-reverse'});marker.append(svg('path',{d:'M 0 0 L 10 5 L 0 10 z','class':'arrow'}));defs.append(marker);
  replace(graph,defs,svg('text',{x:120,y:28,'text-anchor':'middle','class':'graph-label'},'Prerequisites · '+left.length),svg('text',{x:425,y:28,'text-anchor':'middle','class':'graph-label'},'Selected resource'),svg('text',{x:730,y:28,'text-anchor':'middle','class':'graph-label'},'Direct dependents · '+right.length));
  const edge=(x1,y1,x2,y2)=>graph.append(svg('path',{d:'M '+x1+' '+y1+' C '+((x1+x2)/2)+' '+y1+', '+((x1+x2)/2)+' '+y2+', '+x2+' '+y2,'class':'edge','marker-end':'url(#arrow)'}));
  const y=(count,i)=>mid+(i-(count-1)/2)*62;
  L.forEach((id,i)=>edge(321,mid,224,y(L.length,i)));R.forEach((id,i)=>edge(626,y(R.length,i),529,mid));
  L.forEach((id,i)=>graphNode(graph,id,120,y(L.length,i),false));R.forEach((id,i)=>graphNode(graph,id,730,y(R.length,i),false));graphNode(graph,node.id,425,mid,true);
  const extras=Math.max(0,left.length-limit)+Math.max(0,right.length-limit);set('graph-extra',extras?extras+' additional direct links listed below.':'All direct declared links shown.');
}
function renderDetail(){
  const node=byId.get(selected);
  if(!node){set('selected-title','No resource selected');set('selected-meta','Filter or select a reviewed resource.');set('selected-status','No selection');$('selected-status').classList.remove('healthy','invalid');replace($('graph'));replace($('details'));set('graph-extra','');renderDeclarations();return;}
  set('selected-title',node.id);set('selected-meta',node.kind+' · '+(node.loadPosition===null?'Blocked in selected graph':'Load order '+node.loadPosition)+(visible().some(n=>n.id===selected)?'':' · outside current filter'));
  set('selected-status',node.blocked?'Blocked':'Loadable');$('selected-status').classList.toggle('invalid',node.blocked);$('selected-status').classList.toggle('healthy',!node.blocked);
  const left=uniqueSorted(node.dependencies),right=reverse.get(node.id);
  renderGraph(node,left,right);
  const cards=[detailCard('Direct prerequisites',left),detailCard('Direct dependents',right)];
  if(report.valid){
    const l=new Set(left),r=new Set(right);
    const prerequisites=closure(node.id,id=>byId.get(id).dependencies).filter(id=>!l.has(id));
    const dependents=closure(node.id,id=>reverse.get(id)).filter(id=>!r.has(id));
    cards.push(detailCard('Transitive prerequisites',prerequisites),detailCard('Transitive dependents',dependents));
  }else{const box=el('section',undefined,'detail-card');box.append(el('h3','Transitive impact unavailable'),el('p','Review the invalid selected graph before relying on impact analysis.','blocked'));cards.push(box);}
  replace($('details'),...cards);renderDeclarations();
}
function renderDeclarations(){
  if(!sourceNavigation)return;
  const files=sourceNavigation.files,bindings=sourceNavigation.bindings;
  const indexed=new Set(files.map(f=>f.moduleId+'/'+f.resourceId));
  const allDeclarations=files.reduce((n,f)=>n+f.symbols.length,0);
  set('declaration-coverage',bindings.length+' of '+report.modules.length+' modules · '+indexed.size+' of '+nodes.length+' resources · '+files.length+' reviewed files · '+allDeclarations+' declarations');
  let eligible=files;
  if(declarationScope==='selected')eligible=selected?files.filter(f=>f.moduleId+'/'+f.resourceId===selected):[];
  const covered=declarationScope==='all'||(selected&&indexed.has(selected));
  set('declaration-selection',declarationScope==='all'?'All explicitly indexed resources':!selected?'No resource selected':covered?'Reviewed index coverage: '+selected:'No reviewed source index for '+selected);
  const norm=v=>v.normalize('NFC').toLowerCase(),needle=norm(declarationQuery.trim());
  const ranked=[];
  for(const file of eligible)for(const symbol of file.symbols){
    const name=norm(symbol.name),qualified=norm(symbol.container?symbol.container+'.'+symbol.name:symbol.name);
    const score=!needle?1:name===needle||qualified===needle?3:name.startsWith(needle)||qualified.startsWith(needle)?2:name.includes(needle)||qualified.includes(needle)?1:0;
    if(score)ranked.push({file,symbol,score});
  }
  const compare=(a,b)=>a<b?-1:a>b?1:0;
  ranked.sort((a,b)=>b.score-a.score||compare(a.file.moduleId,b.file.moduleId)||compare(a.file.id,b.file.id)||a.symbol.startLine-b.symbol.startLine||a.symbol.endLine-b.symbol.endLine);
  const limit=24,page=ranked.slice(declarationOffset,declarationOffset+limit);
  set('declaration-count',ranked.length?(declarationOffset+1)+'–'+(declarationOffset+page.length)+' of '+ranked.length+' matching declarations':covered?'0 matching declarations':'No declarations available in this unindexed scope');
  const rows=page.map(({file,symbol})=>{
    const id=file.moduleId+'/'+file.resourceId,button=el('button',undefined,'decl-row');button.type='button';
    const name=symbol.container?symbol.container+'.'+symbol.name:symbol.name;
    button.append(el('strong',name),el('small',id+' · '+symbol.kind+(symbol.exported?(file.language==='csharp'?' · public':' · exported'):'')),el('span',file.path+':'+symbol.startLine+'–'+symbol.endLine,'location'));
    button.setAttribute('aria-label','Inspect '+id+' for '+name+' at '+file.path+' lines '+symbol.startLine+' to '+symbol.endLine);
    button.addEventListener('click',()=>choose(id,true));return button;
  });
  replace($('declaration-list'),...(rows.length?rows:[el('p',covered?'No named declarations match the search.':'Select an indexed resource or search all indexed modules.','empty')]));
  $('decl-prev').disabled=declarationOffset===0;$('decl-next').disabled=declarationOffset+page.length>=ranked.length;
}
function initDeclarations(){
  if(!sourceNavigation)return;
  $('declaration-panel').hidden=false;$('jump-declarations').hidden=false;
  $('jump-declarations').addEventListener('click',()=>{$('declaration-panel').scrollIntoView({block:'start'});$('declaration-query').focus();});
  const pins=sourceNavigation.bindings.map(binding=>{
    const li=el('li');li.append(el('strong',binding.moduleId+' · '+binding.declarationCount+' declarations'),el('div',binding.fileCount+' files · '+binding.resourceCount+' resources','muted'),el('code','Snapshot: '+binding.snapshotId),el('code','Inventory: '+binding.inventoryId),el('code','Index: '+binding.indexId));return li;
  });
  replace($('declaration-bindings'),...pins);
  $('declaration-scope').addEventListener('change',e=>{declarationScope=e.target.value==='all'?'all':'selected';declarationOffset=0;renderDeclarations();});
  $('declaration-query').addEventListener('input',e=>{declarationQuery=e.target.value;declarationOffset=0;renderDeclarations();});
  $('decl-prev').addEventListener('click',()=>{declarationOffset=Math.max(0,declarationOffset-24);renderDeclarations();});
  $('decl-next').addEventListener('click',()=>{declarationOffset+=24;renderDeclarations();});
}
function diagnostics(){
  const g=report.graph;
  set('diag-count',g.missingDependencyCount+' missing · '+g.duplicateDependencyCount+' duplicate · '+g.cycleCount+' cycles · '+g.missingConsumerCount+' missing consumers');
  const entries=[];
  for(const edge of g.missingDependencies)entries.push('Missing prerequisite: '+edge.resourceId+' → '+edge.dependencyId);
  for(const edge of g.duplicateDependencies)entries.push('Repeated dependency: '+edge.resourceId+' → '+edge.dependencyId);
  for(const cycle of g.cycles)entries.push('Cycle component: '+cycle.join(', '));
  for(const row of g.missingConsumers)entries.push('Missing consumer: '+row.consumerId+' → '+row.prerequisiteId);
  replace($('diagnostics'),...(entries.length?entries.map(t=>el('li',t)):[el('li','No declared graph issues in selected scope.','muted')]));
  set('diag-note',g.diagnosticsTruncated?'Diagnostic samples limited to '+g.diagnosticsSampleLimit+' per category; counts remain exact.':'All diagnostic records shown.');
}
initDeclarations();renderModules();renderList();renderDetail();diagnostics();
`;

const REVISION_STYLES=String.raw`
.revision-panel{margin-bottom:16px}.revision-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0}.revision-metric{border:1px solid var(--border);background:var(--panel2);border-radius:9px;padding:10px;min-width:0}.revision-metric strong{font-size:19px;display:block;line-height:1.3}.revision-metric small,.revision-row small{display:block;color:var(--muted);overflow-wrap:anywhere}.revision-status{display:flex;gap:8px;flex-wrap:wrap;margin:9px 0}.revision-coverage{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}.revision-coverage span{background:var(--panel2);border:1px solid var(--border);border-radius:7px;padding:4px 8px;font-size:12px;overflow-wrap:anywhere}.revision-controls{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:12px 0 6px}.revision-controls select{background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:7px 10px;min-width:0;max-width:100%}.revision-list{display:flex;flex-direction:column;gap:5px;max-height:258px;overflow:auto;scrollbar-color:var(--border) var(--panel)}.revision-row{display:block;width:100%;min-width:0;border:1px solid var(--border);border-radius:8px;background:var(--panel2);padding:7px 10px;text-align:left}.revision-row strong{display:block;overflow-wrap:anywhere}.revision-row button{color:var(--accent)}button.revision-row:hover{border-color:var(--accent)}.revision-row[data-unavailable=true]{color:var(--muted)}.revision-pins{margin-top:12px}.revision-pins summary{cursor:pointer;color:var(--muted)}.revision-pins code{display:block;font-size:11px;color:var(--muted);overflow-wrap:anywhere}.revision-pins ul{list-style:none;padding:0;margin:6px 0 0}.revision-pins li{padding:5px 0}.revision-pins li+li{border-top:1px solid var(--border)}
@media(max-width:600px){.revision-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.revision-metric strong{font-size:18px}.revision-list{max-height:228px}}
`;
const REVISION_MARKUP=`<section id="revision-panel" class="panel revision-panel section" aria-label="Reviewed revision comparison">
<div class="section-head"><h2>Review changes</h2><span class="pill">Static comparison</span></div>
<p class="section-help">Baseline → current. Known changes from reviewed graph and selected file evidence only, not live source verification.</p>
<div id="revision-metrics" class="revision-metrics"></div><div id="revision-status" class="revision-status"></div>
<p id="revision-warning" class="warning" role="status" hidden></p>
<p id="revision-edges" class="section-help"></p>
<h3>Selected source evidence</h3><p id="revision-source-note" class="section-help"></p><div id="revision-coverage" class="revision-coverage"></div>
<div class="revision-controls"><label for="revision-category" class="section-label">Review category</label><select id="revision-category">
<option value="roots">Known changed roots</option><option value="added">Added resources</option><option value="removed">Removed resources</option><option value="modified">Modified metadata</option><option value="edges">Changed graph edges</option><option value="after-impact">Current dependents</option><option value="before-impact">Baseline dependents</option><option value="source">Selected source evidence</option>
</select></div><p id="revision-count" class="result-count" aria-live="polite"></p><div id="revision-list" class="revision-list" aria-label="Revision comparison rows"></div>
<details class="revision-pins"><summary>Exact baseline and current bundle / plan pins</summary><ul id="revision-pins"></ul></details></section>`;
const REVISION_SCRIPT=String.raw`
const revision=model.revision;
const revisionLabel={'changed':'Changed selected files','coverage-changed':'Coverage changed','matching-selected':'Matching selected files','uncovered-before':'Uncovered baseline','uncovered-after':'Uncovered current','uncovered-both':'Uncovered both'};
const metric=(label,value,detail)=>{const n=el('div',undefined,'revision-metric');n.append(el('small',label),el('strong',String(value)),el('small',detail));return n;};
const statusPill=(label,valid)=>el('span',label+': '+(valid?'valid':'invalid'),'pill '+(valid?'healthy':'invalid'));
replace($('revision-metrics'),
 metric('Known changed roots',revision.impact.roots.count,'Review scope'),
 metric('Resources',revision.resources.before+' → '+revision.resources.after,'+'+revision.resources.added.count+' / −'+revision.resources.removed.count+' · '+revision.resources.modified.count+' metadata changed'),
 metric('Current dependents',revision.impact.after?revision.impact.after.totalAffected:'Withheld',revision.impact.after?revision.impact.after.direct.count+' direct · '+revision.impact.after.transitiveOnly.count+' transitive-only':'Invalid graph'),
 metric('Known source changes',revision.source.knownChangedResources,revision.source.contentChangedFiles+' content · '+revision.source.locationChangedFiles+' location changes'));
replace($('revision-status'),statusPill('Baseline graph',revision.graph.beforeValid),statusPill('Current graph',revision.graph.afterValid));
set('revision-edges','Graph edge instances: +'+revision.graphEdges.addedInstances+' / −'+revision.graphEdges.removedInstances+
 ' · reviewed cross-links: +'+revision.declaredCrossLinks.addedInstances+' / −'+revision.declaredCrossLinks.removedInstances+' (separate, overlapping counts).');
if(!revision.graph.beforeValid||!revision.graph.afterValid){$('revision-warning').hidden=false;set('revision-warning','Impact is withheld for each invalid graph side. Changes are reviewed metadata, not a verified impact prediction.');}
set('revision-source-note',revision.source.commonResources+' common resources · missing coverage does not establish freshness or a source edit.');
replace($('revision-coverage'),...revision.source.groups.map(g=>el('span',revisionLabel[g.status]+': '+g.count)));
replace($('revision-pins'),...[['Baseline bundle',revision.beforeBundleId],['Current bundle',revision.afterBundleId],['Baseline plan',revision.beforePlanId],['Current plan',revision.afterPlanId]].map(([label,id])=>{const n=el('li',label);n.append(el('code',id));return n;}));
const revisionSelect=$('revision-category');
function reviewRow(id,detail){
 const exists=byId.has(id),n=el(exists?'button':'div',undefined,'revision-row');
 if(exists){n.type='button';n.addEventListener('click',()=>{choose(id,false);$('selected-title').focus();});}
 else n.dataset.unavailable='true';
 n.append(el('strong',id),el('small',detail+(exists?' · inspect current graph':' · not present in current graph')));
 return n;
}
function renderRevision(){
 const category=revisionSelect.value;
 let total=0,rows=[];
 if(category==='roots'){total=revision.impact.roots.count;rows=revision.impact.roots.rows.map(id=>[id,'Known changed resource']);}
 else if(category==='added'||category==='removed'){const v=revision.resources[category];total=v.count;rows=v.rows.map(id=>[id,category==='added'?'Added resource':'Removed resource']);}
 else if(category==='modified'){const v=revision.resources.modified;total=v.count;rows=v.rows.map(r=>[r.id,'Reviewed metadata: '+r.fields.join(', ')]);}
 else if(category==='edges'){const v=revision.graphEdges;total=v.count;rows=v.rows.map(e=>[e.consumer,'Prerequisite '+e.prerequisite+' · instances '+e.beforeCount+' → '+e.afterCount]);}
 else if(category==='before-impact'||category==='after-impact'){
   const side=category==='before-impact'?revision.impact.before:revision.impact.after;
   if(!side){set('revision-count','Impact withheld: this graph side is invalid.');replace($('revision-list'),el('p','No impact prediction available.','empty'));return;}
   total=side.totalAffected;rows=[...side.direct.rows.map(id=>[id,'Direct dependent']),...side.transitiveOnly.rows.map(id=>[id,'Transitive-only dependent'])];
 }else{
   total=revision.source.commonResources;
   rows=revision.source.groups.flatMap(g=>g.rows.map(r=>[r.id,revisionLabel[r.status]+' · '+r.matchedFiles+' matched · '+r.contentChanged+' content changes · '+r.locationChanged+' location changes']));
 }
 set('revision-count',rows.length+' of '+total+' reviewed rows'+(rows.length<total?' · sampled (up to '+revision.sampleLimit+' per group); exact total retained':' · all rows shown'));
 replace($('revision-list'),...(rows.length?rows.map(r=>reviewRow(r[0],r[1])):[el('p','No known rows in this category.','empty')]));
}
revisionSelect.addEventListener('change',renderRevision);renderRevision();
`;

const TASK_STYLES=String.raw`
.task-panel{margin-bottom:16px}.task-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0}.task-metric{background:var(--panel2);border:1px solid var(--border);border-radius:10px;padding:11px;min-width:0}.task-metric b{display:block;font-size:22px}.task-metric small{display:block;color:var(--muted);overflow-wrap:anywhere}.task-roots{display:flex;flex-wrap:wrap;gap:7px;margin:10px 0}.task-root{border:1px solid var(--accent);border-radius:8px;background:var(--accent-bg);color:var(--accent);padding:6px 10px;min-width:0;overflow-wrap:anywhere}.task-related{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;max-height:310px;overflow:auto;scrollbar-color:var(--border) var(--panel)}.task-row{text-align:left;background:var(--panel2);border:1px solid var(--border);border-radius:8px;padding:9px 12px;min-width:0;display:block;width:100%}.task-row:hover,.task-root:hover{border-color:var(--accent)}.task-row strong,.task-row small{display:block;overflow-wrap:anywhere}.task-row small{color:var(--muted);font-size:12px}.task-class{color:var(--accent);font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}.task-filter{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:14px}.task-filter[hidden]{display:none}.task-filter select{background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:7px 10px;min-width:0;max-width:100%}
@media(max-width:600px){.task-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.task-related{grid-template-columns:1fr;max-height:260px}.task-metric b{font-size:19px}}
`;
const TASK_MARKUP=`<section id="task-panel" class="panel section task-panel" aria-label="Reviewed multi-resource task scope">
<div class="section-head"><h2>Task scope</h2><span class="pill">Reviewed roots</span></div>
<p class="section-help">Plan a change across the selected graph. Counts are deduplicated; index coverage is reviewed metadata, not live code verification.</p>
<h3>Selected task roots</h3><div id="task-roots" class="task-roots"></div>
<div id="task-metrics" class="task-metrics"></div><p id="task-warning" class="warning" role="status" hidden></p>
<div id="task-controls" class="task-filter"><label class="section-label" for="task-category">Related resources</label><select id="task-category"><option value="all">All related</option><option value="both">Both roles</option><option value="prerequisite">Prerequisites only</option><option value="dependent">Dependents only</option></select></div>
<p id="task-count" class="result-count" aria-live="polite"></p><div id="task-list" class="task-related"></div>
</section>`;
const TASK_SCRIPT=String.raw`
const taskScope=model.taskScope;
const taskMetric=(label,value,detail)=>{const box=el('div',undefined,'task-metric');box.append(el('small',label),el('b',String(value)),el('small',detail));return box;};
function taskButton(id,cls){const b=el('button',undefined,cls);b.type='button';b.addEventListener('click',()=>choose(id,true));return b;}
replace($('task-roots'),...taskScope.roots.map(root=>{const b=taskButton(root.qualifiedId,'task-root');b.textContent=root.qualifiedId+(root.indexed?' · indexed':'');return b;}));
const taskCategory=$('task-category');
function renderTask(){
 const s=taskScope.scope;
 if(!s){
   $('task-warning').hidden=false;set('task-warning','Task scope withheld: the selected graph is invalid. Review graph diagnostics before relying on impact.');
   $('task-controls').hidden=true;set('task-count','No related-resource prediction available.');replace($('task-list'));return;
 }
 const t=s.totals,category=taskCategory.value;
 replace($('task-metrics'),taskMetric('Unique related',t.uniqueRelated,t.includingRoots+' including roots'),taskMetric('Prerequisites only',t.prerequisiteOnly,t.directPrerequisites+' direct across all roles'),taskMetric('Dependents only',t.dependentOnly,t.directDependents+' direct across all roles'),taskMetric('Both roles',t.both,t.indexedIncludingRoots+' indexed in full scope'));
 const rows=s.rows.filter(r=>category==='all'||r.relation===category);
 const total=category==='all'?t.uniqueRelated:category==='both'?t.both:category==='prerequisite'?t.prerequisiteOnly:t.dependentOnly;
 set('task-count',rows.length+' of '+total+' related resources shown'+(rows.length<total?' · sampled under row/byte/token limits; exact total retained':' · complete for this category'));
 replace($('task-list'),...(rows.length?rows.map(r=>{
   const b=taskButton(r.qualifiedId,'task-row');
   const label=r.relation==='both'?'Both roles':r.relation==='prerequisite'?'Prerequisite':'Dependent';
   const direct=[r.directPrerequisite?'direct prerequisite':null,r.directDependent?'direct dependent':null].filter(Boolean).join(' · ');
   b.append(el('span',label,'task-class'),el('strong',r.qualifiedId),el('small',r.kind+' · '+(direct||'transitive')+' · '+(r.indexed?'indexed':'not indexed')));
   return b;
 }):[el('p',total?'No sampled rows fit this category.':'No related resources in this category.','empty')]));
}
taskCategory.addEventListener('change',renderTask);renderTask();
`;

const FRESH_STYLES=String.raw`
.fresh-panel{margin-bottom:16px}.fresh-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0}.fresh-metric{background:var(--panel2);border:1px solid var(--border);border-radius:9px;padding:11px;min-width:0}.fresh-metric strong{display:block;font-size:21px;line-height:1.4}.fresh-metric small,.fresh-row small{display:block;color:var(--muted);overflow-wrap:anywhere}
.fresh-modules{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:12px 0}.fresh-module{border:1px solid var(--border);border-radius:9px;padding:11px;background:var(--panel2);min-width:0}.fresh-module code{display:block;font-size:11px;overflow-wrap:anywhere;color:var(--muted)}.fresh-module p{margin:4px 0;overflow-wrap:anywhere}.fresh-module h3{overflow-wrap:anywhere}.fresh-filter{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:14px}.fresh-filter select{background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:7px 10px;max-width:100%}.fresh-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;max-height:310px;overflow:auto;scrollbar-color:var(--border) var(--panel)}.fresh-row{display:block;width:100%;min-width:0;text-align:left;border:1px solid var(--border);border-radius:8px;background:var(--panel2);padding:9px 12px}.fresh-row strong{display:block;overflow-wrap:anywhere}.fresh-row:hover{border-color:var(--accent)}.fresh-status{font-weight:700;font-size:11px;text-transform:uppercase;color:var(--warn)}.fresh-pins{overflow-wrap:anywhere}
@media(max-width:600px){.fresh-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.fresh-modules,.fresh-list{grid-template-columns:1fr}.fresh-list{max-height:260px}}
`;
const FRESH_MARKUP=`<section id="freshness-panel" class="panel section fresh-panel" aria-label="Reviewed file freshness">
<div class="section-head"><h2>Context readiness</h2><span id="fresh-state" class="pill"></span></div>
<p class="section-help">Selected local bytes were checked when this HTML was generated. The graph is the prior reviewed graph, not live engine state or an atomic workspace snapshot. Regenerate after edits.</p>
<div id="fresh-metrics" class="fresh-metrics"></div><p id="fresh-warning" class="warning" role="status" hidden></p>
<h3>Reviewed module coverage</h3><div id="fresh-modules" class="fresh-modules"></div>
<div class="fresh-filter"><label for="fresh-category" class="section-label">Review queue</label><select id="fresh-category"><option value="files">Changed or missing files</option><option value="direct">Direct dependents</option><option value="transitive">Transitive dependents</option><option value="unmapped">Unmapped resources</option></select></div>
<p id="fresh-count" class="result-count" aria-live="polite"></p><div id="fresh-list" class="fresh-list"></div>
<details class="decl-pins fresh-pins"><summary>Exact reviewed bundle / plan pins</summary><p><code id="fresh-bundle-pin"></code></p><p><code id="fresh-plan-pin"></code></p></details>
</section>`;
const FRESH_SCRIPT=String.raw`
const fresh=model.freshness;
const freshMetric=(label,value,detail)=>{const box=el('div',undefined,'fresh-metric');box.append(el('small',label),el('strong',String(value)),el('small',detail));return box;};
set('fresh-state',fresh.ready?(fresh.coverage.unmappedQualifiedIds.length?'Partial selection matches':'Selected bytes match'):'Refresh required');
if(!fresh.ready)$('fresh-state').classList.add('invalid');else if(!fresh.coverage.unmappedQualifiedIds.length)$('fresh-state').classList.add('healthy');
set('fresh-bundle-pin',fresh.bundleId);set('fresh-plan-pin',fresh.workspacePlanId);
const freshFiles=fresh.modules.flatMap(m=>m.changedFiles);
replace($('fresh-metrics'),freshMetric('Checked files',fresh.coverage.checkedFiles,'Explicit byte fingerprints'),freshMetric('Covered resources',fresh.coverage.coveredResources+' / '+fresh.coverage.totalResources,'Reviewed graph mappings'),freshMetric('Changed or missing',freshFiles.length,fresh.changedResourceIds.length+' affected roots'),freshMetric('Downstream review',fresh.impact?fresh.impact.allAffected.length:'Unavailable','Prior declared graph'));
const warningText=!fresh.graphValid?'Graph invalid: downstream impact withheld.':!fresh.ready?'Reviewed input has blockers. Refresh affected artifacts before guarded launch.':fresh.coverage.unmappedQualifiedIds.length?'Partial coverage was explicitly allowed. Unmapped resources were not byte-checked.':'';
if(warningText){$('fresh-warning').hidden=false;set('fresh-warning',warningText);}
replace($('fresh-modules'),...fresh.modules.map(m=>{const card=el('section',undefined,'fresh-module');card.append(el('h3',m.moduleId),el('p',m.coverage.checkedFiles+' files · '+m.coverage.coveredResources+' / '+m.coverage.totalResources+' resources','muted'),el('p',m.blockers.length?m.blockers.join(' · '):'No selected-byte blockers',m.blockers.length?'blocked':'muted'),el('code','Inventory: '+m.inventoryId),el('code','Current: '+m.currentInventoryId));if(m.navigationMatchesReviewedInventory!==null)card.append(el('p',m.navigationMatchesReviewedInventory?'Reviewed declaration inventory matches':'Reviewed declaration inventory mismatch','muted'));return card;}));
function freshRow(id,label,detail){const b=el('button',undefined,'fresh-row');b.type='button';b.append(el('span',label,'fresh-status'),el('strong',id),el('small',detail));b.addEventListener('click',()=>choose(id,true));return b;}
const freshCategory=$('fresh-category');
function renderFresh(){
 const kind=freshCategory.value;let rows=[];
 if(kind==='files')rows=freshFiles.map(f=>freshRow(f.qualifiedId,f.status,f.path));
 else if(kind==='unmapped')rows=fresh.coverage.unmappedQualifiedIds.map(id=>freshRow(id,'Unmapped','No reviewed byte fingerprint'));
 else if(!fresh.impact){set('fresh-count','Unavailable: invalid reviewed graph.');replace($('fresh-list'),el('p','Resolve graph diagnostics before relying on impact.','empty'));return;}
 else rows=(kind==='direct'?fresh.impact.directlyAffected:fresh.impact.transitivelyAffected).map(id=>freshRow(id,kind==='direct'?'Direct dependent':'Transitive dependent','Prior reviewed graph'));
 set('fresh-count',rows.length+' reviewed rows · select a resource to inspect its graph');
 replace($('fresh-list'),...(rows.length?rows:[el('p','No rows in this selected category.','empty')]));
}
freshCategory.addEventListener('change',renderFresh);renderFresh();
`;

const MEMORY_STYLES=String.raw`
.memory-panel{margin-bottom:16px}.memory-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0}.memory-metric,.memory-card{min-width:0;background:var(--panel2);border:1px solid var(--border);border-radius:9px;padding:11px}.memory-metric strong{display:block;font-size:21px}.memory-metric small{display:block;color:var(--muted)}.memory-controls{display:grid;grid-template-columns:minmax(130px,1fr) minmax(0,2fr);gap:8px;margin:14px 0 6px}.memory-controls label{display:block;font-size:12px;color:var(--muted);margin-bottom:4px}.memory-controls select{width:100%;min-width:0;background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:8px}.memory-list{display:grid;gap:8px;max-height:460px;overflow:auto;scrollbar-color:var(--border) var(--panel)}.memory-card h3,.memory-card p,.memory-card code,.memory-card .link{overflow-wrap:anywhere}.memory-card p{margin:5px 0}.memory-card .pill{padding:4px 8px}.memory-links{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;margin:5px 0}.memory-links .link{border:1px solid var(--border);background:var(--panel);font-size:12px}.memory-pins code{overflow-wrap:anywhere}.memory-card summary{cursor:pointer;color:var(--muted);font-size:12px}
@media(max-width:600px){.memory-summary{grid-template-columns:repeat(2,minmax(0,1fr))}.memory-controls,.memory-links{grid-template-columns:1fr}.memory-list{max-height:420px}}
`;
const MEMORY_MARKUP=`<section id="memory-panel" class="panel section memory-panel" aria-label="Reviewed workspace memory">
<div class="section-head"><h2>Reviewed memory</h2><span id="memory-state" class="pill"></span></div>
<p class="section-help">A complete selected-byte check was performed at export. Notes are checked against their qualified prerequisites and captured fingerprints. This is a static review, not a live workspace or proof of a note's correctness.</p>
<p id="memory-mode" class="section-help"></p><div id="memory-summary" class="memory-summary"></div>
<div class="memory-controls"><div><label for="memory-status">Note status</label><select id="memory-status"><option value="all">All notes</option><option value="fresh">Fresh</option><option value="stale">Stale</option><option value="missing">Missing</option></select></div><div><label for="memory-resource">Coverage filter (root or prerequisite)</label><select id="memory-resource"><option value="">All reviewed resources</option></select></div></div>
<p id="memory-count" class="result-count" aria-live="polite"></p><div id="memory-list" class="memory-list"></div>
<details class="decl-pins memory-pins"><summary>Exact reviewed memory / bundle pins</summary><p><code id="memory-handoff-pin"></code></p><p><code id="memory-before-pin"></code></p><p><code id="memory-current-pin"></code></p></details>
</section>`;
const MEMORY_SCRIPT=String.raw`
const memory=model.memory;
const memoryStatus=$('memory-status'),memoryResource=$('memory-resource');
const memoryMetrics=(label,value)=>{const item=el('div',undefined,'memory-metric');item.append(el('small',label),el('strong',String(value)));return item;};
const memoryFresh=memory.notes.filter(n=>n.status==='fresh').length;
set('memory-state',memory.allFresh?'All notes fresh':'Review required');$('memory-state').classList.add(memory.allFresh?'healthy':'invalid');
set('memory-mode',memory.includeFreshProse?'Fresh note text is embedded in this local file by explicit request. Do not share without review. Stale or missing text is never embedded.':'Metadata-only export: note titles and summaries are not embedded. IDs, scopes and freshness status are included.');
set('memory-handoff-pin','Handoff: '+memory.handoffId);set('memory-before-pin','Captured: '+memory.basedOn.bundleId);set('memory-current-pin','Checked: '+memory.current.bundleId);
replace($('memory-summary'),memoryMetrics('Checked files',memory.checkedFiles),memoryMetrics('Fresh',memoryFresh),memoryMetrics('Stale',memory.notes.filter(n=>n.status==='stale').length),memoryMetrics('Missing',memory.notes.filter(n=>n.status==='missing').length));
const memoryIds=uniqueSorted(memory.notes.flatMap(n=>[...n.rootIds,...n.coveredResourceIds,...n.missingResources,...n.changedResources]));
for(const id of memoryIds){const opt=el('option',id);opt.value=id;memoryResource.append(opt);}
function memoryLinks(card,label,ids){
 if(!ids.length)return;card.append(el('p',label,'section-label'));const group=el('div',undefined,'memory-links');
 for(const id of ids){if(byId.has(id))group.append(relationButton(id));else group.append(el('span',id+' · unavailable','blocked'));}
 card.append(group);
}
function renderMemory(){
 const status=memoryStatus.value,resource=memoryResource.value;
 const list=memory.notes.filter(n=>(status==='all'||n.status===status)&&(!resource||[...n.rootIds,...n.coveredResourceIds,...n.missingResources,...n.changedResources].includes(resource)));
 set('memory-count',list.length+' of '+memory.notes.length+' reviewed notes');
 const cards=list.map(n=>{const card=el('article',undefined,'memory-card'),head=el('div',undefined,'section-head');head.append(el('h3',n.id),el('span',n.status,'pill '+(n.status==='fresh'?'healthy':'invalid')));card.append(head,el('p',n.kind+' · '+n.coveredResourceIds.length+' reviewed resources','muted'));
  const freshText=memory.freshNotes.find(row=>row.id===n.id&&n.status==='fresh');
  if(freshText)card.append(el('h3',freshText.title),el('p',freshText.summary));
  if(n.scopeChanged)card.append(el('p','Prerequisite scope changed. Review and recapture only after validating the decision.','blocked'));
  memoryLinks(card,'Note roots',n.rootIds);memoryLinks(card,'Changed resources',n.changedResources);memoryLinks(card,'Missing resources',n.missingResources);
  const details=el('details'),summary=el('summary','Reviewed prerequisite coverage');details.append(summary);memoryLinks(details,'Reviewed resources',n.coveredResourceIds);card.append(details);
  return card;
 });
 replace($('memory-list'),...(cards.length?cards:[el('p','No notes match these filters.','empty')]));
}
memoryStatus.addEventListener('change',renderMemory);memoryResource.addEventListener('change',renderMemory);renderMemory();
`;

type MemoryCheck=Awaited<ReturnType<typeof checkWorkspaceHandoffScope>>['check'];
type InspectorMemory=Pick<MemoryCheck,'handoffId'|'basedOn'|'current'|'allFresh'|'checkedFiles'|'notes'|'freshNotes'>&{includeFreshProse:boolean};

/** Export the exact checked memory status to offline Studio. Note prose is
 * omitted by default; only explicitly opted-in fresh prose can enter HTML. */
export async function generateWorkspaceMemoryInspectorHtml(bytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[],artifact:unknown,
  options:{includeFreshProse?:boolean}={}){
  const {bundle,report,check}=await checkWorkspaceHandoffScope(bytes,selections,artifact);
  const includeFreshProse=options.includeFreshProse===true;
  const memory:InspectorMemory={handoffId:check.handoffId,basedOn:check.basedOn,current:check.current,allFresh:check.allFresh,
    checkedFiles:check.checkedFiles,notes:check.notes,freshNotes:includeFreshProse?check.freshNotes:[],includeFreshProse};
  const html=renderWorkspaceInspectorHtml({...createWorkspaceInspectorModel(bundle.plan,bundle.selections,bundle.navigation),freshness:report,memory});
  return {html,report:{handoffId:memory.handoffId,checkedFiles:memory.checkedFiles,allFresh:memory.allFresh,
    noteCount:memory.notes.length,fresh:memory.notes.filter(n=>n.status==='fresh').length,
    stale:memory.notes.filter(n=>n.status==='stale').length,missing:memory.notes.filter(n=>n.status==='missing').length,
    includesFreshProse:includeFreshProse,verifiedLive:false as const}};
}

const sha=(value:string)=>createHash('sha256').update(value).digest('base64');
const embeddedJson=(value:unknown)=>JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,c=>('\u005c'+'u'+c.charCodeAt(0).toString(16).padStart(4,'0')));

/** Self-contained local visual report of explicitly selected module graphs; no dynamic data execution. */
export function generateWorkspaceInspectorHtml(plan:unknown,selections:readonly WorkspaceSelection[],navigation:readonly WorkspaceNavigationSelection[]=[]):string{
  return renderWorkspaceInspectorHtml(createWorkspaceInspectorModel(plan,selections,navigation));
}
/** Compare two explicitly supplied reviewed bundles before creating an offline local visual report. */
export function generateWorkspaceRevisionInspectorHtml(before:Uint8Array,after:Uint8Array):string{
  const revision=compareWorkspaceBundles(before,after),current=parseWorkspaceBundle(after);
  return renderWorkspaceInspectorHtml({...createWorkspaceInspectorModel(current.plan,current.selections,current.navigation),revision});
}
/** Show the same pinned task report as CLI/MCP, without browser-side graph recomputation. */
export function generateWorkspaceTaskInspectorHtml(current:Uint8Array,rootIds:readonly string[],baseline?:Uint8Array):string{
  const bundle=parseWorkspaceBundle(current);
  const taskScope=bundle.view.taskScope({rootIds:[...rootIds],maxRows:32,maxBytes:8192,maxTokens:2048});
  const revision=baseline?compareWorkspaceBundles(baseline,current):undefined;
  return renderWorkspaceInspectorHtml({...createWorkspaceInspectorModel(bundle.plan,bundle.selections,bundle.navigation),taskScope,...(revision?{revision}:{})});
}
/** Check explicitly selected local inputs, then freeze the result into a local
 * HTML report. A blocked report remains useful for diagnosis. */
export async function generateWorkspaceFreshnessInspectorHtml(bytes:Uint8Array,selections:readonly WorkspaceFreshnessSelection[],
  options:{allowPartialCoverage?:boolean}={}){
  const owned=Buffer.from(bytes),bundle=parseWorkspaceBundle(owned);
  const freshness=await checkWorkspaceFreshness(owned,selections,options);
  return {html:renderWorkspaceInspectorHtml({...createWorkspaceInspectorModel(bundle.plan,bundle.selections,bundle.navigation),freshness}),report:freshness};
}
function renderWorkspaceInspectorHtml(model:ReturnType<typeof createWorkspaceInspectorModel>&{revision?:WorkspaceBundleDiff,taskScope?:WorkspaceOutput<'get_workspace_task_scope'>,freshness?:WorkspaceFreshnessReport,memory?:InspectorMemory}):string{
  const revision=!!model.revision,task=!!model.taskScope,freshness=!!model.freshness,memory=!!model.memory;
  const data=embeddedJson(model),script=SCRIPT+(revision?REVISION_SCRIPT:'')+(task?TASK_SCRIPT:'')+(freshness?FRESH_SCRIPT:'')+(memory?MEMORY_SCRIPT:''),styles=STYLES+(revision?REVISION_STYLES:'')+(task?TASK_STYLES:'')+(freshness?FRESH_STYLES:'')+(memory?MEMORY_STYLES:'');
  const html=`<!doctype html>
<html lang="en" data-theme="dark">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${sha(script)}'; style-src 'sha256-${sha(styles)}'; connect-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none'">
<title>SimContext Workspace Inspector</title>
<style>${styles}</style></head>
<body><main class="shell">
<header class="header"><div><p class="eyebrow">SimContext · Workspace inspector</p><h1 id="workspace-title"></h1><p id="scope-label" class="muted"></p></div><button id="theme" class="theme" type="button" aria-pressed="false">Light mode</button></header>
<section class="stats" aria-label="Reviewed workspace coverage">
<div class="stat"><span>Selected modules</span><b id="modules-count"></b><small>Explicit snapshot pins</small></div>
<div class="stat"><span>Selected resources</span><b id="resources-count"></b><small id="ready-count"></small></div>
<div class="stat"><span>Cross-module links</span><b id="links-count"></b><small>Reviewed declarations</small></div>
<div class="stat"><span>Blocked resources</span><b id="blocked-count"></b><small><span id="health-label" class="pill"></span></small></div>
</section><div id="warning" class="warning" role="status" hidden></div>
${freshness?FRESH_MARKUP+'\n':''}${memory?MEMORY_MARKUP+'\n':''}${revision?REVISION_MARKUP+'\n':''}${task?TASK_MARKUP+'\n':''}<div class="layout"><aside class="panel" aria-label="Workspace navigation">
<section class="section"><div class="section-head"><h2>Modules</h2><span class="muted">Pinned</span></div><div id="module-list" class="module-list"></div></section>
<section class="section"><div class="section-head"><h2>Resources</h2></div><div class="controls"><label for="search" class="section-label">Find</label><input id="search" type="search" placeholder="Module / resource" autocomplete="off"><button id="clear" class="small-btn" type="button">Clear</button></div><p id="result-count" class="result-count" aria-live="polite"></p><div id="resource-list" class="resource-list" aria-label="Matching resources"></div></section>
</aside><article class="panel" aria-label="Selected resource details">
<section class="section"><div class="selection"><div><p class="section-label">Selected resource</p><h2 id="selected-title" tabindex="-1"></h2><p class="selection-meta" id="selected-meta"></p></div><div class="selection-actions"><button id="jump-declarations" class="small-btn" type="button" hidden>View declarations</button><span class="pill" id="selected-status"></span></div></div></section>
<section class="section"><div class="section-head"><h2>Dependency map</h2><span class="muted">Direct declared neighbors</span></div><p class="section-help">Select a node to inspect its own links. Scroll the diagram horizontally on smaller screens.</p>
<div class="graph-scroller" tabindex="0" aria-label="Scrollable dependency diagram"><svg id="graph" class="graph" width="850" height="260" aria-label="Selected resource and its direct dependency neighborhood"></svg></div>
<div class="legend"><span><strong>Arrow:</strong> consumer → prerequisite</span><span id="graph-extra"></span></div><div id="details" class="details"></div></section>
<section class="section declaration-panel" id="declaration-panel" hidden><div class="section-head"><h2>Reviewed declarations</h2><span class="pill">Static index</span></div>
<p id="declaration-coverage" class="muted"></p><p class="section-help">Search names and class-qualified names. Relative locations are reviewed metadata, not current file verification; selecting a declaration inspects its graph resource.</p>
<div class="decl-controls"><div><label for="declaration-query">Find declarations</label><input id="declaration-query" type="search" placeholder="Function, class or method" maxlength="120" autocomplete="off"></div><div><label for="declaration-scope">Indexed scope</label><select id="declaration-scope"><option value="selected">Selected resource</option><option value="all">All indexed resources</option></select></div></div>
<p id="declaration-selection" class="muted"></p><div class="section-head"><span id="declaration-count" class="result-count" aria-live="polite"></span><div class="controls"><button id="decl-prev" class="small-btn" type="button">Previous</button><button id="decl-next" class="small-btn" type="button">Next</button></div></div><div id="declaration-list" class="decl-list" aria-label="Reviewed declarations"></div>
<details class="decl-pins"><summary>Reviewed source artifact pins and coverage</summary><ul id="declaration-bindings"></ul></details></section>
<section class="section"><div class="section-head"><h2>Graph diagnostics</h2></div><p id="diag-count" class="muted"></p><ul id="diagnostics" class="diagnostics"></ul><p id="diag-note" class="section-note"></p></section>
</article></div>
<footer class="provenance"><span>Static reviewed graph only · No live server or source reads · No network.</span><span>Plan: <code id="plan-id"></code></span></footer>
<noscript>This local inspector requires JavaScript for interactive navigation. Use the CLI workspace check for a text report.</noscript>
</main><script type="application/json" id="workspace-data">${data}</script><script>${script}</script></body></html>`;
  if(Buffer.byteLength(html,'utf8')>512*1024)throw new Error('Workspace inspector exceeds the local HTML size limit.');
  return html;
}

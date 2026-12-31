import type {ProjectResource, ResourceGraph} from '../contracts/index.js';

/** Bounded deterministic dependency analysis; dependency lists point from consumer to prerequisite. */
export function analyzeGraph(resources: readonly ProjectResource[]): ResourceGraph {
  const map = new Map(resources.map(r=>[r.id,r]));
  if(map.size!==resources.length) throw new Error('Duplicate resource IDs.');
  const ids=[...map.keys()].sort();
  const missing:ResourceGraph['missing']=[], duplicates:ResourceGraph['duplicates']=[];
  const deps=new Map<string,string[]>();
  for(const id of ids) {
    const observed=new Set<string>(), repeated=new Set<string>();
    for(const dep of map.get(id)!.dependencies) {
      if(observed.has(dep)) repeated.add(dep);
      observed.add(dep);
    }
    for(const dep of [...repeated].sort()) duplicates.push({resourceId:id,dependencyId:dep});
    const list=[...observed].sort();
    for(const dep of list) if(!map.has(dep)) missing.push({resourceId:id,dependencyId:dep});
    deps.set(id,list);
  }
  // Tarjan strongly connected components distinguish cycles from their downstream dependants.
  const index=new Map<string,number>(), low=new Map<string,number>(), stack:string[]=[];
  const onStack=new Set<string>(), cycles:string[][]=[];
  let counter=0;
  function visit(id:string) {
    index.set(id,counter);low.set(id,counter++);stack.push(id);onStack.add(id);
    for(const dep of deps.get(id)!) {
      if(!map.has(dep)) continue;
      if(!index.has(dep)) {visit(dep);low.set(id,Math.min(low.get(id)!,low.get(dep)!));}
      else if(onStack.has(dep)) low.set(id,Math.min(low.get(id)!,index.get(dep)!));
    }
    if(low.get(id)===index.get(id)) {
      const component:string[]=[];
      let current:string;
      do {current=stack.pop()!;onStack.delete(current);component.push(current);} while(current!==id);
      if(component.length>1 || deps.get(id)!.includes(id)) cycles.push(component.sort());
    }
  }
  for(const id of ids) if(!index.has(id)) visit(id);
  cycles.sort((a,b)=>a[0]!<b[0]!?-1:a[0]!>b[0]!?1:0);
  const loadOrder:string[]=[], settled=new Set<string>();
  // Deterministic topological walk; callers enforce bounded manifest/workspace limits.
  while(true) {
    const next=ids.find(id=>!settled.has(id)&&deps.get(id)!.every(dep=>settled.has(dep)));
    if(!next) break;
    loadOrder.push(next);settled.add(next);
  }
  return {valid:missing.length===0&&duplicates.length===0&&cycles.length===0,
    resourceCount:ids.length,loadOrder,blocked:ids.filter(id=>!settled.has(id)),missing,duplicates,cycles};
}

/** Scope of explicitly reviewed roots, including prerequisite IDs absent from the resource list. */
export function prerequisiteScope(resources:readonly ProjectResource[],roots:readonly string[]) {
  const map=new Map(resources.map(r=>[r.id,r]));
  const visited=new Set<string>(), missing=new Set<string>(), queue=[...roots];
  for(let i=0;i<queue.length;i++){
    const id=queue[i]!;
    if(visited.has(id)) continue;
    visited.add(id);
    const resource=map.get(id);
    if(!resource){missing.add(id);continue;}
    queue.push(...resource.dependencies);
  }
  const present=[...visited].filter(id=>map.has(id)).sort();
  return {present,missing:[...missing].sort(),valid:missing.size===0 && analyzeGraph(present.map(id=>map.get(id)!)).valid};
}

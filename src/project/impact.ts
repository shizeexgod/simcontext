import type { ProjectResource } from '../contracts/index.js';

export interface ImpactResult {
  changed: string;
  directlyAffected: string[];
  transitivelyAffected: string[];
  allAffected: string[];
}

/**
 * Given a resource id that will change, return resources that depend on it
 * (directly and transitively). Dependency edges point from consumer to prerequisite.
 */
export function analyzeImpact(
  resources: readonly ProjectResource[],
  changedId: string
): ImpactResult {
  const byId = new Map(resources.map(r => [r.id, r]));
  if (!byId.has(changedId)) {
    return { changed: changedId, directlyAffected: [], transitivelyAffected: [], allAffected: [] };
  }

  // reverse edges: prerequisite -> consumers
  const consumers = new Map<string, string[]>();
  for (const r of resources) {
    for (const dep of r.dependencies) {
      const list = consumers.get(dep) ?? [];
      list.push(r.id);
      consumers.set(dep, list);
    }
  }

  const directly = [...(consumers.get(changedId) ?? [])].sort();
  const seen = new Set<string>([changedId, ...directly]);
  const queue = [...directly];
  const transitive: string[] = [];

  while (queue.length) {
    const id = queue.shift()!;
    for (const next of consumers.get(id) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      transitive.push(next);
      queue.push(next);
    }
  }
  transitive.sort();

  const allAffected = [...directly, ...transitive].sort();
  return { changed: changedId, directlyAffected: directly, transitivelyAffected: transitive, allAffected };
}

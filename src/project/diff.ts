import type { ProjectManifest, ProjectResource, ResourceGraph } from '../contracts/index.js';
import { analyzeGraph } from './graph.js';
import { analyzeImpact } from './impact.js';
import { manifestIdentity, type Snapshot } from './manifest.js';

type Doc = ProjectManifest['documentation'][number];
type DocKey = Pick<Doc, 'id' | 'language'>;
type ResourceField = 'kind' | 'version' | 'description' | 'dependencies';

export interface SnapshotDiff {
  schema: 'simcontext-snapshot-diff/v1';
  projectId: string;
  beforeSnapshotId: string;
  afterSnapshotId: string;
  snapshotChanged: boolean;
  semanticChanges: boolean;
  resources: {
    added: string[];
    removed: string[];
    modified: { id: string; fields: ResourceField[]; addedDependencies: string[]; removedDependencies: string[] }[];
  };
  documentation: {
    added: DocKey[];
    removed: DocKey[];
    modified: (DocKey & { fields: ('title' | 'excerpt')[] })[];
  };
  projectFields: ('name' | 'sdkVersion')[];
  configFields: ('name' | 'tickRate' | 'maxPlayers' | 'resources')[];
  policyFields: ('tickRate' | 'maxPlayers')[];
  graph: { before: ResourceGraph; after: ResourceGraph; newlyBlocked: string[]; recovered: string[] };
  impact: {
    roots: string[];
    affected: string[];
    byResource: { id: string; before: string[]; after: string[] }[];
  };
}

export class SnapshotComparisonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotComparisonError';
  }
}

const json = (value: unknown) => JSON.stringify(value);
const sorted = (values: readonly string[]) => [...values].sort();
const unique = (values: readonly string[]) => [...new Set(values)].sort();
const difference = (left: readonly string[], right: readonly string[]) => {
  const exclude = new Set(right);
  return unique(left.filter(x => !exclude.has(x)));
};
const resourceMap = (resources: readonly ProjectResource[]) => new Map(resources.map(r => [r.id, r]));
const docKey = (doc: Doc) => ({ id: doc.id, language: doc.language });
const docMap = (docs: readonly Doc[]) => new Map(docs.map(d => [`${d.language}:${d.id}`, d]));

/** Compare two reviewed, same-project local manifests. No filesystem or live calls. */
export function compareSnapshots(before: Snapshot, after: Snapshot): SnapshotDiff {
  if (manifestIdentity(before.manifest) !== before.snapshotId || manifestIdentity(after.manifest) !== after.snapshotId)
    throw new SnapshotComparisonError('Snapshot identity does not match its validated content.');
  const a = before.manifest, b = after.manifest;
  if (a.project.id !== b.project.id || a.project.example !== b.project.example)
    throw new SnapshotComparisonError('Choose two snapshots of the same project with matching example status.');

  const left = resourceMap(a.resources), right = resourceMap(b.resources);
  const added = difference([...right.keys()], [...left.keys()]);
  const removed = difference([...left.keys()], [...right.keys()]);
  const modified: SnapshotDiff['resources']['modified'] = [];
  for (const id of sorted([...left.keys()])) {
    const old = left.get(id)!, next = right.get(id);
    if (!next) continue;
    const fields: ResourceField[] = [];
    for (const field of ['kind','version','description'] as const)
      if (old[field] !== next[field]) fields.push(field);
    // Order has no graph meaning, but duplicate edges remain significant.
    if (json(sorted(old.dependencies)) !== json(sorted(next.dependencies))) fields.push('dependencies');
    if (fields.length) modified.push({
      id, fields, addedDependencies: difference(next.dependencies, old.dependencies),
      removedDependencies: difference(old.dependencies, next.dependencies),
    });
  }
  const docsA = docMap(a.documentation), docsB = docMap(b.documentation);
  const documentation: SnapshotDiff['documentation'] = {
    added: difference([...docsB.keys()], [...docsA.keys()]).map(key => docKey(docsB.get(key)!)),
    removed: difference([...docsA.keys()], [...docsB.keys()]).map(key => docKey(docsA.get(key)!)),
    modified: [],
  };
  for (const key of sorted([...docsA.keys()])) {
    const old = docsA.get(key)!, next = docsB.get(key);
    if (!next) continue;
    const fields = (['title','excerpt'] as const).filter(field => old[field] !== next[field]);
    if (fields.length) documentation.modified.push({ ...docKey(next), fields });
  }

  const projectFields = (['name','sdkVersion'] as const).filter(field => a.project[field] !== b.project[field]);
  const configFields: SnapshotDiff['configFields'] = (['name','tickRate','maxPlayers'] as const)
    .filter(field => a.config[field] !== b.config[field]);
  const normalizeSelection = (selection?: readonly string[]) => selection === undefined ? undefined : sorted(selection);
  if (json(normalizeSelection(a.config.resources)) !== json(normalizeSelection(b.config.resources))) configFields.push('resources');
  const policyFields = (['tickRate','maxPlayers'] as const)
    .filter(field => json(a.policy[field]) !== json(b.policy[field]));

  const graphA = analyzeGraph(a.resources), graphB = analyzeGraph(b.resources);
  const roots = unique([...added,...removed,...modified.map(r => r.id)]);
  const byResource = roots.map(id => ({
    id, before: unique(analyzeImpact(a.resources, id).allAffected),
    after: unique(analyzeImpact(b.resources, id).allAffected),
  }));
  const affected = difference(byResource.flatMap(r=>[...r.before,...r.after]), roots);
  const semanticChanges = roots.length > 0 ||
    documentation.added.length + documentation.removed.length + documentation.modified.length > 0 ||
    projectFields.length + configFields.length + policyFields.length > 0;

  return {
    schema: 'simcontext-snapshot-diff/v1', projectId: a.project.id,
    beforeSnapshotId: before.snapshotId, afterSnapshotId: after.snapshotId,
    snapshotChanged: before.snapshotId !== after.snapshotId, semanticChanges,
    resources: { added, removed, modified }, documentation, projectFields, configFields, policyFields,
    graph: { before: graphA, after: graphB, newlyBlocked: difference(graphB.blocked, graphA.blocked), recovered: difference(graphA.blocked, graphB.blocked).filter(id => right.has(id)) },
    impact: { roots, affected, byResource },
  };
}

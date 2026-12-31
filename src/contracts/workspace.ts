import { z } from 'zod';
import { ResourceId, Resource } from './index.js';

/** Separate workspace session contract; never expands manifest v1 or the normal tool list. */
export const WORKSPACE_CONTRACT_VERSION='1.0.0' as const;
export const WORKSPACE_TOOL_NAMES=['get_workspace_summary','search_workspace_resources','analyze_workspace_impact'] as const;
export const QualifiedWorkspaceId=z.string().max(97).regex(/^[a-z0-9][a-z0-9_-]{0,47}\/[a-z0-9][a-z0-9_-]{0,47}$/);
const hashId=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const count=z.number().int().min(0).max(128);
const edges=z.number().int().min(0).max(1408);
const budgets={
  maxRows:z.number().int().min(1).max(32).default(12),
  maxBytes:z.number().int().min(128).max(8192).default(4096),
  maxTokens:z.number().int().min(32).max(2048).default(700),
};
export const WorkspaceInputs={
  get_workspace_summary:z.strictObject(budgets),
  search_workspace_resources:z.strictObject({
    query:z.string().trim().min(1).max(97).regex(/^[a-zA-Z0-9_/-]+$/),
    moduleIds:z.array(ResourceId).min(1).max(8).refine(ids=>new Set(ids).size===ids.length,'Use distinct module IDs.').optional(),
    ...budgets,
  }),
  analyze_workspace_impact:z.strictObject({resourceId:QualifiedWorkspaceId,...budgets}),
} as const;
const provenance={
  source:z.literal('reviewed-workspace'),contractVersion:z.literal(WORKSPACE_CONTRACT_VERSION),
  workspace:z.strictObject({id:ResourceId,example:z.boolean()}),workspacePlanId:hashId,verifiedLive:z.literal(false),
  selectedModules:z.number().int().min(2).max(8),selectedResources:count,graphValid:z.boolean(),
};
const projection={
  matchedRows:count,returnedRows:count.max(32),truncated:z.boolean(),
  projectedBytes:z.number().int().min(2).max(8192),exactTokens:z.number().int().min(1).max(2048),tokenMethod:z.literal('cl100k_base'),
};
const GraphHealth=z.strictObject({
  declaredInterModuleLinks:count,declaredGraphEdges:edges,loadableResources:count,blockedResources:count,
  missingDependencyCount:edges,duplicateDependencyCount:edges,cycleCount:count,missingConsumerCount:count,
});
const ModuleRow=z.strictObject({id:ResourceId,projectId:ResourceId,snapshotId:hashId,resourceCount:count,blockedCount:count});
const ResourceRow=z.strictObject({qualifiedId:QualifiedWorkspaceId,moduleId:ResourceId,resourceId:ResourceId,kind:Resource.shape.kind,blocked:z.boolean()});
const ImpactRelation=z.enum(['direct-prerequisite','direct-dependent','transitive-prerequisite','transitive-dependent']);
const ImpactRow=z.strictObject({qualifiedId:QualifiedWorkspaceId,relation:ImpactRelation});
export const WorkspaceOutputs={
  get_workspace_summary:z.strictObject({...provenance,health:GraphHealth,...projection,rows:z.array(ModuleRow).max(8)}),
  search_workspace_resources:z.strictObject({...provenance,...projection,rows:z.array(ResourceRow).max(32)}),
  analyze_workspace_impact:z.strictObject({...provenance,resourceId:QualifiedWorkspaceId,health:GraphHealth,
    impact:z.strictObject({
      totals:z.strictObject({directPrerequisites:count,transitivePrerequisites:count,directDependents:count,transitiveDependents:count}),
      ...projection,rows:z.array(ImpactRow).max(32),
    }).nullable(),
  }),
} as const;
export type WorkspaceToolName=typeof WORKSPACE_TOOL_NAMES[number];
export type WorkspaceInput<N extends WorkspaceToolName>=z.output<typeof WorkspaceInputs[N]>;
export type WorkspaceOutput<N extends WorkspaceToolName>=z.output<typeof WorkspaceOutputs[N]>;

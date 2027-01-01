import { z } from 'zod';
import { ResourceId, Resource, SourceDeclarationQuery, ReviewedRelativePath, SourceDeclarationSymbol } from './index.js';

/** Separate workspace session contract; never expands manifest v1 or the normal tool list. */
export const WORKSPACE_CONTRACT_VERSION='1.0.0' as const;
export const WORKSPACE_TOOL_NAMES=['get_workspace_summary','search_workspace_resources','analyze_workspace_impact'] as const;
export const OPTIONAL_WORKSPACE_TOOL_NAMES=['search_workspace_declarations','get_workspace_revision_brief','get_workspace_task_scope','search_workspace_task_declarations','get_workspace_task_memory'] as const;
export const ALL_WORKSPACE_TOOL_NAMES=[...WORKSPACE_TOOL_NAMES,...OPTIONAL_WORKSPACE_TOOL_NAMES] as const;
export const QualifiedWorkspaceId=z.string().max(97).regex(/^[a-z0-9][a-z0-9_-]{0,47}\/[a-z0-9][a-z0-9_-]{0,47}$/);
const hashId=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const count=z.number().int().min(0).max(128);
const edges=z.number().int().min(0).max(1408);
const budgets={
  maxRows:z.number().int().min(1).max(32).default(12),
  maxBytes:z.number().int().min(128).max(8192).default(4096),
  maxTokens:z.number().int().min(32).max(2048).default(700),
};
const TaskRoots=z.array(QualifiedWorkspaceId).min(1).max(8).refine(ids=>new Set(ids).size===ids.length,'Use distinct task roots.');
const TaskCategory=z.enum(['all','roots','prerequisites','dependents','both']);
export const WorkspaceInputs={
  get_workspace_summary:z.strictObject(budgets),
  search_workspace_resources:z.strictObject({
    query:z.string().trim().min(1).max(97).regex(/^[a-zA-Z0-9_/-]+$/),
    moduleIds:z.array(ResourceId).min(1).max(8).refine(ids=>new Set(ids).size===ids.length,'Use distinct module IDs.').optional(),
    ...budgets,
  }),
  search_workspace_declarations:z.strictObject({
    query:SourceDeclarationQuery,
    moduleIds:z.array(ResourceId).min(1).max(8).refine(ids=>new Set(ids).size===ids.length,'Use distinct module IDs.').optional(),
    resourceIds:z.array(QualifiedWorkspaceId).min(1).max(8).refine(ids=>new Set(ids).size===ids.length,'Use distinct qualified resource IDs.').optional(),
    ...budgets,
  }),
  get_workspace_revision_brief:z.strictObject({category:z.enum(['all','roots','before-impact','after-impact','source']).default('all'),...budgets}),
  analyze_workspace_impact:z.strictObject({resourceId:QualifiedWorkspaceId,...budgets}),
  get_workspace_task_scope:z.strictObject({
    rootIds:TaskRoots,
    ...budgets,
  }),
  search_workspace_task_declarations:z.strictObject({rootIds:TaskRoots,category:TaskCategory.default('all'),query:SourceDeclarationQuery,...budgets}),
  get_workspace_task_memory:z.strictObject({rootIds:TaskRoots,...budgets}),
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
const TaskScopeRow=z.strictObject({
  qualifiedId:QualifiedWorkspaceId,kind:Resource.shape.kind,
  relation:z.enum(['prerequisite','dependent','both']),
  directPrerequisite:z.boolean(),directDependent:z.boolean(),indexed:z.boolean(),
});
const IndexBinding=z.strictObject({moduleId:ResourceId,projectId:ResourceId,snapshotId:hashId,inventoryId:hashId,indexId:hashId,
  parserVersion:z.enum(['5.9.3','csharp-wasm-0.3.1']),fileCount:z.number().int().min(1).max(64),resourceCount:z.number().int().min(1).max(32),
  declarationCount:z.number().int().min(0).max(256)});
const declarationFields={moduleId:ResourceId,qualifiedResourceId:QualifiedWorkspaceId,fileId:ResourceId,resourceId:ResourceId,
  path:ReviewedRelativePath,language:z.enum(['typescript','javascript','csharp']),...SourceDeclarationSymbol.shape};
const DeclarationRow=z.strictObject(declarationFields).refine(s=>s.endLine>=s.startLine,'Invalid declaration span.');
const TaskDeclarationRow=z.strictObject({...declarationFields,relation:z.enum(['root','prerequisite','dependent','both'])})
  .refine(s=>s.endLine>=s.startLine,'Invalid declaration span.');
const SourceRevisionStatus=z.enum(['changed','coverage-changed','matching-selected','uncovered-before','uncovered-after','uncovered-both']);
const fileCount=z.number().int().min(0).max(64);
const RevisionRow=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('root'),qualifiedId:QualifiedWorkspaceId,selectionChanged:z.literal(true).optional()}),
  z.strictObject({kind:z.literal('impact'),side:z.enum(['before','after']),relation:z.enum(['direct-dependent','transitive-dependent']),qualifiedId:QualifiedWorkspaceId}),
  z.strictObject({kind:z.literal('source-evidence'),qualifiedId:QualifiedWorkspaceId,status:SourceRevisionStatus,
    beforeFiles:fileCount,afterFiles:fileCount,matchedFiles:fileCount,beforeOnly:fileCount,afterOnly:fileCount,contentChanged:fileCount,locationChanged:fileCount}),
]);
const RevisionImpact=z.strictObject({presentRoots:count,directCount:count,transitiveOnlyCount:count,totalAffected:count}).nullable();
const RevisionCoverage=z.strictObject({scope:z.literal('common-resources-reviewed-files-only'),commonResources:count,
  knownChangedResources:count,contentChangedFiles:z.number().int().min(0).max(512),locationChangedFiles:z.number().int().min(0).max(512),
  groups:z.array(z.strictObject({status:SourceRevisionStatus,count})).length(6)});
const RevisionInventoryPin=z.strictObject({moduleId:ResourceId,inventoryId:hashId,files:z.number().int().min(1).max(64)});
const RevisionInventoryEvidence=z.strictObject({scope:z.literal('complete-reviewed-resource-coverage'),
  before:z.array(RevisionInventoryPin).min(2).max(8),after:z.array(RevisionInventoryPin).min(2).max(8),
  selectionReviewRootCount:count,selectionChangesAreNotSourceEdits:z.literal(true),verifiedLive:z.literal(false)});
const MemoryRow=z.strictObject({id:ResourceId,kind:z.enum(['decision','handoff']),title:z.string().min(1).max(100),
  summary:z.string().min(1).max(800),rootIds:TaskRoots});
export const WorkspaceOutputs={
  get_workspace_task_memory:z.strictObject({
    source:z.literal('reviewed-workspace'),contractVersion:z.literal(WORKSPACE_CONTRACT_VERSION),
    evidence:z.literal('reviewed-memory-selected-byte-check-at-startup'),verifiedLive:z.literal(false),atomicWorkspaceCheck:z.literal(false),
    workspace:z.strictObject({id:ResourceId,example:z.boolean()}),bundleId:hashId,workspacePlanId:hashId,handoffId:hashId,
    checkedFiles:z.number().int().min(1).max(512),rootIds:TaskRoots,relevantNotes:z.number().int().min(0).max(16),
    withheldStaleOrMissing:z.number().int().min(0).max(16),
    ...projection,rows:z.array(MemoryRow).max(16),
  }),
  get_workspace_summary:z.strictObject({...provenance,health:GraphHealth,...projection,rows:z.array(ModuleRow).max(8)}),
  search_workspace_resources:z.strictObject({...provenance,...projection,rows:z.array(ResourceRow).max(32)}),
  search_workspace_declarations:z.strictObject({...provenance,evidence:z.literal('reviewed-static-syntax-indexes'),
    indexedModules:z.number().int().min(1).max(8),indexedResources:count,indexedFiles:z.number().int().min(1).max(512),
    indexedDeclarations:z.number().int().min(0).max(2048),bindings:z.array(IndexBinding).min(1).max(8),
    searchedModuleIds:z.array(ResourceId).max(8),searchedIndexedResources:count,
    unindexedRequestedResourceIds:z.array(QualifiedWorkspaceId).max(8),
    ...projection,matchedRows:z.number().int().min(0).max(2048),rows:z.array(DeclarationRow).max(32),
  }),
  get_workspace_revision_brief:z.strictObject({
    source:z.literal('reviewed-workspace'),contractVersion:z.literal(WORKSPACE_CONTRACT_VERSION),
    evidence:z.literal('reviewed-workspace-bundle-comparison'),verifiedLive:z.literal(false),
    workspace:z.strictObject({id:ResourceId,example:z.boolean()}),
    beforeBundleId:hashId,afterBundleId:hashId,beforePlanId:hashId,afterPlanId:hashId,
    graph:z.strictObject({beforeValid:z.boolean(),afterValid:z.boolean(),beforeBlocked:count,afterBlocked:count}),
    resources:z.strictObject({before:count,after:count,added:count,removed:count,modified:count}),
    rootCount:z.number().int().min(0).max(256),beforeImpact:RevisionImpact,afterImpact:RevisionImpact,sourceCoverage:RevisionCoverage,inventoryEvidence:RevisionInventoryEvidence.optional(),
    category:z.enum(['all','roots','before-impact','after-impact','source']),
    comparisonSampleLimit:z.literal(24),availableSampleRows:z.number().int().min(0).max(640),
    comparisonTruncated:z.boolean(),budgetTruncated:z.boolean(),
    ...projection,matchedRows:z.number().int().min(0).max(640),rows:z.array(RevisionRow).max(32),
  }),
  search_workspace_task_declarations:z.strictObject({...provenance,evidence:z.literal('reviewed-task-scoped-static-syntax-indexes'),
    rootIds:TaskRoots,category:TaskCategory,indexBindings:z.array(IndexBinding).min(1).max(8),health:GraphHealth,
    search:z.strictObject({scopeResources:count,indexedScopeResources:count,unindexedScopeResources:count,
      ...projection,matchedRows:z.number().int().min(0).max(2048),rows:z.array(TaskDeclarationRow).max(32)}).nullable(),
  }),
  get_workspace_task_scope:z.strictObject({...provenance,evidence:z.literal('reviewed-workspace-multi-root-scope'),
    roots:z.array(z.strictObject({qualifiedId:QualifiedWorkspaceId,kind:Resource.shape.kind,indexed:z.boolean()})).min(1).max(8),
    indexBindings:z.array(IndexBinding).max(8),health:GraphHealth,
    scope:z.strictObject({
      totals:z.strictObject({prerequisiteOnly:count,dependentOnly:count,both:count,directPrerequisites:count,directDependents:count,
        uniqueRelated:count,includingRoots:count,indexedIncludingRoots:count}),
      ...projection,rows:z.array(TaskScopeRow).max(32),
    }).nullable(),
  }),
  analyze_workspace_impact:z.strictObject({...provenance,resourceId:QualifiedWorkspaceId,health:GraphHealth,
    impact:z.strictObject({
      totals:z.strictObject({directPrerequisites:count,transitivePrerequisites:count,directDependents:count,transitiveDependents:count}),
      ...projection,rows:z.array(ImpactRow).max(32),
    }).nullable(),
  }),
} as const;
export type WorkspaceToolName=typeof ALL_WORKSPACE_TOOL_NAMES[number];
export type WorkspaceInput<N extends WorkspaceToolName>=z.output<typeof WorkspaceInputs[N]>;
export type WorkspaceOutput<N extends WorkspaceToolName>=z.output<typeof WorkspaceOutputs[N]>;

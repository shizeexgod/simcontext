export { CONTRACT_VERSION, MANIFEST_VERSION, TOOL_NAMES, OPTIONAL_TOOL_NAMES, ALL_TOOL_NAMES, Inputs, Outputs, Manifest, AdapterError, Resource, Documentation, Config, ConfigPolicy, GraphResult } from './contracts/index.js';
export type { DevelopmentAdapter, DemoConfig, ProjectConfig, ProjectManifest, ProjectResource, ResourceGraph, SourceMode, Input, Output, ToolName } from './contracts/index.js';
export { DemoAdapter } from './adapters/demo.js';
export { SnapshotAdapter } from './adapters/snapshot.js';
export type { SnapshotHandoffOptions, SnapshotOptions } from './adapters/snapshot.js';
export { parseManifest, loadManifest, manifestIdentity, MAX_MANIFEST_BYTES } from './project/manifest.js';
export type { Snapshot } from './project/manifest.js';
export { analyzeGraph } from './project/graph.js';
export { createServer } from './mcp/server.js';

export { selectAdaptiveContext } from './context/adaptive.js';
export type { AdaptiveRequest, AdaptiveResult } from './context/adaptive.js';
export { countTokens, measureText } from './context/tokens.js';
export { scoreKeyword, scoreTfidf, buildIdf, rankResources } from './context/ranking.js';
export type { RankingMethod } from './context/ranking.js';
export { analyzeImpact } from './project/impact.js';
export type { ImpactResult } from './project/impact.js';
export { exportObsidianVault } from './obsidian/export.js';

export { compareSnapshots, SnapshotComparisonError } from './project/diff.js';
export type { SnapshotDiff } from './project/diff.js';
export { parseUnityExport, loadUnityExport } from './adapters/unity/reviewed-export.js';
export { captureHandoff, checkHandoff, parseHandoffJson } from './handoff/reviewed.js';
export type { ReviewedHandoff, HandoffStatus, HandoffRevisionStatus, HandoffReport } from './handoff/reviewed.js';

export { evaluateContext, formatContextEvaluation, parseContextEvaluationJson, compareContextEvaluations, formatContextComparison } from './context/evaluation.js';
export type { ContextEvaluationReport, ContextComparisonReport } from './context/evaluation.js';

export { captureSourceInventory, checkSourceInventory, parseSourceInventoryJson } from './source/inventory.js';
export type { SourceInventory, SourceInventoryCheck } from './source/inventory.js';

export { captureSourceNavigation, refreshSourceNavigation, searchSourceNavigation, parseSourceNavigationJson, SourceParserUnavailableError, CSharpParserUnavailableError } from './source/navigation.js';
export type { SourceNavigationIndex, SourceNavigationSearch } from './source/navigation.js';

export { checkWorkspacePlan, analyzeWorkspaceImpact, parseWorkspacePlanJson, createWorkspaceView } from './project/workspace.js';
export type { ReviewedWorkspacePlan, WorkspaceSelection, WorkspaceNavigationSelection, WorkspaceReport, WorkspaceImpactReport } from './project/workspace.js';

export { WORKSPACE_CONTRACT_VERSION, WORKSPACE_TOOL_NAMES, OPTIONAL_WORKSPACE_TOOL_NAMES, ALL_WORKSPACE_TOOL_NAMES, WorkspaceInputs, WorkspaceOutputs } from './contracts/workspace.js';
export type { WorkspaceToolName, WorkspaceInput, WorkspaceOutput } from './contracts/workspace.js';
export { createWorkspaceServer } from './mcp/workspace.js';

export { generateWorkspaceInspectorHtml, generateWorkspaceRevisionInspectorHtml, generateWorkspaceTaskInspectorHtml, generateWorkspaceFreshnessInspectorHtml, generateWorkspaceMemoryInspectorHtml } from './inspector/workspace.js';

export { serializeWorkspaceBundle, parseWorkspaceBundle, loadWorkspaceBundle, MAX_WORKSPACE_BUNDLE_BYTES } from './project/workspace-bundle.js';

export { compareWorkspaceBundles } from './project/workspace-diff.js';
export type { WorkspaceBundleDiff, WorkspaceRevisionInventories, WorkspaceRevisionInventorySelection } from './project/workspace-diff.js';

export { createWorkspaceRevisionBrief } from './project/revision-brief.js';

export { createWorkspaceTaskBrief, createGuardedWorkspaceTaskBrief, createGuardedWorkspaceMemoryTaskBrief } from './project/task-brief.js';
export { evaluateWorkspaceTaskBrief } from './project/task-evaluation.js';
export { exportWorkspaceObsidianVault, exportWorkspaceMemoryObsidianVault } from './obsidian/workspace.js';
export { captureUnityTextExport, UnityTextParserUnavailableError } from './adapters/unity/text-capture.js';
export { createUnitySourceSelection, prepareUnityContext } from './adapters/unity/prepare-context.js';
export { checkInstallation, DOCTOR_FEATURES } from './doctor/check.js';
export type { DoctorFeature } from './doctor/check.js';
export { parseUnityEditorCapture, compareUnityEvidence } from './adapters/unity/editor-capture.js';
export { prepareHostEvaluation, checkHostEvaluationArtifacts, evaluateHostReceipts } from './context/host-evaluation.js';
export { captureUnityAssetRevision, checkUnityAssetRevision, parseUnityAssetRevisionJson } from './adapters/unity/asset-revision.js';
export { createGuardedUnityContext, UnityGuardError } from './adapters/unity/guarded-context.js';
export { verifyUnityNativeFixture, UNITY_NATIVE_FIXTURE, verifyUnityNativeSceneFixture, UNITY_NATIVE_SCENE_FIXTURE, UNITY_NATIVE_MOVED_PREFAB } from './adapters/unity/native-acceptance.js';
export { checkGuardedManifest, createGuardedManifestContext, ManifestGuardError } from './adapters/guarded.js';
export { prepareGodotContext,loadGodotPreviousContext,type GodotPreparationOptions } from './adapters/godot/prepare-context.js';
export type { GuardedManifestCheck } from './adapters/guarded.js';

export { checkWorkspaceFreshness, createGuardedWorkspaceContext, WorkspaceFreshnessError } from './project/workspace-freshness.js';
export type { WorkspaceFreshnessReport, WorkspaceFreshnessSelection } from './project/workspace-freshness.js';

export { captureWorkspaceHandoff, checkWorkspaceHandoff, updateWorkspaceHandoff, createGuardedWorkspaceMemoryContext } from './project/workspace-handoff.js';
export type { ReviewedWorkspaceHandoff } from './project/workspace-handoff.js';

export { parseUnrealExport, loadUnrealExport, unrealPackageResourceId } from './adapters/unreal/reviewed-export.js';

export { evaluateWorkspaceTaskMemory } from './project/memory-evaluation.js';

export { prepareWorkspaceContext } from './project/prepare-workspace.js';
export type { WorkspacePreparationSelection, WorkspacePreparationOptions } from './project/prepare-workspace.js';

export { prepareUnityEditorContext } from './adapters/unity/prepare-editor-context.js';
export type { UnityEditorPreparationOptions } from './adapters/unity/prepare-editor-context.js';

export { normalizeHostUsage } from './context/host-usage.js';

export { prepareHostSmokeKit } from './context/host-smoke-kit.js';

export { checkGuardedGodotContext,createGuardedGodotContext } from './adapters/godot/guarded-context.js';

export { prepareUnrealContext,checkGuardedUnrealContext,createGuardedUnrealContext } from './adapters/unreal/prepared-context.js';

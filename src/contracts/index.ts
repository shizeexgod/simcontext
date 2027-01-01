import { z } from 'zod';

export const CONTRACT_VERSION = '0.4.0' as const;
export const MANIFEST_VERSION = 1 as const;
const MAX_RESOURCES = 32;
const MAX_DIRECT_DEPENDENCIES = 10;
export const TOOL_NAMES = [
  'get_project_info', 'search_sdk_docs', 'inspect_resource',
  'validate_project_config', 'get_dev_status', 'get_diagnostics', 'analyze_resource_graph', 'get_adaptive_context', 'analyze_impact', 'get_agent_briefing',
] as const;
/** Optional capabilities are advertised only by a loaded, validated local snapshot. */
export const OPTIONAL_TOOL_NAMES=['search_source_declarations'] as const;
export const ALL_TOOL_NAMES=[...TOOL_NAMES,...OPTIONAL_TOOL_NAMES] as const;
export type ToolName = typeof ALL_TOOL_NAMES[number];
export const SOURCE_MODES = ['synthetic-demo','local-manifest'] as const;
export type SourceMode = typeof SOURCE_MODES[number];

export const ResourceId = z.string().min(1).max(48).regex(/^[a-z0-9][a-z0-9_-]*$/);
// Portable relative names only. Do not normalize aliases into another path.
export const ReviewedRelativePath=z.string().min(1).max(240).refine(path=>
  !/[\\:<>|"*?\u0000-\u001f\u007f]/.test(path) && !/\p{Cs}/u.test(path) &&
  path.split('/').every(part=>part.length>0&&part.length<=128&&part!=='.'&&part!=='..'&&
    !/[. ]$/.test(part)&&!/^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?: *\.|$)/i.test(part)),
  'Use a canonical reviewed relative path.');
const symbolName=z.string().min(1).max(120).regex(/^#?[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u);
const Kind=z.enum(['function','class','interface','type','enum','variable','method','constructor','getter','setter','struct','record','delegate','property','field']);
export const SourceDeclarationSymbol=z.strictObject({
  name:symbolName,kind:Kind,container:symbolName.nullable(),exported:z.boolean(),
  startLine:z.number().int().min(1).max(1024*1024+1),endLine:z.number().int().min(1).max(1024*1024+1),
}).refine(s=>s.endLine>=s.startLine,'Invalid declaration span.');
export const SourceDeclarationQuery=z.string().trim().min(1).max(120).refine(q=>!/[\u0000-\u001f\u007f]/.test(q),'Invalid query.');
export const Language = z.enum(['en', 'ru', 'fr', 'de', 'vi', 'zh-Hans', 'zh-Hant', 'pt-BR', 'es']);
export const Level = z.enum(['info', 'warning', 'error']);
const safeText = (max: number) => z.string().max(max).refine(v => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v), 'Control characters are not allowed.');
export const Config = z.strictObject({
  name: safeText(64).optional(),
  tickRate: z.number().finite().optional(),
  maxPlayers: z.number().finite().optional(),
  resources: z.array(ResourceId).max(MAX_RESOURCES).optional(),
});
export const Resource = z.strictObject({
  id: ResourceId, kind: z.enum(['server-script','client-ui','shared','asset','configuration','service']),
  version: safeText(32), dependencies: z.array(ResourceId).max(MAX_DIRECT_DEPENDENCIES), description: safeText(200),
});
export const Documentation = z.strictObject({
  id: ResourceId, language: Language, title: safeText(100), excerpt: safeText(800),
});
const issue = z.strictObject({ code:safeText(64), field:safeText(64), message:safeText(300) });
const diagnostic = z.strictObject({
  code:safeText(64), level:Level, message:safeText(300), origin:safeText(80), timestamp:safeText(40).nullable(),
});
const Range = z.strictObject({min:z.number().int().min(1).max(100_000),max:z.number().int().min(1).max(100_000)})
  .refine(v=>v.min<=v.max,'Minimum must not exceed maximum.');
export const ConfigPolicy = z.strictObject({tickRate:Range,maxPlayers:Range});
export const Manifest = z.strictObject({
  manifestVersion:z.literal(MANIFEST_VERSION),
  project:z.strictObject({ id:ResourceId, name:safeText(100).min(1), sdkVersion:safeText(32), example:z.boolean() }),
  resources:z.array(Resource).max(MAX_RESOURCES),
  documentation:z.array(Documentation).max(64),
  config:Config,
  policy:ConfigPolicy,
}).superRefine((m,ctx)=>{
  if(new Set(m.resources.map(r=>r.id)).size!==m.resources.length) ctx.addIssue({code:'custom',path:['resources'],message:'Duplicate resource identifier.'});
  if(new Set(m.documentation.map(d=>d.language+':'+d.id)).size!==m.documentation.length) ctx.addIssue({code:'custom',path:['documentation'],message:'Duplicate documentation identifier in a language.'});
});
export type ProjectManifest = z.output<typeof Manifest>;
export type ProjectResource = z.output<typeof Resource>;
export type ProjectConfig = z.output<typeof Config>;
export type DemoConfig = ProjectConfig;

export const Inputs = {
  get_project_info:z.strictObject({}),
  search_sdk_docs:z.strictObject({query:z.string().trim().min(1).max(128), language:Language.default('en'), limit:z.number().int().min(1).max(10).default(5)}),
  inspect_resource:z.strictObject({resourceId:ResourceId}),
  validate_project_config:z.strictObject({config:Config.optional()}),
  get_dev_status:z.strictObject({}),
  get_diagnostics:z.strictObject({level:Level.optional(),limit:z.number().int().min(1).max(20).default(10)}),
  analyze_resource_graph:z.strictObject({}),
  get_adaptive_context:z.strictObject({
    query:z.string().trim().min(1).max(256),
    language:Language.optional(),
    maxResources:z.number().int().min(1).max(16).default(8),
    maxDocs:z.number().int().min(1).max(12).default(6),
    maxBytes:z.number().int().min(64).max(32_000).default(12_000),
    method:z.enum(['keyword-overlap','tfidf-lite']).default('keyword-overlap'),
  }),
  analyze_impact:z.strictObject({ resourceId: ResourceId }),
  search_source_declarations:z.strictObject({
    query:SourceDeclarationQuery,
    resourceIds:z.array(ResourceId).min(1).max(8).refine(ids=>new Set(ids).size===ids.length,'Use distinct resource IDs.').optional(),
    maxResults:z.number().int().min(1).max(20).default(8),
    maxBytes:z.number().int().min(128).max(8192).default(4096),
    maxTokens:z.number().int().min(32).max(2048).default(700),
  }),
  get_agent_briefing:z.strictObject({
    query:z.string().trim().min(1).max(256).optional(),
    method:z.enum(['keyword-overlap','tfidf-lite']).default('keyword-overlap'),
    handoff:z.strictObject({
      resourceIds:z.array(ResourceId).min(1).max(8).optional(),
      maxNotes:z.number().int().min(1).max(6).default(4),
      maxBytes:z.number().int().min(128).max(4096).default(2048),
      maxTokens:z.number().int().min(32).max(1024).default(500),
    }).optional(),
  }),
} as const;

export const GraphResult = z.strictObject({
  valid:z.boolean(),
  resourceCount:z.number().int().min(0).max(32),
  loadOrder:z.array(ResourceId).max(32),
  blocked:z.array(ResourceId).max(32),
  // All declared missing edges must fit the output, including the maximum bounded graph.
  missing:z.array(z.strictObject({resourceId:ResourceId,dependencyId:ResourceId})).max(MAX_RESOURCES * MAX_DIRECT_DEPENDENCIES),
  duplicates:z.array(z.strictObject({resourceId:ResourceId,dependencyId:ResourceId})).max(256),
  cycles:z.array(z.array(ResourceId).min(1).max(32)).max(32),
});
export type ResourceGraph = z.output<typeof GraphResult>;
function result<T extends z.ZodType>(data:T) {
  return z.strictObject({source:z.enum(SOURCE_MODES), example:z.boolean(),contractVersion:z.literal(CONTRACT_VERSION),
    snapshotId:z.string().regex(/^sha256:[a-f0-9]{64}$/),data});
}
export const Outputs = {
  get_project_info:result(z.strictObject({id:ResourceId,name:safeText(100),sdkVersion:safeText(32),capabilities:z.array(z.enum(ALL_TOOL_NAMES)).max(ALL_TOOL_NAMES.length),resources:z.array(Resource).max(32)})),
  search_sdk_docs:result(z.strictObject({language:Language,matches:z.array(Documentation).max(10)})),
  inspect_resource:result(Resource),
  validate_project_config:result(z.strictObject({schema:z.literal('project-config/v1'),valid:z.boolean(),issues:z.array(issue).max(40)})),
  get_dev_status:result(z.strictObject({state:z.literal('not-connected'),environment:z.enum(['synthetic','local-snapshot']),live:z.literal(false),detail:safeText(300)})),
  get_diagnostics:result(z.strictObject({entries:z.array(diagnostic).max(20),live:z.literal(false)})),
  analyze_resource_graph:result(GraphResult),
  get_adaptive_context:result(z.strictObject({
    query:z.string(),
    selectedResources:z.array(ResourceId).max(16),
    selectedDocs:z.array(z.strictObject({
      id:ResourceId, language:Language, title:safeText(100), excerpt:safeText(800)
    })).max(12),
    totalResources:z.number().int(),
    totalDocs:z.number().int(),
    estimatedBytes:z.number().int(),
    estimatedTokens:z.number().int(),
    exactTokens:z.number().int(),
    fullEstimatedBytes:z.number().int(),
    fullEstimatedTokens:z.number().int(),
    fullExactTokens:z.number().int(),
    savingsRatio:z.number(),
    tokenMethod:z.literal('cl100k_base'),
    provenance:z.strictObject({ method:z.string().max(64), queryTokens:z.array(z.string()).max(64) }),
  })),
  analyze_impact:result(z.strictObject({
    changed:ResourceId,
    directlyAffected:z.array(ResourceId).max(32),
    transitivelyAffected:z.array(ResourceId).max(32),
    allAffected:z.array(ResourceId).max(32),
  })),
  search_source_declarations:result(z.strictObject({
    schema:z.literal('simcontext-source-navigation-search/v1'),evidence:z.literal('reviewed-static-syntax-index'),
    project:z.strictObject({id:ResourceId,example:z.boolean()}),snapshotId:z.string().regex(/^sha256:[a-f0-9]{64}$/),
    inventoryId:z.string().regex(/^sha256:[a-f0-9]{64}$/),indexId:z.string().regex(/^sha256:[a-f0-9]{64}$/),parserVersion:z.enum(['5.9.3','csharp-wasm-0.3.1']),
    verifiedLive:z.literal(false),matched:z.number().int().min(0).max(256),returned:z.number().int().min(0).max(20),
    projectedBytes:z.number().int().min(2).max(8192),exactTokens:z.number().int().min(1).max(2048),tokenMethod:z.literal('cl100k_base'),
    matches:z.array(z.strictObject({fileId:ResourceId,resourceId:ResourceId,path:ReviewedRelativePath,language:z.enum(['typescript','javascript','csharp']),...SourceDeclarationSymbol.shape})
      .refine(s=>s.endLine>=s.startLine,'Invalid declaration span.')).max(20),
  })),
  get_agent_briefing:result(z.strictObject({
    projectName:safeText(100),
    resourceCount:z.number().int(),
    graphValid:z.boolean(),
    loadOrder:z.array(ResourceId).max(32),
    cycles:z.number().int(),
    missing:z.number().int(),
    topRisks:z.array(safeText(200)).max(8),
    suggestedResources:z.array(ResourceId).max(16),
    highestImpact:z.array(z.strictObject({
      resourceId:ResourceId,
      affectedCount:z.number().int().min(0).max(32),
    })).max(8),
    exactTokens:z.number().int().optional(),
    handoff:z.strictObject({
      status:z.enum(['not-loaded','loaded']),
      evidence:z.enum(['reviewed-snapshot-metadata-only','reviewed-snapshot-and-source-inventory']),
      sourceEvidence:z.strictObject({baselineInventoryId:z.string().regex(/^sha256:[a-f0-9]{64}$/),currentInventoryId:z.string().regex(/^sha256:[a-f0-9]{64}$/).nullable(),verified:z.literal(false)}).optional(),
      basedOnSnapshot:z.string().regex(/^sha256:[a-f0-9]{64}$/).nullable(),
      revisionStatus:z.enum(['not-loaded','not-recorded','unverified','same','changed']),
      revisionVerified:z.literal(false),
      notesAreUntrusted:z.literal(true),
      counts:z.strictObject({fresh:z.number().int().min(0).max(16),stale:z.number().int().min(0).max(16),missing:z.number().int().min(0).max(16),unverified:z.number().int().min(0).max(16)}),
      matchedNotes:z.number().int().min(0).max(16),
      notes:z.array(z.strictObject({id:ResourceId,kind:z.enum(['decision','handoff']),title:safeText(100),summary:safeText(800),resourceIds:z.array(ResourceId).min(1).max(8),sourceResourceIds:z.array(ResourceId).min(1).max(32).optional()})).max(6),
      projectedBytes:z.number().int().min(2).max(4096),
      exactTokens:z.number().int().min(1).max(1024),
      tokenMethod:z.literal('cl100k_base'),
    }).optional(),
    note:safeText(400),
  })),
} as const;
export type Input<N extends ToolName> = z.output<typeof Inputs[N]>;
export type Output<N extends ToolName> = z.output<typeof Outputs[N]>;

export class AdapterError extends Error {
  constructor(readonly code: 'not_supported'|'not_available'|'invalid_input'|'timeout', message:string) {super(message);this.name='AdapterError';}
}
/** Trusted in-process snapshot adapter. No untrusted plugin loading or live operations. */
export interface DevelopmentAdapter {
  readonly descriptor:{readonly id:string;readonly mode:SourceMode;readonly contractVersion:typeof CONTRACT_VERSION;readonly example:boolean;readonly snapshotId:string};
  readonly capabilities:readonly ToolName[];
  invoke<N extends ToolName>(name:N,input:Input<N>,signal:AbortSignal):Promise<Output<N>>;
}

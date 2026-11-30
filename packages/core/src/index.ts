import type { IncomingMessage, Server, ServerResponse } from "node:http";
import {
  defaultPageLoader,
  defaultSearchLoader,
} from "./adapters/http-loaders.ts";
import { sharpImageEncoder } from "./adapters/sharp-image-encoder.ts";
import {
  createGridlockHttpServer as createGridlockHttpServerController,
  handleGridlockHttpRequest as handleGridlockHttpRequestController,
  type GridlockHttpDeps as GridlockHttpControllerDeps,
} from "./controllers/http-server.ts";
import { ingestTdlrFiling as ingestTdlrFilingUseCase } from "./use-cases/ingest-tdlr-filing.ts";
import {
  evaluatePainterMilestoneGate as evaluatePainterMilestoneGateUseCase,
  type PainterMilestoneGateOutcome,
} from "./use-cases/painter-turn-runner.ts";
import {
  bootstrapCanvas as bootstrapCanvasUseCase,
  branchTimeline as branchTimelineUseCase,
  paintMilestoneDelta as paintMilestoneDeltaUseCase,
  type BootstrapCanvasInput,
  type BranchTimelineInput,
  type PainterUseCaseDeps,
  type PaintMilestoneDeltaInput,
} from "./use-cases/run-painter-agent.ts";
import {
  runScheduledSweepJob as runScheduledSweepJobUseCase,
  type ScheduledSweepJobInput,
  type ScheduledSweepJobUseCaseDeps,
} from "./use-cases/run-scheduled-sweep-job.ts";
import { runTdlrDiscoverySweep as runTdlrDiscoverySweepUseCase } from "./use-cases/run-tdlr-discovery.ts";
import type {
  GridlockRepository,
  IngestFilingResult,
  Observation,
  PageLoader,
  PainterImageEncoder,
  SearchLoader,
  StatefulPainterResult,
  TdlrDiscoverySweepInput,
  TdlrDiscoverySweepResult,
  RunSpanSink,
  ScheduledSweepJobResult,
} from "./interfaces/index.ts";

export {
  ARTIFACT_BUCKET_URI,
  ArtifactBucketUriSchema,
  BACKFILL_ERA_IDS,
  BackfillEraIdSchema,
  BranchIllustrationRequestSchema,
  BranchIllustrationResponseSchema,
  CANDIDATE_SELECTOR_PATCH_JSON_SCHEMA,
  CANONICAL_EXEMPT_FIRESTORE_COLLECTIONS,
  CANONICAL_MILESTONE_LABEL,
  CONNECTOR_HEALTH_RECENT_RUNS_LIMIT,
  CandidateSelectorPatchSchema,
  CitedObservationSchema,
  CitedProjectSchema,
  CloudRunRuntimeEnvSchema,
  ConnectorConfigSchema,
  ConnectorHealthCardNodeSchema,
  ConnectorStatusSchema,
  DEFAULT_DAILY_LOOKBACK_MS,
  DEFAULT_EFFICIENCY_SCORECARD,
  DEFAULT_GCP_PROJECT_ID,
  DEFAULT_MAX_BRANCHES_PER_TIMELINE,
  DEFAULT_TDLR_BASE_URL,
  DEFAULT_TDLR_CONNECTOR_CONFIG,
  DEFAULT_TDLR_SEARCH_FILTERS,
  DEFAULT_TIMELINE_ID,
  EfficiencyScorecardSchema,
  EpistemicIllustrationLabelSchema,
  ExecutionModeSchema,
  FrameTimelineEdgeSchema,
  FrameTimelineNodeSchema,
  FrameTimelineResponseSchema,
  GRIDLOCK_USER_AGENT,
  GcpProjectIdSchema,
  GcsBucketUriSchema,
  GeneratedIllustrationSchema,
  HealthzResponseSchema,
  HttpUrlSchema,
  InvestigatePlanRequestSchema,
  InvestigatePlanResponseSchema,
  IsoCalendarDateSchema,
  MAX_CONCURRENCY,
  MAX_INVESTIGATE_BODY_BYTES,
  MAX_INVESTIGATE_QUERY_LENGTH,
  MAX_ORCHESTRATION_CATALOG_PROJECTS,
  MAX_PROJECTS_PER_CARD,
  MAX_RECORDS_PER_RUN,
  MAX_SCENARIO_PROMPT_LENGTH,
  MAX_WORKSPACE_NODES,
  MILESTONE_COST_THRESHOLD_USD,
  MIN_POLITE_DELAY_MS,
  MetricComparisonTableNodeSchema,
  NAIVE_COST_PER_TOKEN_USD,
  NINETY_DAYS_MS,
  ORCHESTRATION_LAYOUT_SPEC_JSON_SCHEMA,
  ObservationSchema,
  ObservationTimelineNodeSchema,
  OrchestrationLayoutSpecSchema,
  OrchestrationNodeSpecSchema,
  PAINTER_AGENT_MODEL,
  PERMITTED_GCS_DELETE_PREFIXES,
  PositiveIntegerStringSchema,
  ProjectDossierCardNodeSchema,
  ProjectSchema,
  RECENT_RUN_RECORDS_LIMIT,
  REPAIR_AGENT_MODEL,
  RETENTION_TTL_DAYS,
  RepairChangelogEntrySchema,
  RepairChangelogResponseSchema,
  SCENARIO_BRANCH_WATERMARK,
  SelectorDiffEntrySchema,
  Sha256HashSchema,
  RawCaptureSchema,
  TdlrFieldLabelsSchema,
  TdlrProjectNumberSchema,
  TdlrSearchRowSchema,
  TimelineSourceCitationSchema,
  RunRecordSchema,
  RunRecordStatusSchema,
  RunSpanSchema,
  RunStageSchema,
  RuntimeEnvError,
  RuntimeEnvModeSchema,
  TTL_ENABLED_FIRESTORE_COLLECTIONS,
  UI_ORCHESTRATION_AGENT_MODEL,
  UnknownConnectorError,
  FrameTimelineScrubberNodeSchema,
  WorkspaceCardNodeSchema,
  WorkspaceCardTypeSchema,
  WorkspaceLayoutSchema,
} from "./interfaces/index.ts";
export type * from "./interfaces/index.ts";

export {
  createCloudLoggingSpanSink,
  defaultSpanSink,
} from "./adapters/cloud-logging-sink.ts";
export {
  createGeminiInteractionsClient,
  type GeminiInteractionsAdapterOptions,
} from "./adapters/gemini-interactions-client.ts";
export {
  createPlaywrightPageLoader,
  defaultPageLoader,
  defaultSearchLoader,
  type PlaywrightPageLike,
} from "./adapters/http-loaders.ts";
export {
  createFirestoreGcsGridlockRepository,
  type FirestoreGcsRepositoryOptions,
} from "./adapters/firestore-gcs-repository.ts";
export type {
  FirestoreClientLike,
  FirestoreCollectionLike,
  FirestoreDocRefLike,
  FirestoreDocSnapshotLike,
  FirestoreQueryLike,
  FirestoreQuerySnapshotLike,
  FirestoreTransactionLike,
  GcsBucketLike,
  GcsFileLike,
} from "./adapters/firestore-gcs-helpers.ts";
export { createInMemoryGridlockRepository } from "./adapters/in-memory-repository.ts";
export {
  createSharpImageEncoder,
  sharpImageEncoder,
  type SharpImageEncoderOptions,
} from "./adapters/sharp-image-encoder.ts";

export {
  sanitizeLocationAddressPii,
  sanitizeTextPii,
} from "./use-cases/helpers/pii-sanitizer.ts";
export { evaluateSandboxReplayGate } from "./use-cases/helpers/sandbox-replay.ts";
export {
  isPathAllowedByRobotsTxt,
  verifySiteAccess,
} from "./use-cases/helpers/site-access.ts";
export {
  isComputeInfrastructureFiling,
  parseTdlrCliArgs,
} from "./use-cases/helpers/tdlr-discovery-filter.ts";
export { parseTdlrFilingHtml } from "./use-cases/helpers/tdlr-parser.ts";
export {
  applyConnectorPromotion,
  applyHealAmortization,
  calculateEstimatedCostSavedUsd,
  calculateNaiveTokensAvoided,
} from "./use-cases/helpers/scorecard-math.ts";
export {
  createCorridorBaseCanvasWebp,
  isWebpBuffer,
} from "./use-cases/helpers/webp-codec.ts";

export {
  getFrameTimeline,
  type GetFrameTimelineQuery,
  type GetFrameTimelineResult,
} from "./use-cases/get-frame-timeline.ts";
export {
  hydrateInvestigationWorkspace,
  type HydrateInvestigationWorkspaceDeps,
  type HydrateInvestigationWorkspaceOptions,
  type HydrateWorkspaceResult,
} from "./use-cases/hydrate-investigation-workspace.ts";
export {
  recordAgenticStageRun,
  recordStageRun,
} from "./use-cases/record-run.ts";
export {
  runUiOrchestrationAgent,
  type UiOrchestrationAgentDeps,
  type UiOrchestrationAgentErrorCode,
  type UiOrchestrationAgentInput,
  type UiOrchestrationAgentResult,
} from "./use-cases/run-ui-orchestration-agent.ts";
export { parseCloudRunRuntimeEnv } from "./use-cases/runtime-env.ts";
export { runOutOfBandRepairAgent } from "./use-cases/run-repair-agent.ts";
export { validateRetentionSpineConfig } from "./use-cases/validate-retention-config.ts";

export type {
  BootstrapCanvasInput,
  BranchTimelineInput,
  PaintMilestoneDeltaInput,
  PainterMilestoneGateOutcome,
};

export type PainterDeps = Omit<PainterUseCaseDeps, "imageEncoder"> & {
  imageEncoder?: PainterImageEncoder;
};

export {
  createTimelineBranchSlotTracker,
  type TimelineBranchSlotTracker,
} from "./use-cases/timeline-branch-slots.ts";

export type GridlockHttpDeps = Omit<GridlockHttpControllerDeps, "imageEncoder"> & {
  imageEncoder?: PainterImageEncoder;
};

export async function evaluatePainterMilestoneGate(
  input: { timelineId?: string; observations: readonly Observation[]; now?: Date },
  deps: {
    repository: GridlockRepository;
    imageEncoder?: PainterImageEncoder;
    spanSink?: RunSpanSink;
    artifactBucketUri?: string;
  }
): Promise<PainterMilestoneGateOutcome> {
  return evaluatePainterMilestoneGateUseCase(input, {
    repository: deps.repository,
    imageEncoder: deps.imageEncoder ?? sharpImageEncoder,
    ...(deps.spanSink !== undefined ? { spanSink: deps.spanSink } : {}),
    ...(deps.artifactBucketUri !== undefined
      ? { artifactBucketUri: deps.artifactBucketUri }
      : {}),
  });
}

export async function bootstrapCanvas(
  input: BootstrapCanvasInput,
  deps: PainterDeps
): Promise<StatefulPainterResult> {
  return bootstrapCanvasUseCase(input, {
    ...deps,
    imageEncoder: deps.imageEncoder ?? sharpImageEncoder,
  });
}

export async function paintMilestoneDelta(
  input: PaintMilestoneDeltaInput,
  deps: PainterDeps
): Promise<StatefulPainterResult> {
  return paintMilestoneDeltaUseCase(input, {
    ...deps,
    imageEncoder: deps.imageEncoder ?? sharpImageEncoder,
  });
}

export async function branchTimeline(
  input: BranchTimelineInput,
  deps: PainterDeps
): Promise<StatefulPainterResult> {
  return branchTimelineUseCase(input, {
    ...deps,
    imageEncoder: deps.imageEncoder ?? sharpImageEncoder,
  });
}

export async function ingestTdlrFiling(
  input: {
    projectNumber: string;
    baseUrl?: string;
    now?: Date;
    robotsTxt?: string;
    artifactBucketUri?: string;
  },
  deps: {
    repository: GridlockRepository;
    pageLoader?: PageLoader;
    spanSink?: RunSpanSink;
  }
): Promise<IngestFilingResult> {
  return ingestTdlrFilingUseCase(input, {
    repository: deps.repository,
    pageLoader: deps.pageLoader ?? defaultPageLoader,
    ...(deps.spanSink !== undefined ? { spanSink: deps.spanSink } : {}),
  });
}

export async function runTdlrDiscoverySweep(
  input: TdlrDiscoverySweepInput,
  deps: {
    repository: GridlockRepository;
    pageLoader?: PageLoader;
    searchLoader?: SearchLoader;
    sleep?: (ms: number) => Promise<void>;
    jitterMs?: () => number;
    spanSink?: RunSpanSink;
  }
): Promise<TdlrDiscoverySweepResult> {
  return runTdlrDiscoverySweepUseCase(input, {
    repository: deps.repository,
    pageLoader: deps.pageLoader ?? defaultPageLoader,
    searchLoader: deps.searchLoader ?? defaultSearchLoader,
    ...(deps.sleep !== undefined ? { sleep: deps.sleep } : {}),
    ...(deps.jitterMs !== undefined ? { jitterMs: deps.jitterMs } : {}),
    ...(deps.spanSink !== undefined ? { spanSink: deps.spanSink } : {}),
  });
}

export type ScheduledSweepJobDeps = Omit<
  ScheduledSweepJobUseCaseDeps,
  "pageLoader" | "searchLoader" | "imageEncoder"
> & {
  pageLoader?: PageLoader;
  searchLoader?: SearchLoader;
  imageEncoder?: PainterImageEncoder;
};

export type { ScheduledSweepJobInput };

export async function runScheduledSweepJob(
  input: ScheduledSweepJobInput,
  deps: ScheduledSweepJobDeps
): Promise<ScheduledSweepJobResult> {
  return runScheduledSweepJobUseCase(input, {
    ...deps,
    pageLoader: deps.pageLoader ?? defaultPageLoader,
    searchLoader: deps.searchLoader ?? defaultSearchLoader,
    imageEncoder: deps.imageEncoder ?? sharpImageEncoder,
  });
}

export async function handleGridlockHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  deps: GridlockHttpDeps
): Promise<void> {
  return handleGridlockHttpRequestController(req, res, {
    ...deps,
    imageEncoder: deps.imageEncoder ?? sharpImageEncoder,
  });
}

export function createGridlockHttpServer(deps: GridlockHttpDeps): Server {
  return createGridlockHttpServerController({
    ...deps,
    imageEncoder: deps.imageEncoder ?? sharpImageEncoder,
  });
}

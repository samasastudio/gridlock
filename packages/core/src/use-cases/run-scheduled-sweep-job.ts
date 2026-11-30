import {
  ArtifactBucketUriSchema,
  DEFAULT_TIMELINE_ID,
  type BackfillEraId,
  type GeminiInteractionsClient,
  type GeneratedIllustration,
  type GridlockRepository,
  type IngestFilingResult,
  type Observation,
  type PageLoader,
  type PainterImageEncoder,
  type Project,
  type RunSpanSink,
  type ScheduledSweepJobResult,
  type ScheduledSweepPaintStep,
  type SearchLoader,
  type TdlrDiscoveryMode,
  type TdlrDiscoverySweepInput,
  type TdlrDiscoverySweepResult,
} from "../interfaces/index.ts";
import {
  evaluateMilestoneObservations,
  selectActiveCanonicalIllustration,
} from "./helpers/painter-helpers.ts";
import { groupMilestoneObservationsByEra } from "./helpers/scheduled-sweep-helpers.ts";
import { evaluatePainterMilestoneGate } from "./painter-turn-runner.ts";
import { bootstrapCanvas, paintMilestoneDelta } from "./run-painter-agent.ts";
import { runTdlrDiscoverySweep } from "./run-tdlr-discovery.ts";

export interface ScheduledSweepJobInput extends TdlrDiscoverySweepInput {
  timelineId?: string;
}

export interface ScheduledSweepJobUseCaseDeps {
  repository: GridlockRepository;
  pageLoader: PageLoader;
  searchLoader: SearchLoader;
  geminiClient: GeminiInteractionsClient;
  imageEncoder: PainterImageEncoder;
  sleep?: (ms: number) => Promise<void>;
  jitterMs?: () => number;
  spanSink?: RunSpanSink;
}

interface ProjectObservationPair {
  readonly project: Project;
  readonly observation: Observation;
}

interface PaintBatch {
  readonly era?: BackfillEraId;
  readonly observations: readonly Observation[];
}

function isIngestedResult(
  result: IngestFilingResult
): result is Extract<IngestFilingResult, { status: "ingested" }> {
  return result.status === "ingested";
}

function buildPaintBatches(
  mode: TdlrDiscoveryMode,
  unpaintedMilestoneItems: readonly ProjectObservationPair[]
): readonly PaintBatch[] {
  if (mode === "backfill") {
    return groupMilestoneObservationsByEra(unpaintedMilestoneItems);
  }
  const observations = unpaintedMilestoneItems.map((item) => item.observation);
  return observations.length > 0 ? [{ observations }] : [];
}

function buildCompletedJobResult(params: {
  mode: TdlrDiscoveryMode;
  timelineId: string;
  sweep: Extract<TdlrDiscoverySweepResult, { status: "completed" }>;
  selectorAnomalyCount: number;
  paintSteps: readonly ScheduledSweepPaintStep[];
  painterFailed?: boolean;
}): ScheduledSweepJobResult {
  const tokensUsed = params.paintSteps.reduce(
    (sum, step) => sum + step.result.tokensUsed,
    0
  );
  const status = params.painterFailed
    ? "painter_failed"
    : params.selectorAnomalyCount > 0
      ? "completed_with_anomalies"
      : "completed";

  return {
    status,
    mode: params.mode,
    timelineId: params.timelineId,
    sweep: params.sweep,
    selectorAnomalyCount: params.selectorAnomalyCount,
    repairAgentInvoked: false,
    paintSteps: params.paintSteps,
    tokensUsed,
  };
}

async function loadUnpaintedMilestoneItems(
  repository: GridlockRepository,
  existingIllustrations: readonly GeneratedIllustration[]
): Promise<readonly ProjectObservationPair[]> {
  const storedProjects = await repository.listProjects();
  const projectObservationLists = await Promise.all(
    storedProjects.map(async (project) => {
      const observations = await repository.listObservationsByProject(
        project.projectNumber
      );
      return observations.map((observation) => ({ project, observation }));
    })
  );
  const allPairs = projectObservationLists.flat();
  const unpaintedIds = new Set(
    evaluateMilestoneObservations(
      allPairs.map((pair) => pair.observation),
      existingIllustrations
    ).map((obs) => obs.id)
  );
  return allPairs.filter((pair) => unpaintedIds.has(pair.observation.id));
}

export async function runScheduledSweepJob(
  input: ScheduledSweepJobInput,
  deps: ScheduledSweepJobUseCaseDeps
): Promise<ScheduledSweepJobResult> {
  const { timelineId: rawTimelineId, ...discoveryInput } = input;
  const artifactBucketUri = ArtifactBucketUriSchema.parse(
    discoveryInput.artifactBucketUri
  );
  const mode: TdlrDiscoveryMode = discoveryInput.mode ?? "daily";
  const timelineId = rawTimelineId ?? DEFAULT_TIMELINE_ID;
  const now = discoveryInput.now ?? new Date();

  const sweep = await runTdlrDiscoverySweep(
    { ...discoveryInput, mode, now, artifactBucketUri },
    {
      repository: deps.repository,
      pageLoader: deps.pageLoader,
      searchLoader: deps.searchLoader,
      ...(deps.sleep !== undefined ? { sleep: deps.sleep } : {}),
      ...(deps.jitterMs !== undefined ? { jitterMs: deps.jitterMs } : {}),
      ...(deps.spanSink !== undefined ? { spanSink: deps.spanSink } : {}),
    }
  );

  if (sweep.status === "blocked_by_waf") {
    return {
      status: "blocked_by_waf",
      mode,
      timelineId,
      sweep,
      selectorAnomalyCount: 0,
      repairAgentInvoked: false,
      paintSteps: [],
      tokensUsed: 0,
    };
  }

  const selectorAnomalyCount = sweep.results.filter(
    (item) => item.status === "selector_anomaly"
  ).length;
  const ingestedObservations = sweep.results
    .filter(isIngestedResult)
    .map((item) => item.observation);

  const painterDeps = {
    repository: deps.repository,
    geminiClient: deps.geminiClient,
    imageEncoder: deps.imageEncoder,
    artifactBucketUri,
    ...(deps.spanSink !== undefined ? { spanSink: deps.spanSink } : {}),
  };

  const existingIllustrations =
    await deps.repository.listGeneratedIllustrationsByTimeline(timelineId);
  const unpaintedMilestoneItems = await loadUnpaintedMilestoneItems(
    deps.repository,
    existingIllustrations
  );
  const batches = buildPaintBatches(mode, unpaintedMilestoneItems);

  if (batches.length === 0) {
    if (ingestedObservations.length === 0) {
      return buildCompletedJobResult({
        mode,
        timelineId,
        sweep,
        selectorAnomalyCount,
        paintSteps: [],
      });
    }
    const gate = await evaluatePainterMilestoneGate(
      { timelineId, observations: ingestedObservations, now },
      painterDeps
    );
    const paintSteps: readonly ScheduledSweepPaintStep[] = gate.shouldPaint
      ? []
      : [{ observationCount: ingestedObservations.length, result: gate.result }];
    return buildCompletedJobResult({
      mode,
      timelineId,
      sweep,
      selectorAnomalyCount,
      paintSteps,
    });
  }

  const initialHasCanonical =
    selectActiveCanonicalIllustration(existingIllustrations) !== null;

  const paintOutcome = await batches.reduce<
    Promise<{
      readonly hasCanonical: boolean;
      readonly failed: boolean;
      readonly steps: readonly ScheduledSweepPaintStep[];
    }>
  >(
    async (accPromise, batch) => {
      const acc = await accPromise;
      if (acc.failed) {
        return acc;
      }

      const result = acc.hasCanonical
        ? await paintMilestoneDelta(
            { timelineId, observations: batch.observations, now },
            painterDeps
          )
        : await bootstrapCanvas(
            { timelineId, observations: batch.observations, now },
            painterDeps
          );

      const step: ScheduledSweepPaintStep = {
        ...(batch.era !== undefined ? { era: batch.era } : {}),
        observationCount: batch.observations.length,
        result,
      };

      return {
        hasCanonical: acc.hasCanonical || result.status === "illustration_painted",
        failed: result.status === "painter_failed",
        steps: [...acc.steps, step],
      };
    },
    Promise.resolve({
      hasCanonical: initialHasCanonical,
      failed: false,
      steps: [],
    })
  );

  return buildCompletedJobResult({
    mode,
    timelineId,
    sweep,
    selectorAnomalyCount,
    paintSteps: paintOutcome.steps,
    painterFailed: paintOutcome.failed,
  });
}

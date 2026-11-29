import {
  ArtifactBucketUriSchema,
  DEFAULT_DAILY_LOOKBACK_MS,
  DEFAULT_TDLR_BASE_URL,
  DEFAULT_TDLR_SEARCH_FILTERS,
  MAX_RECORDS_PER_RUN,
  MIN_POLITE_DELAY_MS,
  type GridlockRepository,
  type IngestFilingResult,
  type PageLoader,
  type SearchLoader,
  type SiteAccessCheckResult,
  type TdlrDiscoveryMode,
  type TdlrDiscoverySweepResult,
  type TdlrSearchFilter,
  type TdlrSearchRow,
  type RunSpanSink,
} from "../interfaces/index.ts";
import { verifySiteAccess } from "./helpers/site-access.ts";
import {
  extractQualifyingDiscoveryRows,
  sanitizeDiscoverySearchFilters,
  sortDiscoveryRowsChronologically,
} from "./helpers/tdlr-discovery-filter.ts";
import { buildRunSpan, calculateNaiveTokensAvoided } from "./helpers/scorecard-math.ts";
import { ingestTdlrFiling } from "./ingest-tdlr-filing.ts";
import { markBlockedByWaf, preflightRobotsTxt } from "./preflight-site-access.ts";
import { recordStageRun } from "./record-run.ts";

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));
const defaultJitterMs = (): number => Math.floor(Math.random() * 250);
const noopSpanSink: RunSpanSink = () => {};

type SearchSweepOutcome =
  | { blocked: false; discoveredRows: readonly TdlrSearchRow[] }
  | { blocked: true; access: Extract<SiteAccessCheckResult, { allowed: false }> };

async function executeSearchFilterSweep(params: {
  safeFilters: readonly TdlrSearchFilter[];
  searchUrl: string;
  searchPath: string;
  robotsTxt: string;
  now: Date;
  baseDelayMs: number;
  sleep: (ms: number) => Promise<void>;
  jitterMs: () => number;
  searchLoader: SearchLoader;
  mode: TdlrDiscoveryMode;
  backfillStartYear: number;
  backfillEndYear: number;
  effectiveSinceDate: Date | undefined;
}): Promise<SearchSweepOutcome> {
  return params.safeFilters.reduce<Promise<SearchSweepOutcome>>(
    async (prevPromise, filter, index) => {
      const prev = await prevPromise;
      if (prev.blocked) return prev;
      if (index > 0) {
        await params.sleep(params.baseDelayMs + Math.max(0, params.jitterMs()));
      }
      const formBody = new URLSearchParams({
        [filter.field]: filter.value.trim(),
        draw: String(index + 1),
        start: "0",
        length: "100",
      }).toString();

      const searchRes = await params.searchLoader(params.searchUrl, formBody);
      const searchAccess = verifySiteAccess({
        status: searchRes.status,
        headers: searchRes.headers,
        body: searchRes.body,
        robotsTxt: params.robotsTxt,
        targetPath: params.searchPath,
        now: params.now,
      });
      if (!searchAccess.allowed) return { blocked: true, access: searchAccess };

      const matchingRows = extractQualifyingDiscoveryRows({
        rawJsonBody: searchRes.body,
        mode: params.mode,
        backfillStartYear: params.backfillStartYear,
        backfillEndYear: params.backfillEndYear,
        effectiveSinceDate: params.effectiveSinceDate,
      });
      const existingNumbers = new Set(prev.discoveredRows.map((r) => r.ProjectNumber));
      const newUniqueRows = matchingRows.filter((r) => !existingNumbers.has(r.ProjectNumber));

      return {
        blocked: false,
        discoveredRows: [...prev.discoveredRows, ...newUniqueRows],
      };
    },
    Promise.resolve({ blocked: false, discoveredRows: [] })
  );
}

export async function runTdlrDiscoverySweep(
  input: {
    mode?: TdlrDiscoveryMode;
    baseUrl?: string;
    now?: Date;
    sinceDate?: Date;
    searchFilters?: readonly TdlrSearchFilter[];
    backfillStartYear?: number;
    backfillEndYear?: number;
    minDelayMs?: number;
    maxRecordsPerRun?: number;
    artifactBucketUri?: string;
  },
  deps: {
    repository: GridlockRepository;
    pageLoader: PageLoader;
    searchLoader: SearchLoader;
    sleep?: (ms: number) => Promise<void>;
    jitterMs?: () => number;
    spanSink?: RunSpanSink;
  }
): Promise<TdlrDiscoverySweepResult> {
  const artifactBucketUri = ArtifactBucketUriSchema.parse(input.artifactBucketUri);
  const startedWallMs = Date.now();
  const mode: TdlrDiscoveryMode = input.mode ?? "daily";
  const baseUrl = (input.baseUrl ?? DEFAULT_TDLR_BASE_URL).replace(/\/+$/, "");
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const { pageLoader, searchLoader } = deps;
  const sleep = deps.sleep ?? defaultSleep;
  const jitterMs = deps.jitterMs ?? defaultJitterMs;
  const baseDelayMs = Math.max(MIN_POLITE_DELAY_MS, input.minDelayMs ?? MIN_POLITE_DELAY_MS);
  const maxRecordsPerRun = Math.min(
    MAX_RECORDS_PER_RUN,
    Math.max(1, input.maxRecordsPerRun ?? MAX_RECORDS_PER_RUN)
  );
  const backfillStartYear = input.backfillStartYear ?? 2024;
  const backfillEndYear = input.backfillEndYear ?? 2026;
  const effectiveSinceDate =
    input.sinceDate ??
    (mode === "daily" ? new Date(now.getTime() - DEFAULT_DAILY_LOOKBACK_MS) : undefined);

  const config = await deps.repository.getActiveConnectorConfig("tdlr-tabs");
  const searchPath = "/TABS/Search/SearchProjects";

  const recordDiscoveryFailureRun = async (status: "blocked_by_waf" | "aborted") => {
    const durationMs = Math.max(0, Date.now() - startedWallMs);
    await recordStageRun(
      {
        stage: "tdlr_discovery_sweep",
        connectorId: config.connectorId,
        execution_mode: "deterministic",
        status,
        rawByteLength: 0,
        tokensUsed: 0,
        naiveTokensAvoided: 0,
        estimatedCostSavedUsd: 0,
        startedAt: now,
        endedAt: new Date(now.getTime() + durationMs),
        recordedAt: nowIso,
        attributes: { connectorId: config.connectorId, mode },
      },
      {
        repository: deps.repository,
        ...(deps.spanSink !== undefined ? { spanSink: deps.spanSink } : {}),
      }
    );
  };

  const runSearchPhase = async (): Promise<
    | { ok: false; blockedResult: Extract<TdlrDiscoverySweepResult, { status: "blocked_by_waf" }> }
    | { ok: true; robotsTxt: string; discoveredRows: readonly TdlrSearchRow[] }
  > => {
    const preflight = await preflightRobotsTxt({ baseUrl, targetPath: searchPath, pageLoader, now });
    if (!preflight.allowed) {
      const blocked = await markBlockedByWaf(deps.repository, config.connectorId, nowIso, preflight.access);
      await recordDiscoveryFailureRun("blocked_by_waf");
      return { ok: false, blockedResult: { ...blocked, mode } };
    }

    const safeFilters = sanitizeDiscoverySearchFilters(input.searchFilters ?? DEFAULT_TDLR_SEARCH_FILTERS);
    const sweepOutcome = await executeSearchFilterSweep({
      safeFilters,
      searchUrl: `${baseUrl}${searchPath}`,
      searchPath,
      robotsTxt: preflight.robotsTxt,
      now,
      baseDelayMs,
      sleep,
      jitterMs,
      searchLoader,
      mode,
      backfillStartYear,
      backfillEndYear,
      effectiveSinceDate,
    });
    if (sweepOutcome.blocked) {
      const blocked = await markBlockedByWaf(deps.repository, config.connectorId, nowIso, sweepOutcome.access);
      await recordDiscoveryFailureRun("blocked_by_waf");
      return { ok: false, blockedResult: { ...blocked, mode } };
    }
    return {
      ok: true,
      robotsTxt: preflight.robotsTxt,
      discoveredRows: sweepOutcome.discoveredRows,
    };
  };

  const searchPhaseOutcome = await runSearchPhase().catch(async (error: unknown) => {
    await recordDiscoveryFailureRun("aborted");
    throw error;
  });
  if (!searchPhaseOutcome.ok) return searchPhaseOutcome.blockedResult;

  const chronologicalRows = sortDiscoveryRowsChronologically(searchPhaseOutcome.discoveredRows);
  const discoveredCount = chronologicalRows.length;
  const circuitBreakerTripped = discoveredCount > maxRecordsPerRun;
  const skippedByCircuitBreakerCount = circuitBreakerTripped ? discoveredCount - maxRecordsPerRun : 0;
  const boundedRows = chronologicalRows.slice(0, maxRecordsPerRun);

  const ingestSummary = await boundedRows.reduce<
    Promise<{
      blockedResult?: Extract<TdlrDiscoverySweepResult, { status: "blocked_by_waf" }>;
      results: IngestFilingResult[];
      ingestedProjectNumbers: string[];
    }>
  >(
    async (accPromise, row) => {
      const acc = await accPromise;
      if (acc.blockedResult) return acc;
      await sleep(baseDelayMs + Math.max(0, jitterMs()));
      const filingResult = await ingestTdlrFiling(
        { projectNumber: row.ProjectNumber, baseUrl, now, robotsTxt: searchPhaseOutcome.robotsTxt, artifactBucketUri },
        {
          repository: deps.repository,
          pageLoader,
          ...(deps.spanSink !== undefined ? { spanSink: deps.spanSink } : {}),
        }
      );
      if (filingResult.status === "blocked_by_waf") {
        return {
          ...acc,
          blockedResult: {
            status: "blocked_by_waf",
            mode,
            reason: filingResult.reason,
            ...(filingResult.retryAfterSeconds !== undefined
              ? { retryAfterSeconds: filingResult.retryAfterSeconds }
              : {}),
            tokensUsed: 0,
          },
        };
      }
      return {
        results: [...acc.results, filingResult],
        ingestedProjectNumbers:
          filingResult.status === "ingested"
            ? [...acc.ingestedProjectNumbers, row.ProjectNumber]
            : acc.ingestedProjectNumbers,
      };
    },
    Promise.resolve({ results: [], ingestedProjectNumbers: [] })
  );

  if (ingestSummary.blockedResult) return ingestSummary.blockedResult;

  const { results, ingestedProjectNumbers } = ingestSummary;
  const sweepDurationMs = Math.max(0, Date.now() - startedWallMs);
  const sweepTokensAvoided = results.reduce((sum, r) => {
    if (r.status === "ingested" || r.status === "unchanged_artifact") {
      return sum + calculateNaiveTokensAvoided(r.rawCapture.rawByteLength);
    }
    return sum;
  }, 0);
  const sink = deps.spanSink ?? noopSpanSink;
  sink(
    buildRunSpan({
      stage: "tdlr_discovery_sweep",
      execution_mode: "deterministic",
      status: ingestedProjectNumbers.length > 0 ? "ingested" : "unchanged_artifact",
      startedAt: now,
      endedAt: new Date(now.getTime() + sweepDurationMs),
      tokensUsed: 0,
      naiveTokensAvoided: sweepTokensAvoided,
      attributes: {
        connectorId: config.connectorId,
        mode,
        discoveredCount,
        ingestedCount: ingestedProjectNumbers.length,
      },
    })
  );

  return {
    status: "completed",
    mode,
    discoveredCount,
    ingestedProjectNumbers,
    results,
    circuitBreakerTripped,
    skippedByCircuitBreakerCount,
    tokensUsed: 0,
  };
}

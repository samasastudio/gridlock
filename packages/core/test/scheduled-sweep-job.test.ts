import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  PAINTER_AGENT_MODEL,
  createInMemoryGridlockRepository,
  runScheduledSweepJob,
  type GeminiInteractionCreateRequest,
  type GeminiInteractionsClient,
  type GridlockRepository,
  type PageLoader,
  type SearchLoader,
  type TdlrDiscoveryMode,
} from "../src/index.ts";
import {
  FROZEN_TABS_2027003697_HTML,
  MUTATED_PORTAL_V2_HTML,
  createSamplePngBuffer,
} from "./helpers/fixtures.ts";

const NOOP_SLEEP = async () => {};
const ZERO_JITTER = () => 0;

function makeFilingHtml(params: {
  projectNumber: string;
  startDateDisplay: string;
  estimatedCostDisplay: string;
}): string {
  return FROZEN_TABS_2027003697_HTML
    .replaceAll("TABS2027003697", params.projectNumber)
    .replace("<dd>12/1/2024</dd>", `<dd>${params.startDateDisplay}</dd>`)
    .replace("<dd>$100,000,000</dd>", `<dd>${params.estimatedCostDisplay}</dd>`)
    .replace(
      "<dd>Compass Datacenters - DFWIII-III - Building 10 - Interior / Tenant Fit Out</dd>",
      `<dd>Data Center Campus ${params.projectNumber}</dd>`
    );
}

function createFakePortalLoaders(
  rows: ReadonlyArray<{ ProjectCreatedOn: string; ProjectNumber: string; ProjectName: string }>,
  htmlByProject: Readonly<Record<string, string>>,
  options: { searchStatus?: number; searchBody?: string } = {}
): { pageLoader: PageLoader; searchLoader: SearchLoader } {
  const searchLoader: SearchLoader = async () => ({
    status: options.searchStatus ?? 200,
    headers: { "content-type": "application/json" },
    contentType: "application/json",
    body: options.searchBody ?? JSON.stringify({ data: rows }),
  });

  const pageLoader: PageLoader = async (url) => {
    if (url.endsWith("/robots.txt")) {
      return {
        status: 200,
        headers: { "content-type": "text/plain" },
        contentType: "text/plain",
        body: "User-agent: *\nAllow: /\n",
      };
    }
    const projectNumber = url.split("/").pop() ?? "";
    const html = htmlByProject[projectNumber];
    return html
      ? { status: 200, headers: { "content-type": "text/html" }, contentType: "text/html", body: html }
      : { status: 404, headers: {}, contentType: "text/html", body: "Not Found" };
  };

  return { pageLoader, searchLoader };
}

function createFakePainterGeminiClient(
  options: { failOnCall?: number; idPrefix?: string } = {}
): {
  client: GeminiInteractionsClient;
  requests: GeminiInteractionCreateRequest[];
} {
  const requests: GeminiInteractionCreateRequest[] = [];
  const pngBase64 = createSamplePngBuffer(24, 14).toString("base64");
  const prefix = options.idPrefix ?? "inter_turn";

  const client: GeminiInteractionsClient = {
    interactions: {
      async create(request) {
        requests.push(request);
        const callNumber = requests.length;
        if (options.failOnCall === callNumber) {
          return {
            id: `inter_fail_${callNumber}`,
            status: "failed",
            errors: [{ code: "internal", message: "Upstream painter failure" }],
            usage: { total_tokens: 15 },
          };
        }
        return {
          id: `${prefix}_${callNumber}`,
          status: "completed",
          output_image: { data: pngBase64, mime_type: "image/png" },
          usage: { total_tokens: 120 },
        };
      },
    },
  };

  return { client, requests };
}

function runJobWithMocks(params: {
  mode: TdlrDiscoveryMode;
  repository: GridlockRepository;
  pageLoader: PageLoader;
  searchLoader: SearchLoader;
  geminiClient: GeminiInteractionsClient;
  now?: Date;
}) {
  return runScheduledSweepJob(
    {
      mode: params.mode,
      searchFilters: [{ field: "ProjectName", value: "Data Center" }],
      now: params.now ?? new Date("2026-11-30T14:00:00.000Z"),
    },
    {
      repository: params.repository,
      pageLoader: params.pageLoader,
      searchLoader: params.searchLoader,
      geminiClient: params.geminiClient,
      sleep: NOOP_SLEEP,
      jitterMs: ZERO_JITTER,
    }
  );
}

describe("Scheduled Sweep-and-Paint Job Orchestrator (Issue #11 Slice 5a)", () => {
  test("Happy Path (--backfill): groups multi-year milestones into 4 chronological eras (2024, 2025-H1, 2025-H2, 2026) and chains painter turns", async () => {
    const repository = createInMemoryGridlockRepository();
    const { client, requests } = createFakePainterGeminiClient();
    const rows = [
      { ProjectCreatedOn: "2024-06-15T10:00:00", ProjectNumber: "TABS2024001001", ProjectName: "Data Center Era 2024" },
      { ProjectCreatedOn: "2025-02-10T10:00:00", ProjectNumber: "TABS2025002001", ProjectName: "Data Center Era 2025 H1" },
      { ProjectCreatedOn: "2025-09-18T10:00:00", ProjectNumber: "TABS2025003001", ProjectName: "Data Center Era 2025 H2" },
      { ProjectCreatedOn: "2026-04-20T10:00:00", ProjectNumber: "TABS2026004001", ProjectName: "Data Center Era 2026" },
    ];
    const htmlByProject = {
      TABS2024001001: makeFilingHtml({ projectNumber: "TABS2024001001", startDateDisplay: "6/15/2024", estimatedCostDisplay: "$80,000,000" }),
      TABS2025002001: makeFilingHtml({ projectNumber: "TABS2025002001", startDateDisplay: "2/10/2025", estimatedCostDisplay: "$90,000,000" }),
      TABS2025003001: makeFilingHtml({ projectNumber: "TABS2025003001", startDateDisplay: "9/18/2025", estimatedCostDisplay: "$110,000,000" }),
      TABS2026004001: makeFilingHtml({ projectNumber: "TABS2026004001", startDateDisplay: "4/20/2026", estimatedCostDisplay: "$130,000,000" }),
    };
    const { pageLoader, searchLoader } = createFakePortalLoaders(rows, htmlByProject);

    const result = await runJobWithMocks({
      mode: "backfill",
      repository,
      pageLoader,
      searchLoader,
      geminiClient: client,
    });

    assert.equal(result.status, "completed");
    assert.equal(result.mode, "backfill");
    assert.equal(result.repairAgentInvoked, false);
    assert.equal(result.selectorAnomalyCount, 0);
    assert.deepEqual(
      result.paintSteps.map((s) => s.era),
      ["2024", "2025-H1", "2025-H2", "2026"]
    );
    assert.equal(requests.length, 4);
    assert.equal(requests[0]?.model, PAINTER_AGENT_MODEL);
    assert.equal(requests[0]?.previous_interaction_id, undefined);
    assert.equal(requests[1]?.previous_interaction_id, "inter_turn_1");
    assert.equal(requests[2]?.previous_interaction_id, "inter_turn_2");
    assert.equal(requests[3]?.previous_interaction_id, "inter_turn_3");
    assert.equal(result.tokensUsed, 480);

    const illustrations = await repository.listGeneratedIllustrationsByTimeline(result.timelineId);
    assert.deepEqual(
      illustrations.map((p) => p.turnNumber),
      [1, 2, 3, 4]
    );
  });

  test("Happy Path (daily): consolidates multiple new milestone filings into 1 painter turn and chains delta onto existing canonical illustration", async () => {
    const repository = createInMemoryGridlockRepository();
    const { client, requests } = createFakePainterGeminiClient();
    const day1Loaders = createFakePortalLoaders(
      [{ ProjectCreatedOn: "2026-11-27T10:00:00", ProjectNumber: "TABS2026005000", ProjectName: "Data Center Seed" }],
      {
        TABS2026005000: makeFilingHtml({ projectNumber: "TABS2026005000", startDateDisplay: "11/27/2026", estimatedCostDisplay: "$55,000,000" }),
      }
    );
    const day1 = await runJobWithMocks({
      mode: "daily",
      repository,
      pageLoader: day1Loaders.pageLoader,
      searchLoader: day1Loaders.searchLoader,
      geminiClient: client,
      now: new Date("2026-11-28T14:00:00.000Z"),
    });
    assert.equal(day1.status, "completed");
    assert.equal(requests.length, 1);

    const day2Loaders = createFakePortalLoaders(
      [
        { ProjectCreatedOn: "2026-11-29T10:00:00", ProjectNumber: "TABS2026005001", ProjectName: "Data Center North" },
        { ProjectCreatedOn: "2026-11-30T10:00:00", ProjectNumber: "TABS2026005002", ProjectName: "Data Center South" },
      ],
      {
        TABS2026005001: makeFilingHtml({ projectNumber: "TABS2026005001", startDateDisplay: "11/29/2026", estimatedCostDisplay: "$60,000,000" }),
        TABS2026005002: makeFilingHtml({ projectNumber: "TABS2026005002", startDateDisplay: "11/30/2026", estimatedCostDisplay: "$75,000,000" }),
      }
    );
    const day2 = await runJobWithMocks({
      mode: "daily",
      repository,
      pageLoader: day2Loaders.pageLoader,
      searchLoader: day2Loaders.searchLoader,
      geminiClient: client,
      now: new Date("2026-11-30T14:00:00.000Z"),
    });

    assert.equal(day2.status, "completed");
    assert.equal(day2.paintSteps.length, 1);
    assert.equal(day2.paintSteps[0]?.era, undefined);
    assert.equal(day2.paintSteps[0]?.observationCount, 2);
    assert.equal(requests.length, 2);
    assert.equal(requests[1]?.previous_interaction_id, "inter_turn_1");
    assert.equal(day2.tokensUsed, 120);

    const illustrations = await repository.listGeneratedIllustrationsByTimeline(day2.timelineId);
    assert.deepEqual(
      illustrations.map((p) => p.turnNumber),
      [1, 2]
    );
  });

  test("Happy Path (non-milestone skip): skips Gemini image generation at 0 tokens and increments imageGenerationsAvoided", async () => {
    const repository = createInMemoryGridlockRepository();
    const { client, requests } = createFakePainterGeminiClient();
    const { pageLoader, searchLoader } = createFakePortalLoaders(
      [{ ProjectCreatedOn: "2026-11-29T10:00:00", ProjectNumber: "TABS2026006001", ProjectName: "Data Center Office Remodel" }],
      {
        TABS2026006001: makeFilingHtml({ projectNumber: "TABS2026006001", startDateDisplay: "11/29/2026", estimatedCostDisplay: "$2,500,000" }),
      }
    );

    const result = await runJobWithMocks({
      mode: "daily",
      repository,
      pageLoader,
      searchLoader,
      geminiClient: client,
    });

    assert.equal(result.status, "completed");
    assert.equal(result.tokensUsed, 0);
    assert.equal(requests.length, 0);
    assert.equal(result.paintSteps.length, 1);
    assert.equal(result.paintSteps[0]?.result.status, "skipped_no_milestone");
    const scorecard = await repository.getEfficiencyScorecard();
    assert.equal(scorecard.imageGenerationsAvoided, 1);
  });

  test("Sad Path (blocked_by_waf): halts immediately with 0 Gemini calls and 0 tokens", async () => {
    const repository = createInMemoryGridlockRepository();
    const { client, requests } = createFakePainterGeminiClient();
    const { pageLoader, searchLoader } = createFakePortalLoaders([], {}, { searchStatus: 429, searchBody: "Rate limited" });

    const result = await runJobWithMocks({
      mode: "daily",
      repository,
      pageLoader,
      searchLoader,
      geminiClient: client,
    });

    assert.equal(result.status, "blocked_by_waf");
    assert.equal(result.tokensUsed, 0);
    assert.equal(result.paintSteps.length, 0);
    assert.equal(requests.length, 0);
    assert.equal(result.repairAgentInvoked, false);
  });

  test("Sad Path (selector_anomaly): quarantines malformed filing, keeps Repair Agent manual, and reports completed_with_anomalies", async () => {
    const repository = createInMemoryGridlockRepository();
    const { client, requests } = createFakePainterGeminiClient();
    const { pageLoader, searchLoader } = createFakePortalLoaders(
      [{ ProjectCreatedOn: "2026-11-29T10:00:00", ProjectNumber: "TABS2027009888", ProjectName: "Data Center Mutated DOM" }],
      { TABS2027009888: MUTATED_PORTAL_V2_HTML }
    );

    const result = await runJobWithMocks({
      mode: "daily",
      repository,
      pageLoader,
      searchLoader,
      geminiClient: client,
    });

    assert.equal(result.status, "completed_with_anomalies");
    assert.equal(result.selectorAnomalyCount, 1);
    assert.equal(result.repairAgentInvoked, false);
    assert.equal(requests.length, 0);
    assert.equal(result.tokensUsed, 0);
  });

  test("Sad Path (painter_failed): fails closed and stops painting subsequent backfill eras on Gemini error", async () => {
    const repository = createInMemoryGridlockRepository();
    const { client, requests } = createFakePainterGeminiClient({ failOnCall: 2 });
    const rows = [
      { ProjectCreatedOn: "2024-06-15T10:00:00", ProjectNumber: "TABS2024001001", ProjectName: "Data Center 2024" },
      { ProjectCreatedOn: "2025-02-10T10:00:00", ProjectNumber: "TABS2025002001", ProjectName: "Data Center 2025 H1" },
      { ProjectCreatedOn: "2026-04-20T10:00:00", ProjectNumber: "TABS2026004001", ProjectName: "Data Center 2026" },
    ];
    const htmlByProject = {
      TABS2024001001: makeFilingHtml({ projectNumber: "TABS2024001001", startDateDisplay: "6/15/2024", estimatedCostDisplay: "$80,000,000" }),
      TABS2025002001: makeFilingHtml({ projectNumber: "TABS2025002001", startDateDisplay: "2/10/2025", estimatedCostDisplay: "$90,000,000" }),
      TABS2026004001: makeFilingHtml({ projectNumber: "TABS2026004001", startDateDisplay: "4/20/2026", estimatedCostDisplay: "$130,000,000" }),
    };
    const { pageLoader, searchLoader } = createFakePortalLoaders(rows, htmlByProject);

    const result = await runJobWithMocks({
      mode: "backfill",
      repository,
      pageLoader,
      searchLoader,
      geminiClient: client,
    });

    assert.equal(result.status, "painter_failed");
    assert.equal(requests.length, 2);
    assert.deepEqual(
      result.paintSteps.map((s) => s.era),
      ["2024", "2025-H1"]
    );
    assert.equal(result.paintSteps[1]?.result.status, "painter_failed");

    const retryClient = createFakePainterGeminiClient({ idPrefix: "inter_retry" });
    const retry = await runJobWithMocks({
      mode: "backfill",
      repository,
      pageLoader,
      searchLoader,
      geminiClient: retryClient.client,
    });
    assert.equal(retry.status, "completed");
    assert.equal(retry.sweep.ingestedProjectNumbers.length, 0);
    assert.deepEqual(
      retry.paintSteps.map((s) => s.era),
      ["2025-H1", "2026"]
    );
    assert.equal(retryClient.requests.length, 2);
    assert.equal(retryClient.requests[0]?.previous_interaction_id, "inter_turn_1");
    assert.equal(retryClient.requests[1]?.previous_interaction_id, "inter_retry_1");

    const illustrations = await repository.listGeneratedIllustrationsByTimeline(retry.timelineId);
    assert.deepEqual(
      illustrations.map((p) => p.turnNumber),
      [1, 2, 3]
    );
  });
});

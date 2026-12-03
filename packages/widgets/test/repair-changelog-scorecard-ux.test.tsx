import assert from "node:assert/strict";
import { act } from "react";
import { describe, test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_EFFICIENCY_SCORECARD,
  type EfficiencyScorecard,
  type RepairChangelogResponse,
  type RunRecord,
} from "@samasastudio/gridlock-core";
import { GridlockRepairChangelogWidget } from "../src/index.ts";
import { HealedWithAmortization } from "../stories/GridlockRepairChangelogWidget.stories.tsx";
import { extractStylesheetText, withWidgetDom } from "./helpers/dom-harness.ts";

function makeSameDayRuns(count: number, startIso: string, stepMinutes: number): RunRecord[] {
  const startMs = Date.parse(startIso);
  return Array.from({ length: count }, (_, index) => ({
    runId: `run_same_day_${String(index + 1).padStart(3, "0")}`,
    stage: "tdlr_ingest" as const,
    connectorId: "tdlr-tabs",
    projectNumber: "TABS2027003697",
    rawCaptureHash: "a".repeat(64),
    execution_mode: "deterministic" as const,
    status: "ingested" as const,
    durationMs: 42,
    rawByteLength: 32_000,
    tokensUsed: 0,
    naiveTokensAvoided: 8_315,
    estimatedCostSavedUsd: 0.0208,
    recordedAt: new Date(startMs + index * stepMinutes * 60_000).toISOString(),
    expiresAt: null,
  }));
}

function makeHealthyChangelog(connectorId = "tdlr-tabs"): RepairChangelogResponse {
  return {
    connectorId,
    connectorStatus: "healthy",
    activeVersion: 1,
    entries: [],
  };
}

function makeLiveLikeScorecard(): EfficiencyScorecard {
  return {
    ...DEFAULT_EFFICIENCY_SCORECARD,
    deterministicRunsCount: 100,
    agenticRunsCount: 4,
    totalRunsCount: 104,
    deterministicExecutionRatio: 100 / 104,
    deterministicExecutionPercentage: 96.15,
    naiveTokensAvoided: 415_752,
    actualTokensUsed: 19_766,
    tokenReductionPercentage: 95.46,
    estimatedCostSavedUsd: 1.04,
    actualCostUsd: 0.0494,
    updatedAt: "2026-11-30T19:18:02.329Z",
    recentRuns: makeSameDayRuns(50, "2026-11-30T09:15:00.000Z", 12),
  };
}

function healthyScorecardElement(
  efficiencyScorecard: EfficiencyScorecard,
  options?: {
    connectorId?: string;
    theme?: "diurnal" | "nocturnal";
    apiBaseUrl?: string;
  }
) {
  return (
    <GridlockRepairChangelogWidget
      changelog={makeHealthyChangelog(options?.connectorId)}
      efficiencyScorecard={efficiencyScorecard}
      theme={options?.theme}
      apiBaseUrl={options?.apiBaseUrl}
    />
  );
}

describe("<GridlockRepairChangelogWidget /> Scorecard UX & Safe Export (Ticket #140)", () => {
  test("Seam G4.1: Efficiency Scorecard headline strip leads with Tokens Avoided and Token Reduction and moves realized USD savings to supporting sub-line", async () => {
    const scorecard = makeLiveLikeScorecard();
    const ssrHtml = renderToStaticMarkup(
      healthyScorecardElement(scorecard, { apiBaseUrl: "" })
    );

    const tokensIdx = ssrHtml.indexOf("<dt>Tokens Avoided</dt>");
    const reductionIdx = ssrHtml.indexOf("<dt>Token Reduction</dt>");
    assert.notEqual(tokensIdx, -1, "Expected Tokens Avoided term");
    assert.notEqual(reductionIdx, -1, "Expected Token Reduction term");
    assert.ok(tokensIdx < reductionIdx, "Tokens Avoided must precede Token Reduction");
    assert.doesNotMatch(ssrHtml, /Civic Compute Saved/i);
    assert.match(ssrHtml, /class="gridlock-kpi-sub"[^>]*>[^<]*\$1\.04/);

    await withWidgetDom(async ({ container, root }) => {
      await act(async () => {
        root.render(healthyScorecardElement(scorecard, { apiBaseUrl: "" }));
      });

      const terms = Array.from(container.querySelectorAll(".gridlock-headline-stat dt")).map(
        (el) => el.textContent?.trim()
      );
      assert.deepEqual(terms, ["Tokens Avoided", "Token Reduction"]);

      const kpiValues = Array.from(container.querySelectorAll(".gridlock-kpi-value")).map(
        (el) => el.textContent?.trim() ?? ""
      );
      assert.equal(kpiValues.length, 2);
      assert.ok(kpiValues.every((val) => !val.includes("$")), "Realized USD savings must not render as a headline KPI value");

      const subLines = Array.from(container.querySelectorAll(".gridlock-kpi-sub")).map(
        (el) => el.textContent?.trim() ?? ""
      );
      assert.match(subLines.join(" "), /\$1\.04/);
      assert.match(subLines.join(" "), /19,766 actual LLM tokens/);
      assert.match(subLines.join(" "), /100\/104 deterministic runs/);
    });
  });

  test("Seam G4.2: Healthy zero-repair copy explicitly distinguishes deterministic Connector sweeps from agentic Stateful Painter Agent runs", async () => {
    const scorecardWithPainterRuns = makeLiveLikeScorecard();
    const scorecardZeroAgentic: EfficiencyScorecard = {
      ...DEFAULT_EFFICIENCY_SCORECARD,
      totalRunsCount: 4,
      deterministicRunsCount: 4,
      agenticRunsCount: 0,
      naiveTokensAvoided: 316_000,
      estimatedCostSavedUsd: 0.79,
      updatedAt: "2026-10-30T14:00:00.000Z",
    };

    const withPainterHtml = renderToStaticMarkup(
      healthyScorecardElement(scorecardWithPainterRuns)
    );
    assert.match(withPainterHtml, /deterministic Connector sweeps/i);
    assert.match(
      withPainterHtml,
      /4 workspace agentic runs reflect Stateful Painter Agent turns or other non-connector stages, not failures on this Connector/i
    );
    assert.doesNotMatch(withPainterHtml, /100% deterministic uptime/i);

    const zeroAgenticHtml = renderToStaticMarkup(
      healthyScorecardElement(scorecardZeroAgentic)
    );
    assert.match(zeroAgenticHtml, /deterministic Connector sweeps/i);
    assert.match(zeroAgenticHtml, /Stateful Painter Agent/i);

    await withWidgetDom(async ({ container, root }) => {
      await act(async () => {
        root.render(healthyScorecardElement(scorecardWithPainterRuns));
      });

      const emptyText = container.querySelector(".gridlock-empty-row")?.textContent ?? "";
      assert.match(emptyText, /deterministic Connector sweeps/i);
      assert.match(
        emptyText,
        /4 workspace agentic runs reflect Stateful Painter Agent turns or other non-connector stages, not failures on this Connector/i
      );
    });
  });

  test("Seam G4.3: Same-day cumulative chart disambiguates x-axis endpoints and preserves WCAG contrast and 44x44 hit targets across diurnal and nocturnal themes", async () => {
    const sameDayDistinctTimes = makeLiveLikeScorecard();
    const sameDayIdenticalTimes: EfficiencyScorecard = {
      ...DEFAULT_EFFICIENCY_SCORECARD,
      totalRunsCount: 3,
      deterministicRunsCount: 3,
      naiveTokensAvoided: 24_000,
      tokenReductionPercentage: 100,
      updatedAt: "2026-11-30T14:00:00.000Z",
      recentRuns: makeSameDayRuns(3, "2026-11-30T14:00:00.000Z", 0),
    };
    const singleRunScorecard: EfficiencyScorecard = {
      ...DEFAULT_EFFICIENCY_SCORECARD,
      totalRunsCount: 1,
      deterministicRunsCount: 1,
      naiveTokensAvoided: 8_000,
      tokenReductionPercentage: 100,
      updatedAt: "2026-11-30T14:00:00.000Z",
      recentRuns: makeSameDayRuns(1, "2026-11-30T14:00:00.000Z", 0),
    };

    const distinctSsr = renderToStaticMarkup(
      healthyScorecardElement(sameDayDistinctTimes, { theme: "diurnal" })
    );
    assert.match(distinctSsr, /Run 55 \(09:15 UTC\)/);
    assert.match(distinctSsr, /2026-11-30 · 50 recent runs/);
    assert.match(distinctSsr, /Run 104 \(19:03 UTC\)/);
    assert.match(extractStylesheetText(distinctSsr), /:where\(\.gridlock-chart-axis\)\s*\{[^}]*flex-wrap:\s*wrap/);
    assert.match(extractStylesheetText(distinctSsr), /:where\(\.gridlock-tab-indicator\)\s*\{[^}]*background-color:\s*var\(--gridlock-accent-ink\)/);

    const nocturnalHealedSsr = renderToStaticMarkup(
      <GridlockRepairChangelogWidget
        {...HealedWithAmortization.args}
        theme="nocturnal"
      />
    );
    assert.match(nocturnalHealedSsr, /data-series="avoided"[^>]*stroke="var\(--gridlock-ink\)"/);
    assert.match(nocturnalHealedSsr, /data-series="actual"[^>]*stroke="var\(--gridlock-accent-ink\)"/);
    assert.match(nocturnalHealedSsr, /<button[^>]*type="button"[^>]*class="gridlock-chart-marker"[^>]*aria-pressed="(?:true|false)"/);
    assert.match(extractStylesheetText(nocturnalHealedSsr), /:where\(\.gridlock-chart-marker\)\s*\{[^}]*min-inline-size:\s*1\.5rem;[^}]*min-block-size:\s*1\.5rem;/);

    await withWidgetDom(async ({ container, root }) => {
      await act(async () => {
        root.render(healthyScorecardElement(sameDayIdenticalTimes, { theme: "nocturnal" }));
      });
      const spansSameMin = Array.from(container.querySelectorAll(".gridlock-chart-axis span")).map(
        (el) => el.textContent?.trim() ?? ""
      );
      assert.deepEqual(spansSameMin, ["Run 1", "2026-11-30 · 3 recent runs", "Run 3"]);
      assert.notEqual(spansSameMin[0], spansSameMin[2]);

      await act(async () => {
        root.render(healthyScorecardElement(singleRunScorecard, { theme: "diurnal" }));
      });
      const spansSingle = Array.from(container.querySelectorAll(".gridlock-chart-axis span")).map(
        (el) => el.textContent?.trim() ?? ""
      );
      assert.deepEqual(spansSingle, ["Baseline", "2026-11-30 · 1 recent run", "Run 1 (14:00 UTC)"]);
    });
  });

  test("Seam G4.4: Export Field Notes (.md) includes clean .md download filename and safe target/rel attributes without navigating the active tab", async () => {
    const scorecard = makeLiveLikeScorecard();
    const ssrHtml = renderToStaticMarkup(
      healthyScorecardElement(scorecard, { apiBaseUrl: "" })
    );
    assert.match(ssrHtml, /<a[^>]*class="gridlock-md-link"[^>]*download="gridlock-repair-changelog-tdlr-tabs\.md"/);
    assert.match(ssrHtml, /<a[^>]*class="gridlock-md-link"[^>]*target="_blank"/);
    assert.match(ssrHtml, /<a[^>]*class="gridlock-md-link"[^>]*rel="noopener noreferrer"/);

    await withWidgetDom(async ({ window: win, container, root }) => {
      await act(async () => {
        root.render(
          healthyScorecardElement(scorecard, { connectorId: "ercot-gis", apiBaseUrl: "" })
        );
      });

      const exportLink = container.querySelector("a.gridlock-md-link") as HTMLAnchorElement | null;
      assert.ok(exportLink, "Expected Export Field Notes (.md) anchor");
      assert.equal(exportLink.getAttribute("href"), "/api/repairs/changelog?connector_id=ercot-gis&format=md");
      assert.equal(exportLink.getAttribute("download"), "gridlock-repair-changelog-ercot-gis.md");
      assert.equal(exportLink.getAttribute("target"), "_blank");
      assert.equal(exportLink.getAttribute("rel"), "noopener noreferrer");

      const hrefBefore = win.location.href;
      await act(async () => {
        exportLink.click();
      });
      assert.equal(win.location.href, hrefBefore, "Clicking export must not navigate the active SPA page");
    });
  });
});

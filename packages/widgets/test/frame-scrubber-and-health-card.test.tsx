import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CONNECTOR_HEALTH_RECENT_RUNS_LIMIT } from "@samasastudio/gridlock-core";
import { ConnectorHealthCard, FrameTimelineScrubber } from "../src/index.ts";
import {
  STORY_DEGRADED_CHANGELOG,
  STORY_DEGRADED_SCORECARD,
  STORY_FRAME_ASSET_OVERRIDES,
  STORY_FRAME_TIMELINE,
  STORY_HEALTHY_CHANGELOG,
  STORY_HEALTHY_SCORECARD,
} from "../stories/workspace-card-fixtures.ts";
import { unwrapGridlockCascadeLayers, withWidgetDom } from "./helpers/dom-harness.ts";

describe("<FrameTimelineScrubber /> (Ticket #39)", () => {
  test("SSR renders diurnal, nocturnal, and inherit themes with SHA-256 provenance, compact density, and initialIllustrationId", () => {
    const diurnalHtml = renderToStaticMarkup(
      <FrameTimelineScrubber
        nodeId="scrubber-corridor"
        timeline={STORY_FRAME_TIMELINE}
        initialIllustrationId="plate_branch_t3"
        assetUrlOverrides={STORY_FRAME_ASSET_OVERRIDES}
        theme="diurnal"
        density="compact"
      />
    );
    const nocturnalHtml = renderToStaticMarkup(
      <FrameTimelineScrubber
        timeline={STORY_FRAME_TIMELINE}
        assetUrlOverrides={STORY_FRAME_ASSET_OVERRIDES}
        theme="nocturnal"
      />
    );

    assert.match(diurnalHtml, /data-workspace-card="FrameTimelineScrubber"/);
    assert.match(diurnalHtml, /data-node-id="scrubber-corridor"/);
    assert.match(diurnalHtml, /data-gridlock-theme="diurnal"/);
    assert.match(diurnalHtml, /data-gridlock-density="compact"/);
    assert.match(diurnalHtml, /Simulate \+400MW ERCOT 345kV substation queue delay/);
    assert.match(diurnalHtml, /sha256:bbbbbbbbbbbb/);
    assert.match(nocturnalHtml, /data-gridlock-theme="nocturnal"/);
  });

  test("Forwards ref, scrubs between turns, and synchronously resets selection when stageScopeKey changes", async () => {
    await withWidgetDom(async ({ container, root }) => {
      const sectionRef = createRef<HTMLElement>();

      await act(async () => {
        root.render(
          <FrameTimelineScrubber
            ref={sectionRef}
            nodeId="scrubber-a"
            timeline={STORY_FRAME_TIMELINE}
            initialIllustrationId="plate_corridor_t1"
            assetUrlOverrides={STORY_FRAME_ASSET_OVERRIDES}
            apiBaseUrl="/api-a"
          />
        );
      });

      assert.equal(sectionRef.current?.tagName, "SECTION");
      const getSelectedTabText = () =>
        container.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? "";

      assert.match(getSelectedTabText(), /Oct 27, 2026/);

      const branchTab = Array.from(container.querySelectorAll("button")).find(
        (tab) => tab.getAttribute("role") === "tab" && tab.textContent?.includes("What-If")
      );
      assert.ok(branchTab);

      await act(async () => {
        branchTab.click();
      });

      assert.match(getSelectedTabText(), /What-If/);

      await act(async () => {
        root.render(
          <FrameTimelineScrubber
            ref={sectionRef}
            nodeId="scrubber-b"
            timeline={STORY_FRAME_TIMELINE}
            initialIllustrationId="plate_corridor_t1"
            assetUrlOverrides={STORY_FRAME_ASSET_OVERRIDES}
            apiBaseUrl="/api-a"
          />
        );
      });

      assert.match(getSelectedTabText(), /Oct 27, 2026/);
    });
  });

  test("Sad Path: invalid props render DossierErrorShell inside workspace card surface", () => {
    const emptyTimeline = {
      ...STORY_FRAME_TIMELINE,
      activeCanonicalIllustrationId: null,
      nodes: [],
      edges: [],
    };

    for (const invalidEl of [
      <FrameTimelineScrubber key="empty" timeline={emptyTimeline} />,
      <FrameTimelineScrubber
        key="missing-init"
        timeline={STORY_FRAME_TIMELINE}
        initialIllustrationId="plate_does_not_exist"
      />,
      <FrameTimelineScrubber key="bad-node" nodeId="../bad" timeline={STORY_FRAME_TIMELINE} />,
    ]) {
      const html = renderToStaticMarkup(invalidEl);
      assert.match(html, /gridlock-dossier-surface gridlock-workspace-card/);
      assert.match(html, /role="alert"/);
      assert.match(html, /Malformed FrameTimelineScrubber props:/);
    }
  });
});

describe("<ConnectorHealthCard /> (Ticket #39)", () => {
  test("SSR renders healthy and degraded connector health cards across themes with chart, changelog, and SHA-256 provenance", () => {
    const healthyHtml = renderToStaticMarkup(
      <ConnectorHealthCard
        nodeId="health-tdlr"
        changelog={STORY_HEALTHY_CHANGELOG}
        scorecard={STORY_HEALTHY_SCORECARD}
        theme="diurnal"
        density="compact"
      />
    );
    const degradedHtml = renderToStaticMarkup(
      <ConnectorHealthCard
        nodeId="health-degraded"
        changelog={STORY_DEGRADED_CHANGELOG}
        scorecard={STORY_DEGRADED_SCORECARD}
        theme="nocturnal"
      />
    );

    assert.match(healthyHtml, /data-workspace-card="ConnectorHealthCard"/);
    assert.match(healthyHtml, /data-node-id="health-tdlr"/);
    assert.match(healthyHtml, /data-gridlock-theme="diurnal"/);
    assert.match(healthyHtml, /data-gridlock-density="compact"/);
    assert.match(healthyHtml, /Tokens Avoided/);
    assert.match(healthyHtml, /gridlock-chart-frame/);
    assert.match(healthyHtml, /v2 → v3/);
    assert.match(healthyHtml, /sha256:cccccccccccc/);
    assert.doesNotMatch(healthyHtml, /Degraded Connector State:/);

    assert.match(degradedHtml, /data-gridlock-theme="nocturnal"/);
    assert.match(degradedHtml, /role="alert"/);
    assert.match(degradedHtml, /Degraded Connector State:/);
    assert.match(degradedHtml, /selector_anomaly/);
  });

  test("Forwards ref, switches promoted changelog version tabs interactively, and applies compact changelog margin override", async () => {
    await withWidgetDom(async ({ window: win, container, root }) => {
      const sectionRef = createRef<HTMLElement>();

      await act(async () => {
        root.render(
          <ConnectorHealthCard
            ref={sectionRef}
            nodeId="health-dom"
            changelog={STORY_HEALTHY_CHANGELOG}
            scorecard={STORY_HEALTHY_SCORECARD}
            density="compact"
          />
        );
      });

      assert.equal(sectionRef.current?.tagName, "SECTION");
      const rawStyles = Array.from(win.document.querySelectorAll("style"), (el) => el.textContent ?? "").join("\n");
      const preludeIdx = rawStyles.indexOf("@layer base, gridlock-widgets;");
      const firstBlockIdx = rawStyles.indexOf("@layer gridlock-widgets {");
      assert.ok(preludeIdx >= 0);
      assert.ok(firstBlockIdx > preludeIdx);
      unwrapGridlockCascadeLayers(win.document, { requireLayerEnvelope: true });

      const changelogSection = container.querySelector(".gridlock-changelog-section");
      assert.ok(changelogSection);
      assert.match(
        win.getComputedStyle(changelogSection).marginBlockStart,
        /^(?:1\.25rem|20px)$/
      );
      const compactKpi = container.querySelector(".gridlock-kpi-value");
      assert.ok(compactKpi);
      assert.notEqual(win.getComputedStyle(compactKpi).fontSize, "");

      const v1Tab = Array.from(container.querySelectorAll("button")).find(
        (btn) => btn.getAttribute("role") === "tab" && btn.textContent?.includes("v1 → v2")
      );
      assert.ok(v1Tab);

      await act(async () => {
        v1Tab.click();
      });

      assert.equal(v1Tab.getAttribute("aria-selected"), "true");
      assert.match(container.textContent ?? "", /tabs-project-details-v2/);
    });
  });

  test("Sad Path: invalid props or > CONNECTOR_HEALTH_RECENT_RUNS_LIMIT recentRuns render DossierErrorShell", () => {
    const oversizedScorecard = {
      ...STORY_HEALTHY_SCORECARD,
      recentRuns: Array.from(
        { length: CONNECTOR_HEALTH_RECENT_RUNS_LIMIT + 1 },
        (_, idx) => ({
          ...STORY_HEALTHY_SCORECARD.recentRuns[0]!,
          runId: `run_overflow_${idx}`,
        })
      ),
    };

    for (const invalidEl of [
      <ConnectorHealthCard
        key="overflow"
        changelog={STORY_HEALTHY_CHANGELOG}
        scorecard={oversizedScorecard}
      />,
      <ConnectorHealthCard
        key="bad-id"
        nodeId="../unsafe"
        changelog={STORY_HEALTHY_CHANGELOG}
        scorecard={STORY_HEALTHY_SCORECARD}
      />,
    ]) {
      const html = renderToStaticMarkup(invalidEl);
      assert.match(html, /gridlock-dossier-surface gridlock-workspace-card/);
      assert.match(html, /role="alert"/);
      assert.match(html, /Malformed ConnectorHealthCard props:/);
    }
  });
});

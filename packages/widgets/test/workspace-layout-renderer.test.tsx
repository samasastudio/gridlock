import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { WorkspaceLayout } from "@samasastudio/gridlock-core";
import {
  ProjectDossierCard,
  WorkspaceCardErrorBoundary,
  WorkspaceLayoutRenderer,
} from "../src/index.ts";
import {
  STORY_FRAME_ASSET_OVERRIDES,
  STORY_FRAME_TIMELINE,
  STORY_HEALTHY_CHANGELOG,
  STORY_HEALTHY_SCORECARD,
} from "../stories/workspace-card-fixtures.ts";
import { makeCitedProject, makeInterleavedObservations } from "./helpers/workspace-card-fixtures.ts";
import { unwrapGridlockCascadeLayers, withWidgetDom } from "./helpers/dom-harness.ts";

function ThrowingCard(props: { shouldThrow: boolean }) {
  if (props.shouldThrow) {
    throw new Error("Simulated card render crash");
  }
  return <div data-recovered-card="true">Recovered sibling content</div>;
}

function makeAllFiveNodesLayout(): WorkspaceLayout {
  const project = makeCitedProject();
  return {
    version: 1,
    generatedAt: "2026-11-20T12:00:00.000Z",
    isEmpty: false,
    nodes: [
      { nodeId: "node-dossier", component: "ProjectDossierCard", citedProject: project },
      {
        nodeId: "node-scrubber",
        component: "FrameTimelineScrubber",
        timeline: STORY_FRAME_TIMELINE,
        initialIllustrationId: "plate_corridor_t2",
      },
      {
        nodeId: "node-obs",
        component: "ObservationTimeline",
        projectNumbers: ["TABS2027003697", "TABS2027004112"],
        observations: [...makeInterleavedObservations()],
      },
      { nodeId: "node-compare", component: "MetricComparisonTable", rows: [project] },
      {
        nodeId: "node-health",
        component: "ConnectorHealthCard",
        changelog: STORY_HEALTHY_CHANGELOG,
        scorecard: STORY_HEALTHY_SCORECARD,
      },
    ],
  };
}

describe("<WorkspaceCardErrorBoundary /> & <WorkspaceLayoutRenderer /> (Ticket #39)", () => {
  test("WorkspaceCardErrorBoundary isolates a throwing child without unmounting siblings and resets on resetKey change", async () => {
    const originalConsoleError = console.error;
    console.error = () => {};

    try {
      await withWidgetDom(async ({ container, root }) => {
        const siblingProject = makeCitedProject();

        await act(async () => {
          root.render(
            <div>
              <WorkspaceCardErrorBoundary
                resetKey="v1"
                nodeId="crashing-card"
                componentName="ProjectDossierCard"
                theme="diurnal"
                density="compact"
              >
                <ThrowingCard shouldThrow />
              </WorkspaceCardErrorBoundary>
              <ProjectDossierCard nodeId="healthy-sibling" citedProject={siblingProject} />
            </div>
          );
        });

        const errorCard = container.querySelector('[data-workspace-card-error="true"]');
        const healthySibling = container.querySelector('[data-node-id="healthy-sibling"]');
        assert.ok(errorCard, "Expected bounded mineral alert card for crashing child");
        assert.ok(healthySibling, "Expected sibling card to remain mounted");
        assert.equal(errorCard.getAttribute("data-node-id"), "crashing-card");
        assert.equal(errorCard.getAttribute("data-gridlock-density"), "compact");
        assert.match(errorCard.textContent ?? "", /Simulated card render crash/);

        await act(async () => {
          root.render(
            <div>
              <WorkspaceCardErrorBoundary
                resetKey="v2"
                nodeId="crashing-card"
                componentName="ProjectDossierCard"
                theme="diurnal"
                density="compact"
              >
                <ThrowingCard shouldThrow={false} />
              </WorkspaceCardErrorBoundary>
              <ProjectDossierCard nodeId="healthy-sibling" citedProject={siblingProject} />
            </div>
          );
        });

        assert.equal(container.querySelector('[data-workspace-card-error="true"]'), null);
        assert.ok(container.querySelector('[data-recovered-card="true"]'));
      });
    } finally {
      console.error = originalConsoleError;
    }
  });

  test("WorkspaceLayoutRenderer renders all 5 WorkspaceCardNode types with compact nested density, ref forwarding, and SHA-256 provenance across themes", async () => {
    const layout = makeAllFiveNodesLayout();
    const diurnalHtml = renderToStaticMarkup(
      <WorkspaceLayoutRenderer
        layout={layout}
        theme="diurnal"
        assetUrlOverrides={STORY_FRAME_ASSET_OVERRIDES}
      />
    );
    const nocturnalHtml = renderToStaticMarkup(
      <WorkspaceLayoutRenderer
        layout={layout}
        theme="nocturnal"
        assetUrlOverrides={STORY_FRAME_ASSET_OVERRIDES}
      />
    );

    assert.match(diurnalHtml, /data-gridlock-theme="diurnal"/);
    assert.match(nocturnalHtml, /data-gridlock-theme="nocturnal"/);
    assert.match(diurnalHtml, /data-workspace-card="ProjectDossierCard"/);
    assert.match(diurnalHtml, /data-workspace-card="FrameTimelineScrubber"/);
    assert.match(diurnalHtml, /data-workspace-card="ObservationTimeline"/);
    assert.match(diurnalHtml, /data-workspace-card="MetricComparisonTable"/);
    assert.match(diurnalHtml, /data-workspace-card="ConnectorHealthCard"/);
    assert.match(diurnalHtml, /data-gridlock-density="compact"/);
    assert.match(diurnalHtml, /sha256:aaaaaaaaaaaa/);
    assert.match(diurnalHtml, /sha256:cccccccccccc/);
    assert.doesNotMatch(diurnalHtml, /data-workspace-card-error="true"/);

    await withWidgetDom(async ({ window: win, container, root }) => {
      const layoutRef = createRef<HTMLDivElement>();
      await act(async () => {
        root.render(
          <WorkspaceLayoutRenderer
            ref={layoutRef}
            layout={layout}
            theme="diurnal"
            assetUrlOverrides={STORY_FRAME_ASSET_OVERRIDES}
          />
        );
      });
      assert.equal(layoutRef.current?.tagName, "DIV");
      unwrapGridlockCascadeLayers(win.document, { requireLayerEnvelope: true });

      const nestedChangelog = container.querySelector(
        '[data-workspace-card="ConnectorHealthCard"] .gridlock-changelog-section'
      );
      assert.ok(nestedChangelog);
      assert.match(
        win.getComputedStyle(nestedChangelog).marginBlockStart,
        /^(?:1\.25rem|20px)$/
      );

      const nestedKpi = container.querySelector(
        '[data-workspace-card="ConnectorHealthCard"] .gridlock-kpi-value'
      );
      assert.ok(nestedKpi);
      assert.equal(win.getComputedStyle(nestedKpi).lineHeight, "1.08");

      await act(async () => {
        root.render(
          <div className="gridlock-dossier-surface">
            <WorkspaceLayoutRenderer
              layout={layout}
              theme="inherit"
              assetUrlOverrides={STORY_FRAME_ASSET_OVERRIDES}
            />
          </div>
        );
      });
      const nestedLayoutEl = container.querySelector(".gridlock-workspace-layout");
      assert.ok(nestedLayoutEl);
      const nestedStyle = win.getComputedStyle(nestedLayoutEl);
      assert.equal(nestedStyle.padding, "0px");
      assert.equal(nestedStyle.backgroundColor, "transparent");
      assert.equal(nestedStyle.borderTopWidth, "0px");
    });
  });

  test("Sad Path: per-node schema validation isolates malformed/unknown nodes without unmounting valid siblings, and empty layout renders styled notice", async () => {
    const validNode = makeAllFiveNodesLayout().nodes[0]!;
    const malformedLayout = {
      version: 1,
      generatedAt: "2026-11-20T12:00:00.000Z",
      isEmpty: false,
      nodes: [
        validNode,
        { nodeId: "unknown-card", component: "UnknownFutureCard", payload: {} },
        { nodeId: "broken-dossier", component: "ProjectDossierCard", citedProject: null },
      ],
    } as unknown as WorkspaceLayout;

    const malformedHtml = renderToStaticMarkup(<WorkspaceLayoutRenderer layout={malformedLayout} />);
    assert.match(malformedHtml, /data-node-id="node-dossier"/);
    assert.match(malformedHtml, /data-node-id="unknown-card"/);
    assert.match(malformedHtml, /data-node-id="broken-dossier"/);
    assert.equal(
      (malformedHtml.match(/data-workspace-card-error="true"/g) ?? []).length,
      2
    );

    const emptyLayout: WorkspaceLayout = {
      version: 1,
      generatedAt: "2026-11-20T12:00:00.000Z",
      isEmpty: true,
      nodes: [],
    };
    const emptyHtml = renderToStaticMarkup(
      <WorkspaceLayoutRenderer
        layout={emptyLayout}
        emptyTitle="No Matching Corridor Filings"
        emptyMessage="Adjust your query filters to hydrate workspace cards."
      />
    );
    assert.match(emptyHtml, /data-workspace-layout-empty="true"/);
    assert.match(emptyHtml, /No Matching Corridor Filings/);
    assert.match(emptyHtml, /Adjust your query filters to hydrate workspace cards\./);

    await withWidgetDom(async ({ window: win, container, root }) => {
      await act(async () => {
        root.render(
          <WorkspaceLayoutRenderer
            layout={emptyLayout}
            emptyTitle="No Matching Corridor Filings"
            emptyMessage="Adjust your query filters to hydrate workspace cards."
          />
        );
      });

      unwrapGridlockCascadeLayers(win.document, { requireLayerEnvelope: true });
      const emptyRow = container.querySelector(".gridlock-workspace-empty .gridlock-empty-row");
      assert.ok(emptyRow);
      assert.equal(win.getComputedStyle(emptyRow).display, "flex");
    });
  });
});

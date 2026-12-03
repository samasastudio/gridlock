import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DossierStatusBadge,
  MetricComparisonTable,
  ObservationTimeline,
  ProjectDossierCard,
  type GridlockWidgetDensity,
} from "../src/index.ts";
import {
  makeCitedProject,
  makeInterleavedObservations,
} from "./helpers/workspace-card-fixtures.ts";
import {
  extractStylesheetText,
  unwrapGridlockCascadeLayers,
  withWidgetDom,
} from "./helpers/dom-harness.ts";

describe("Atlas Dossier Wave 6 Compact Density & Milestone Readiness (Ticket #138)", () => {
  test("Seam G2.4: Wave 6 readiness adds tone='milestone' for ObservationTimeline and density='compact' across Workspace Layout cards", async () => {
    const observations = makeInterleavedObservations();
    const milestoneBadgeHtml = renderToStaticMarkup(
      <DossierStatusBadge tone="milestone" label="2 $25M+ milestones" />
    );
    assert.match(milestoneBadgeHtml, /data-tone="milestone"/);
    assert.doesNotMatch(milestoneBadgeHtml, /data-tone="alert"/);

    const timelineCardHtml = renderToStaticMarkup(
      <ObservationTimeline
        projectNumbers={["TABS2027003697", "TABS2027004112"]}
        observations={observations}
        density="compact"
      />
    );
    assert.match(timelineCardHtml, /data-gridlock-density="compact"/);
    assert.match(timelineCardHtml, /data-tone="milestone"[\s\S]*2 \$25M\+ milestones/);
    assert.doesNotMatch(
      timelineCardHtml.replace(/<style[\s\S]*?<\/style>/g, ""),
      /data-tone="alert"/
    );

    const compactDensity: GridlockWidgetDensity = "compact";
    const dossierCompactHtml = renderToStaticMarkup(
      <ProjectDossierCard citedProject={makeCitedProject()} density={compactDensity} />
    );
    const comparisonCompactHtml = renderToStaticMarkup(
      <MetricComparisonTable rows={[makeCitedProject()]} density={compactDensity} />
    );
    assert.match(dossierCompactHtml, /data-gridlock-density="compact"/);
    assert.match(comparisonCompactHtml, /data-gridlock-density="compact"/);

    const css = extractStylesheetText(dossierCompactHtml);
    assert.match(css, /:where\(\.gridlock-status-badge\[data-tone="milestone"\]\)/);
    assert.match(css, /\[data-gridlock-density="compact"\][\s\S]*\.gridlock-kpi-value/);
    const workspaceOnlyCss = css.slice(css.indexOf(".gridlock-workspace-card"));
    assert.doesNotMatch(
      workspaceOnlyCss,
      /clamp\(1\.375rem,\s*1\.2rem\s*\+\s*0\.65vw,\s*1\.75rem\)/,
      "workspace-card-styles must inherit compact KPI font-size from dossier-styles without duplication"
    );
    assert.doesNotMatch(
      workspaceOnlyCss,
      /padding:\s*clamp\(0\.95rem,\s*0\.85rem\s*\+\s*1cqi,\s*1\.35rem\)/,
      "workspace-card-styles must inherit compact surface padding from dossier-styles without duplication"
    );

    const standaloneCardHtml = renderToStaticMarkup(
      <ProjectDossierCard citedProject={makeCitedProject()} />
    );
    assert.doesNotMatch(
      standaloneCardHtml.replace(/<style[\s\S]*?<\/style>/g, ""),
      /data-gridlock-density=/
    );

    await withWidgetDom(async ({ window: win, container, root }) => {
      await act(async () => {
        root.render(
          <div>
            <ProjectDossierCard citedProject={makeCitedProject()} density="compact" />
            <ObservationTimeline
              projectNumbers={["TABS2027003697", "TABS2027004112"]}
              observations={observations}
              density="compact"
            />
            <article className="gridlock-dossier-surface" data-gridlock-theme="diurnal">
              <ProjectDossierCard citedProject={makeCitedProject()} />
              <ProjectDossierCard citedProject={makeCitedProject()} density="comfortable" />
            </article>
          </div>
        );
      });

      unwrapGridlockCascadeLayers(win.document);

      const compactCard = container.querySelector('.gridlock-project-dossier-card[data-gridlock-density="compact"]');
      const compactTimeline = container.querySelector('.gridlock-observation-timeline[data-gridlock-density="compact"]');
      const autoNestedCard = container.querySelector('article.gridlock-dossier-surface > .gridlock-project-dossier-card:not([data-gridlock-density])');
      const optOutNestedCard = container.querySelector('article.gridlock-dossier-surface > .gridlock-project-dossier-card[data-gridlock-density="comfortable"]');
      assert.ok(compactCard);
      assert.ok(compactTimeline);
      assert.ok(autoNestedCard);
      assert.ok(optOutNestedCard);

      const compactHeader = compactCard.querySelector(".gridlock-repair-header");
      const compactKpi = compactCard.querySelector(".gridlock-kpi-value");
      const compactSpecimen = compactCard.querySelector(".gridlock-workspace-specimen");
      const compactLead = compactCard.querySelector(".gridlock-workspace-lead");
      const compactRail = compactTimeline.querySelector(".gridlock-timeline-rail");
      const autoKpi = autoNestedCard.querySelector(".gridlock-kpi-value");
      const autoSpecimen = autoNestedCard.querySelector(".gridlock-workspace-specimen");
      const autoLead = autoNestedCard.querySelector(".gridlock-workspace-lead");
      const optOutKpi = optOutNestedCard.querySelector(".gridlock-kpi-value");
      const optOutSpecimen = optOutNestedCard.querySelector(".gridlock-workspace-specimen");
      assert.ok(compactHeader);
      assert.ok(compactKpi);
      assert.ok(compactSpecimen);
      assert.ok(compactLead);
      assert.ok(compactRail);
      assert.ok(autoKpi);
      assert.ok(autoSpecimen);
      assert.ok(autoLead);
      assert.ok(optOutKpi);
      assert.ok(optOutSpecimen);

      assert.equal(win.getComputedStyle(compactCard).gap, "1rem");
      assert.equal(win.getComputedStyle(compactHeader).paddingBlockEnd, "0.85rem");
      assert.equal(win.getComputedStyle(compactKpi).lineHeight, "1.08");
      assert.equal(win.getComputedStyle(compactSpecimen).gap, "0.65rem");
      assert.equal(win.getComputedStyle(compactSpecimen).paddingBlockStart, "0.9rem");
      assert.equal(win.getComputedStyle(compactLead).lineHeight, "1.55");
      assert.equal(win.getComputedStyle(compactRail).gap, "1.05rem");

      assert.equal(win.getComputedStyle(autoNestedCard).gap, "1rem");
      assert.equal(win.getComputedStyle(autoNestedCard).getPropertyValue("padding-block"), "1.15rem");
      assert.equal(win.getComputedStyle(autoKpi).lineHeight, "1.08");
      assert.equal(win.getComputedStyle(autoSpecimen).gap, "0.65rem");
      assert.equal(win.getComputedStyle(autoLead).lineHeight, "1.55");

      assert.equal(win.getComputedStyle(optOutNestedCard).getPropertyValue("padding-block"), "1.75rem");
      assert.equal(win.getComputedStyle(optOutKpi).lineHeight, "1.04");
      assert.equal(win.getComputedStyle(optOutSpecimen).gap, "0.85rem");
    });
  });
});

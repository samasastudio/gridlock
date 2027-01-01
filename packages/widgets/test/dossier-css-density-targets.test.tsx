import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DossierStatusBadge,
  GridlockRepairChangelogWidget,
  GridlockTimelineWidget,
  type GridlockWidgetDensity,
} from "../src/index.ts";
import { HealedWithAmortization } from "../stories/GridlockRepairChangelogWidget.stories.tsx";
import { CanonicalAndBranchTimeline } from "../stories/GridlockTimelineWidget.stories.tsx";
import {
  extractStylesheetText,
  unwrapGridlockCascadeLayers,
  withWidgetDom,
} from "./helpers/dom-harness.ts";

function findCssRuleDeclaration(
  css: string,
  selectorFragment: string,
  propertyPattern: RegExp
): { selector: string; body: string } | undefined {
  return Array.from(css.matchAll(/([^{}@]+)\{([^{}]*)\}/g))
    .map((match) => ({
      selector: match[1]!.trim(),
      body: match[2]!.trim(),
    }))
    .find(
      (rule) =>
        rule.selector.includes(selectorFragment) &&
        propertyPattern.test(rule.body)
    );
}

describe("Atlas Dossier Compact Density & Milestone Readiness on Retained Widgets (Ticket #138)", () => {
  test("Seam G2.4: retains tone='milestone' and applies density='compact', nested-surface scaling, and density='comfortable' opt-out across GridlockTimelineWidget and GridlockRepairChangelogWidget", async () => {
    const milestoneBadgeHtml = renderToStaticMarkup(
      <DossierStatusBadge tone="milestone" label="2 $25M+ milestones" />
    );
    assert.match(milestoneBadgeHtml, /data-tone="milestone"/);
    assert.doesNotMatch(milestoneBadgeHtml, /data-tone="alert"/);

    const compactDensity: GridlockWidgetDensity = "compact";
    const timelineCompactHtml = renderToStaticMarkup(
      <GridlockTimelineWidget
        {...CanonicalAndBranchTimeline.args}
        density={compactDensity}
      />
    );
    const repairCompactHtml = renderToStaticMarkup(
      <GridlockRepairChangelogWidget
        {...HealedWithAmortization.args}
        density={compactDensity}
      />
    );
    assert.match(timelineCompactHtml, /data-gridlock-density="compact"/);
    assert.match(repairCompactHtml, /data-gridlock-density="compact"/);

    const standaloneTimelineHtml = renderToStaticMarkup(
      <GridlockTimelineWidget {...CanonicalAndBranchTimeline.args} />
    );
    assert.doesNotMatch(
      standaloneTimelineHtml.replace(/<style[\s\S]*?<\/style>/g, ""),
      /data-gridlock-density=/
    );

    const css = extractStylesheetText(timelineCompactHtml);
    assert.match(css, /:where\(\.gridlock-status-badge\[data-tone="milestone"\]\)/);
    assert.match(css, /\[data-gridlock-density="compact"\][\s\S]*\.gridlock-kpi-value/);

    await withWidgetDom(async ({ window: win, container, root }) => {
      await act(async () => {
        root.render(
          <div>
            <GridlockTimelineWidget
              {...CanonicalAndBranchTimeline.args}
              theme="diurnal"
              density="compact"
            />
            <GridlockRepairChangelogWidget
              {...HealedWithAmortization.args}
              theme="diurnal"
              density="compact"
            />
            <article className="gridlock-dossier-surface" data-gridlock-theme="diurnal">
              <GridlockTimelineWidget
                {...CanonicalAndBranchTimeline.args}
                theme="diurnal"
              />
              <GridlockRepairChangelogWidget
                {...HealedWithAmortization.args}
                theme="diurnal"
                density="comfortable"
              />
              <DossierStatusBadge tone="milestone" label="Verified milestone" />
              <DossierStatusBadge tone="alert" label="Unverified preview" />
            </article>
          </div>
        );
      });

      const unwrappedSheets = unwrapGridlockCascadeLayers(win.document, {
        requireLayerEnvelope: true,
      });
      const combinedCss = unwrappedSheets.join("\n");

      const compactTimeline = container.querySelector(
        '.gridlock-timeline-widget[data-gridlock-density="compact"]'
      );
      const compactRepair = container.querySelector(
        '.gridlock-repair-widget[data-gridlock-density="compact"]'
      );
      const autoNestedTimeline = container.querySelector(
        "article.gridlock-dossier-surface > .gridlock-timeline-widget:not([data-gridlock-density])"
      );
      const optOutNestedRepair = container.querySelector(
        'article.gridlock-dossier-surface > .gridlock-repair-widget[data-gridlock-density="comfortable"]'
      );
      const milestoneBadge = container.querySelector(
        'article.gridlock-dossier-surface > .gridlock-status-badge[data-tone="milestone"]'
      );
      const alertBadge = container.querySelector(
        'article.gridlock-dossier-surface > .gridlock-status-badge[data-tone="alert"]'
      );

      assert.ok(compactTimeline);
      assert.ok(compactRepair);
      assert.ok(autoNestedTimeline);
      assert.ok(optOutNestedRepair);
      assert.ok(milestoneBadge);
      assert.ok(alertBadge);

      const compactTimelineKpi = compactTimeline.querySelector(".gridlock-kpi-value");
      const compactRepairKpi = compactRepair.querySelector(".gridlock-kpi-value");
      const autoNestedKpi = autoNestedTimeline.querySelector(".gridlock-kpi-value");
      const optOutKpi = optOutNestedRepair.querySelector(".gridlock-kpi-value");
      const milestoneSvg = milestoneBadge.querySelector("svg");

      assert.ok(compactTimelineKpi);
      assert.ok(compactRepairKpi);
      assert.ok(autoNestedKpi);
      assert.ok(optOutKpi);
      assert.ok(milestoneSvg);

      const compactPaddingRule = findCssRuleDeclaration(
        combinedCss,
        '[data-gridlock-density="compact"]',
        /padding:\s*clamp\(0\.95rem,\s*0\.85rem\s*\+\s*1cqi,\s*1\.35rem\)/
      );
      const compactKpiRule = findCssRuleDeclaration(
        combinedCss,
        ':not([data-gridlock-density="comfortable"])',
        /font-size:\s*clamp\(1\.375rem,\s*1\.2rem\s*\+\s*0\.65vw,\s*1\.75rem\)/
      );
      const milestoneRule = findCssRuleDeclaration(
        combinedCss,
        '.gridlock-status-badge[data-tone="milestone"]',
        /border-color:\s*var\(--gridlock-border-strong\)/
      );
      const alertRule = findCssRuleDeclaration(
        combinedCss,
        '.gridlock-status-badge[data-tone="alert"]',
        /border-color:\s*var\(--gridlock-accent-ink\)/
      );

      assert.ok(compactPaddingRule);
      assert.ok(compactKpiRule);
      assert.ok(milestoneRule);
      assert.ok(alertRule);

      assert.equal(compactTimeline.matches(compactPaddingRule.selector), true);
      assert.equal(compactRepair.matches(compactPaddingRule.selector), true);
      assert.equal(autoNestedTimeline.matches(compactPaddingRule.selector), false);
      assert.equal(optOutNestedRepair.matches(compactPaddingRule.selector), false);

      // happy-dom mis-evaluates nested `:where(A, B) :where(C)` descendant chains;
      // expand the exact outer branches and inner target from the mounted CSS rule.
      const kpiSelectorMatch = compactKpiRule.selector.match(
        /^:where\((.+)\)\s+:where\(([^)]+)\)$/
      );
      assert.ok(kpiSelectorMatch);
      const outerBranches = kpiSelectorMatch[1]!.split(",").map((part) => part.trim());
      const expandedKpiSelector = outerBranches
        .map((branch) => `${branch} ${kpiSelectorMatch[2]!.trim()}`)
        .join(", ");

      assert.equal(compactTimelineKpi.matches(expandedKpiSelector), true);
      assert.equal(compactRepairKpi.matches(expandedKpiSelector), true);
      assert.equal(autoNestedKpi.matches(expandedKpiSelector), true);
      assert.equal(optOutKpi.matches(expandedKpiSelector), false);

      assert.equal(milestoneBadge.matches(milestoneRule.selector), true);
      assert.equal(milestoneBadge.matches(alertRule.selector), false);

      const baseKpiRule = findCssRuleDeclaration(
        combinedCss,
        ".gridlock-kpi-value",
        /font-size:\s*clamp\(2rem,\s*1\.65rem\s*\+\s*1\.1vw,\s*2\.75rem\)/
      );
      assert.ok(baseKpiRule);
      assert.notEqual(baseKpiRule.selector, compactKpiRule.selector);
      assert.equal(optOutKpi.matches(".gridlock-kpi-value"), true);

      assert.equal(win.getComputedStyle(alertBadge).borderColor, "#a63a1f");
      assert.notEqual(
        win.getComputedStyle(milestoneBadge).borderColor,
        win.getComputedStyle(alertBadge).borderColor
      );
      assert.equal(win.getComputedStyle(milestoneSvg).color, "#a63a1f");
      assert.equal(win.getComputedStyle(compactTimeline).backgroundColor, "#f4efe6");
      assert.equal(win.getComputedStyle(compactRepair).color, "#22272d");
    });
  });
});

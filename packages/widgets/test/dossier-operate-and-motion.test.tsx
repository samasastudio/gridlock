import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  GridlockRepairChangelogWidget,
  GridlockTimelineWidget,
} from "../src/index.ts";
import { HealedWithAmortization } from "../stories/GridlockRepairChangelogWidget.stories.tsx";
import { CanonicalAndBranchTimeline } from "../stories/GridlockTimelineWidget.stories.tsx";
import {
  extractStylesheetText,
  unwrapGridlockCascadeLayers,
  withWidgetDom,
} from "./helpers/dom-harness.ts";

function stripAtMediaBlock(css: string, mediaCondition: RegExp): string {
  const match = mediaCondition.exec(css);
  if (!match) return css;
  const openIdx = css.indexOf("{", match.index);
  if (openIdx === -1) return css;
  let depth = 0;
  let endIdx = openIdx;
  for (let i = openIdx; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        endIdx = i + 1;
        break;
      }
    }
  }
  return stripAtMediaBlock(css.slice(0, match.index) + css.slice(endIdx), mediaCondition);
}

describe("Atlas Dossier Operate Mode, Overlays & Interaction Craft (Ticket 04)", () => {
  test("Seam G2.5: enforces 0ms chrome snap, gap:0 tablists, overlay blur, @media (hover: hover), tactile press, reduced-motion, and Operate Mode styles", async () => {
    const repairHtml = renderToStaticMarkup(
      <GridlockRepairChangelogWidget {...HealedWithAmortization.args} theme="diurnal" />
    );
    const timelineHtml = renderToStaticMarkup(
      <GridlockTimelineWidget {...CanonicalAndBranchTimeline.args} theme="nocturnal" apiBaseUrl="" />
    );
    const baseAndRepairCss = extractStylesheetText(repairHtml);
    const baseAndTimelineCss = extractStylesheetText(timelineHtml);

    assert.doesNotMatch(baseAndRepairCss, /650ms/);
    assert.doesNotMatch(baseAndTimelineCss, /650ms/);
    assert.doesNotMatch(baseAndRepairCss, /gridlock-project-chip|gridlock-workspace-disclosure/);
    assert.doesNotMatch(baseAndTimelineCss, /\.gridlock-timeline-branch-/);
    assert.match(baseAndRepairCss, /:where\(\.gridlock-tab-list\)\s*\{[^}]*gap:\s*0;/);
    assert.match(baseAndTimelineCss, /:where\(\.gridlock-timeline-stage \.gridlock-tab-list\)\s*\{[^}]*gap:\s*0;/);
    assert.match(baseAndRepairCss, /--gridlock-hover-ink:/);
    assert.match(
      baseAndRepairCss,
      /:where\(\.gridlock-action-btn,\s*\.gridlock-md-link,\s*\.gridlock-copy-chip\):active:not\(:disabled\)\s*\{[^}]*scale\(var\(--press-scale,\s*0\.985\)\)/
    );
    assert.match(
      baseAndTimelineCss,
      /:where\(dialog\.gridlock-lightbox-dialog\)\s*\{[^}]*var\(--gridlock-overlay-surface\)[^}]*var\(--gridlock-overlay-shadow\)[^}]*backdrop-filter:\s*blur\(14px\)/
    );
    assert.match(
      baseAndTimelineCss,
      /:where\(dialog\.gridlock-lightbox-dialog::backdrop\)\s*\{[^}]*var\(--gridlock-overlay-backdrop\)[^}]*backdrop-filter:\s*blur\(6px\)/
    );
    assert.match(
      baseAndTimelineCss,
      /:where\(\.gridlock-timeline-compare-toggle\[aria-pressed="true"\]\)\s*\{[^}]*color:\s*var\(--gridlock-hover-ink\);[^}]*border-color:\s*var\(--gridlock-accent-ink\)/
    );
    assert.match(
      baseAndTimelineCss,
      /:where\(\.gridlock-hop-btn:hover\)\s*\{[^}]*color:\s*var\(--gridlock-ink\);[^}]*background-color:\s*var\(--gridlock-surface-hover\)/
    );
    assert.match(
      baseAndRepairCss,
      /:where\(\.gridlock-diff-table thead\)\s*\{[^}]*background-color:\s*var\(--gridlock-card\)/
    );
    assert.doesNotMatch(stripAtMediaBlock(baseAndRepairCss, /@media\s*\(hover:\s*hover\)/), /:hover\b/);
    assert.doesNotMatch(stripAtMediaBlock(baseAndTimelineCss, /@media\s*\(hover:\s*hover\)/), /:hover\b/);
    assert.match(baseAndRepairCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*transform:\s*none;/);
    assert.match(baseAndTimelineCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*transform:\s*none;/);

    await withWidgetDom(async ({ window: win, container, root }) => {
      await act(async () => {
        root.render(
          <div>
            <div data-surface-mode="operate" id="op-nocturnal">
              <GridlockTimelineWidget {...CanonicalAndBranchTimeline.args} theme="nocturnal" apiBaseUrl="" />
            </div>
            <div className="dark" id="dark-op">
              <div data-surface-mode="operate">
                <GridlockRepairChangelogWidget {...HealedWithAmortization.args} theme="inherit" />
              </div>
            </div>
            <div data-surface-mode="operate" id="op-dark">
              <div className="dark">
                <GridlockRepairChangelogWidget {...HealedWithAmortization.args} theme="inherit" />
              </div>
            </div>
            <div className="dark" id="dark-editorial">
              <GridlockRepairChangelogWidget {...HealedWithAmortization.args} theme="inherit" />
            </div>
          </div>
        );
      });

      unwrapGridlockCascadeLayers(win.document, { requireLayerEnvelope: true });

      const operateNocturnalEl = container.querySelector('#op-nocturnal [data-gridlock-theme="nocturnal"]')!;
      const operateInheritDarkEl = container.querySelector('#dark-op [data-gridlock-theme="inherit"]')!;
      const invertedOperateDarkEl = container.querySelector('#op-dark [data-gridlock-theme="inherit"]')!;
      const editorialInheritDarkEl = container.querySelector('#dark-editorial [data-gridlock-theme="inherit"]')!;
      const operateHeading = operateNocturnalEl.querySelector("h2")!;

      assert.match(win.getComputedStyle(operateNocturnalEl).getPropertyValue("--gridlock-radius").trim(), /6px|var\(--plate-radius/);
      assert.match(win.getComputedStyle(operateNocturnalEl).getPropertyValue("--gridlock-ctrl-radius").trim(), /4px|var\(--ctrl-radius/);
      assert.match(win.getComputedStyle(operateNocturnalEl).getPropertyValue("--gridlock-ctrl-h").trim(), /2rem|var\(--ctrl-h/);
      assert.match(win.getComputedStyle(operateNocturnalEl).getPropertyValue("--gridlock-paper").trim(), /#242c35|var\(--estuary-base/);
      assert.match(win.getComputedStyle(operateNocturnalEl).getPropertyValue("--gridlock-card").trim(), /#2c3540|var\(--estuary-ridge/);
      assert.match(win.getComputedStyle(operateInheritDarkEl).getPropertyValue("--gridlock-card").trim(), /#2c3540|var\(--estuary-ridge/);
      assert.match(win.getComputedStyle(invertedOperateDarkEl).getPropertyValue("--gridlock-paper").trim(), /#242c35|var\(--estuary-base/);
      assert.match(win.getComputedStyle(invertedOperateDarkEl).getPropertyValue("--gridlock-card").trim(), /#2c3540|var\(--estuary-ridge/);
      assert.match(win.getComputedStyle(editorialInheritDarkEl).getPropertyValue("--gridlock-card").trim(), /#242c35|var\(--estuary-base/);
      assert.equal(win.getComputedStyle(operateHeading).fontWeight, "500");
      assert.match(win.getComputedStyle(operateHeading).fontFamily, /Inter/);
    });
  });
});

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

  test("Seam G2.6: hover-surface foreground tokens meet WCAG 2.2 AA and no :hover rule pairs accent-ink on surface-hover", () => {
    const relLuminance = ([r, g, b]: readonly [number, number, number]): number => {
      const [linR, linG, linB] = [r, g, b].map((channel) => {
        const s = channel / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * linR! + 0.7152 * linG! + 0.0722 * linB!;
    };
    const hexToRgb = (hex: string): readonly [number, number, number] => {
      const clean = hex.replace("#", "");
      return [
        Number.parseInt(clean.slice(0, 2), 16),
        Number.parseInt(clean.slice(2, 4), 16),
        Number.parseInt(clean.slice(4, 6), 16),
      ];
    };
    const contrast = (a: string, b: string): number => {
      const la = relLuminance(hexToRgb(a));
      const lb = relLuminance(hexToRgb(b));
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };

    assert.ok(contrast("#22272d", "#e8e5dc") >= 4.5);
    assert.ok(contrast("#a63a1f", "#e8e5dc") >= 4.5);
    assert.ok(contrast("#f4efe6", "#35404d") >= 4.5);
    assert.ok(contrast("#aeb6be", "#35404d") >= 4.5);
    assert.ok(contrast("#e06d53", "#35404d") < 4.5);

    const repairCss = extractStylesheetText(
      renderToStaticMarkup(<GridlockRepairChangelogWidget {...HealedWithAmortization.args} theme="nocturnal" />)
    );
    const timelineCss = extractStylesheetText(
      renderToStaticMarkup(<GridlockTimelineWidget {...CanonicalAndBranchTimeline.args} theme="nocturnal" apiBaseUrl="" />)
    );
    const hoverBlocks = `${repairCss}\n${timelineCss}`.match(/[^{}]*:hover[^{]*\{[^}]*\}/g) ?? [];
    assert.ok(hoverBlocks.length > 0);
    for (const block of hoverBlocks) {
      const hasAccentInkText = /(?:^|[\s;{])color:\s*var\(--gridlock-accent-ink\)/.test(block);
      const hasSurfaceHoverBg = /background-color:\s*var\(--gridlock-surface-hover\)/.test(block);
      assert.equal(
        hasAccentInkText && hasSurfaceHoverBg,
        false,
        `Avoid pairing --gridlock-accent-ink text with --gridlock-surface-hover background: ${block}`
      );
    }
  });
});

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

function relLuminance([r, g, b]: readonly [number, number, number]): number {
  const [linR, linG, linB] = [r, g, b].map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linR! + 0.7152 * linG! + 0.0722 * linB!;
}

function contrastRatio(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  const la = relLuminance(a);
  const lb = relLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function hexToRgb(hex: string): readonly [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function compositeAlpha(
  fg: readonly [number, number, number],
  bg: readonly [number, number, number],
  alpha: number
): readonly [number, number, number] {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

describe("Atlas Dossier CSS Hardening, Contrast & Hit Targets (Ticket #138 & Ticket 04)", () => {
  test("Seam G2.1: base stylesheet declares @layer base, gridlock-widgets; ahead of @layer gridlock-widgets {", async () => {
    const ssrHtml = renderToStaticMarkup(
      <GridlockTimelineWidget {...CanonicalAndBranchTimeline.args} theme="diurnal" />
    );
    const css = extractStylesheetText(ssrHtml);
    assert.match(
      css,
      /^@layer base,\s*gridlock-widgets;\s*@layer gridlock-widgets\s*\{/,
      "Base stylesheet must declare @layer base, gridlock-widgets; before @layer gridlock-widgets {"
    );

    await withWidgetDom(async ({ window: win, root }) => {
      await act(async () => {
        root.render(<GridlockRepairChangelogWidget {...HealedWithAmortization.args} />);
      });

      const styleTexts = Array.from(win.document.querySelectorAll("style")).map(
        (el) => el.textContent ?? ""
      );
      const baseSheet = styleTexts.find((text) =>
        text.includes(":where(.gridlock-dossier-surface)")
      );
      assert.ok(baseSheet, "Expected mounted gridlock-dossier-base stylesheet");
      assert.match(
        baseSheet,
        /^@layer base,\s*gridlock-widgets;\s*@layer gridlock-widgets\s*\{/
      );
    });
  });

  test("Seam G2.2: Mineral Slate diurnal/nocturnal tokens prevent card collapse and meet WCAG 2.2 AA contrast", async () => {
    const diurnalRepairHtml = renderToStaticMarkup(
      <GridlockRepairChangelogWidget {...HealedWithAmortization.args} theme="diurnal" />
    );
    const nocturnalTimelineHtml = renderToStaticMarkup(
      <GridlockTimelineWidget {...CanonicalAndBranchTimeline.args} theme="nocturnal" apiBaseUrl="" />
    );
    const baseCss = extractStylesheetText(diurnalRepairHtml);
    const timelineCss = extractStylesheetText(nocturnalTimelineHtml);

    const baseWhereBlock =
      baseCss.match(/:where\(\.gridlock-dossier-surface,\s*\.gridlock-timeline-stage:not\(\.gridlock-dossier-surface \*\)\)\s*\{([^}]*)\}/)?.[1] ?? "";
    const diurnalBlock =
      baseCss.match(/\.gridlock-dossier-surface\[data-gridlock-theme="diurnal"\]\s*\{([^}]*)\}/)?.[1] ?? "";
    const nocturnalBlock =
      baseCss.match(/\.gridlock-dossier-surface\[data-gridlock-theme="nocturnal"\],\s*:where\(\.dark\)\s*:where\(\.gridlock-dossier-surface\[data-gridlock-theme="inherit"\]\)\s*\{([^}]*)\}/)?.[1] ?? "";

    assert.ok(baseWhereBlock.length > 0, "Expected base :where token block");
    assert.ok(diurnalBlock.length > 0, "Expected diurnal token block");
    assert.ok(nocturnalBlock.length > 0, "Expected nocturnal token block");
    assert.doesNotMatch(baseWhereBlock, /var\(--(?:card|muted-foreground|border)\b/);
    assert.doesNotMatch(diurnalBlock, /var\(--(?:card|muted-foreground|border)\b/);

    assert.match(diurnalBlock, /--paper:\s*var\(--atlas-paper,\s*#f4efe6\)/);
    assert.match(diurnalBlock, /--ink:\s*var\(--atlas-ink,\s*#22272d\)/);
    assert.match(diurnalBlock, /--gridlock-card:\s*var\(--atlas-paper-recessed,\s*var\(--muted,\s*#ece7dd\)\)/);
    assert.match(diurnalBlock, /--gridlock-surface-hover:\s*var\(--atlas-mist,\s*#e8e5dc\)/);
    assert.match(diurnalBlock, /--gridlock-muted:\s*var\(--atlas-charcoal,\s*var\(--atlas-muted-ink,\s*#4e555c\)\)/);
    assert.match(diurnalBlock, /--gridlock-border:\s*rgb\(34 39 45 \/ 11%\)/);
    assert.match(diurnalBlock, /--gridlock-accent-ink:\s*#a63a1f/);

    assert.doesNotMatch(nocturnalBlock, /--terrain-estuary/);
    assert.match(nocturnalBlock, /--paper:\s*var\(--background,\s*var\(--estuary-deep,\s*#1e252d\)\)/);
    assert.match(nocturnalBlock, /--gridlock-card:\s*var\(--card,\s*var\(--estuary-base,\s*#242c35\)\)/);
    assert.match(nocturnalBlock, /--gridlock-surface-hover:\s*var\(--estuary-elevated,\s*#35404d\)/);
    assert.match(nocturnalBlock, /--gridlock-muted:\s*var\(--muted-foreground,\s*#aeb6be\)/);
    assert.match(nocturnalBlock, /--gridlock-border:\s*rgb\(244 239 230 \/ 11%\)/);
    assert.match(nocturnalBlock, /--gridlock-accent-ink:\s*var\(--gridlock-accent\)/);
    assert.match(baseCss, /\.gridlock-dossier-surface\[data-gridlock-theme="nocturnal"\]\s*\{\s*color-scheme:\s*only dark;\s*\}/);

    const diurnalBorderAlpha = diurnalBlock.match(/--gridlock-border-strong:\s*rgb\(34 39 45 \/ ([0-9.]+)%\)/)?.[1];
    const nocturnalBorderAlpha = nocturnalBlock.match(/--gridlock-border-strong:\s*rgb\(244 239 230 \/ ([0-9.]+)%\)/)?.[1];
    assert.equal(diurnalBorderAlpha, "52");
    assert.equal(nocturnalBorderAlpha, "45");

    const diurnalPaper = hexToRgb("#f4efe6");
    const diurnalInk = hexToRgb("#22272d");
    const diurnalCard = hexToRgb("#ece7dd");
    const diurnalMuted = hexToRgb("#4e555c");
    const diurnalAccentInk = hexToRgb("#a63a1f");
    const nocturnalPaper = hexToRgb("#1e252d");
    const nocturnalInk = hexToRgb("#f4efe6");
    const nocturnalCard = hexToRgb("#242c35");
    const nocturnalRidge = hexToRgb("#2c3540");
    const nocturnalMuted = hexToRgb("#aeb6be");
    const nocturnalAccent = hexToRgb("#e06d53");

    assert.ok(contrastRatio(diurnalPaper, diurnalCard) > 1.07);
    assert.ok(contrastRatio(diurnalInk, diurnalPaper) >= 4.5);
    assert.ok(contrastRatio(diurnalMuted, diurnalCard) >= 4.5);
    assert.ok(contrastRatio(diurnalAccentInk, diurnalPaper) >= 4.5);
    assert.ok(contrastRatio(diurnalAccentInk, diurnalCard) >= 4.5);
    assert.ok(contrastRatio(compositeAlpha(diurnalInk, diurnalPaper, Number(diurnalBorderAlpha) / 100), diurnalPaper) >= 3.0);
    assert.ok(contrastRatio(compositeAlpha(diurnalInk, diurnalCard, Number(diurnalBorderAlpha) / 100), diurnalCard) >= 3.0);

    assert.ok(contrastRatio(nocturnalPaper, nocturnalCard) > 1.09);
    assert.ok(contrastRatio(nocturnalCard, nocturnalRidge) > 1.13);
    assert.ok(contrastRatio(nocturnalInk, nocturnalPaper) >= 4.5);
    assert.ok(contrastRatio(nocturnalInk, nocturnalCard) >= 4.5);
    assert.ok(contrastRatio(nocturnalInk, nocturnalRidge) >= 4.5);
    assert.ok(contrastRatio(nocturnalMuted, nocturnalCard) >= 4.5);
    assert.ok(contrastRatio(nocturnalAccent, nocturnalPaper) >= 4.5);
    assert.ok(contrastRatio(nocturnalAccent, nocturnalCard) >= 3.0);
    assert.ok(contrastRatio(compositeAlpha(nocturnalInk, nocturnalPaper, Number(nocturnalBorderAlpha) / 100), nocturnalPaper) >= 3.0);
    assert.ok(contrastRatio(compositeAlpha(nocturnalInk, nocturnalCard, Number(nocturnalBorderAlpha) / 100), nocturnalCard) >= 3.0);

    assert.match(diurnalRepairHtml, /data-series="actual"[^>]*stroke="var\(--gridlock-accent-ink\)"/);
    assert.match(timelineCss, /:where\(\.gridlock-branch-dot\)\s*\{[^}]*background-color:\s*var\(--gridlock-accent-ink\)/);
    assert.match(timelineCss, /:where\(\.gridlock-timeline-tab-indicator\)\s*\{[^}]*background-color:\s*var\(--gridlock-accent-ink\)/);

    await withWidgetDom(async ({ window: win, container, root }) => {
      await act(async () => {
        root.render(
          <div>
            <GridlockRepairChangelogWidget {...HealedWithAmortization.args} theme="diurnal" />
            <GridlockTimelineWidget {...CanonicalAndBranchTimeline.args} theme="nocturnal" apiBaseUrl="" />
          </div>
        );
      });

      unwrapGridlockCascadeLayers(win.document);

      const diurnalEl = container.querySelector('[data-gridlock-theme="diurnal"]')!;
      const nocturnalEl = container.querySelector('[data-gridlock-theme="nocturnal"]')!;

      assert.equal(win.getComputedStyle(diurnalEl).getPropertyValue("--gridlock-accent-ink").trim(), "#a63a1f");
      assert.match(win.getComputedStyle(diurnalEl).getPropertyValue("--gridlock-card").trim(), /#ece7dd|var\(--atlas-paper-recessed/);
      assert.match(win.getComputedStyle(nocturnalEl).getPropertyValue("--gridlock-paper").trim(), /#1e252d|var\(--estuary-deep/);
      assert.match(win.getComputedStyle(nocturnalEl).getPropertyValue("--gridlock-card").trim(), /#242c35|var\(--estuary-base/);
    });
  });

  test("Seam G2.3: interactive controls enforce >= 24px (1.5rem) hit targets everywhere and >= 44px (2.75rem) on coarse pointers", () => {
    const timelineHtml = renderToStaticMarkup(
      <GridlockTimelineWidget {...CanonicalAndBranchTimeline.args} theme="diurnal" apiBaseUrl="" />
    );
    const repairHtml = renderToStaticMarkup(
      <GridlockRepairChangelogWidget {...HealedWithAmortization.args} theme="diurnal" apiBaseUrl="" />
    );

    const timelineCss = extractStylesheetText(timelineHtml);
    const repairCss = extractStylesheetText(repairHtml);

    assert.match(
      timelineCss,
      /:where\(\.gridlock-citation-link\)\s*\{[^}]*min-block-size:\s*(?:1\.5|1\.75|1\.875)rem;[^}]*min-inline-size:\s*1\.5rem;/
    );
    assert.match(
      timelineCss,
      /:where\(\.gridlock-hop-btn\)\s*\{[^}]*display:\s*inline-flex;[^}]*min-block-size:\s*(?:1\.5|1\.75|1\.875)rem;[^}]*min-inline-size:\s*1\.5rem;/
    );
    assert.match(
      timelineCss,
      /@media\s*\(pointer:\s*coarse\)\s*\{[^}]*min-block-size:\s*2\.75rem;\s*min-inline-size:\s*2\.75rem;/
    );
    assert.match(
      repairCss,
      /:where\(\.gridlock-chart-marker\)\s*\{[^}]*min-inline-size:\s*1\.5rem;\s*min-block-size:\s*1\.5rem;/
    );
    assert.match(
      repairCss,
      /@media\s*\(pointer:\s*coarse\)\s*\{[\s\S]*\.gridlock-version-tab,\s*\.gridlock-chart-marker[\s\S]*min-block-size:\s*2\.75rem;\s*min-inline-size:\s*2\.75rem;/
    );
    assert.match(
      repairCss,
      /:where\(\.gridlock-version-tab\)\s*\{[^}]*min-block-size:\s*2\.35rem;\s*min-inline-size:\s*1\.5rem;/
    );

    assert.equal(Array.from(repairHtml.matchAll(/<rect[^>]*role="button"/g)).length, 0);
    const markerButtons = Array.from(
      repairHtml.matchAll(/<button[^>]*class="gridlock-chart-marker"[^>]*>/g),
      (m) => m[0]
    );
    assert.equal(markerButtons.length, 2);
    for (const buttonTag of markerButtons) {
      assert.match(buttonTag, /type="button"/);
      assert.match(buttonTag, /aria-pressed="(?:true|false)"/);
      assert.match(buttonTag, /style="left:[0-9.]+%;top:[0-9.]+%"/);
    }
  });

  test("Seam G2.4: Option D single font hierarchy removes legacy fallbacks and pins Tinos 400 / Inter 600 / IBM Plex Mono 500 roles", () => {
    const repairHtml = renderToStaticMarkup(
      <GridlockRepairChangelogWidget {...HealedWithAmortization.args} theme="diurnal" apiBaseUrl="" />
    );
    const timelineHtml = renderToStaticMarkup(
      <GridlockTimelineWidget {...CanonicalAndBranchTimeline.args} theme="diurnal" apiBaseUrl="" />
    );
    const baseCss = extractStylesheetText(repairHtml);
    const timelineCss = extractStylesheetText(timelineHtml);

    assert.doesNotMatch(baseCss, /Geomanist|Google Sans|Fairline/);
    assert.doesNotMatch(timelineCss, /Geomanist|Google Sans|Fairline/);

    const expectedRules: readonly RegExp[] = [
      /--gridlock-font-display:\s*var\(--font-display,\s*"Tinos",\s*Georgia,\s*serif\);/,
      /--gridlock-font-serif:\s*var\(--font-serif,\s*"Tinos",\s*Georgia,\s*serif\);/,
      /--gridlock-font-sans:\s*var\(--font-sans,\s*"Inter",\s*ui-sans-serif,\s*system-ui,\s*sans-serif\);/,
      /--gridlock-font-label:\s*var\(--font-label,\s*"IBM Plex Mono",\s*ui-monospace,\s*SFMono-Regular,\s*monospace\);/,
      /--gridlock-font-mono:\s*var\(--font-mono,\s*"IBM Plex Mono",\s*ui-monospace,\s*SFMono-Regular,\s*monospace\);/,
      /:where\(\.gridlock-dossier-surface :is\(h2,\s*h3\)\)\s*\{[^}]*font-family:\s*var\(--gridlock-font-display\);[^}]*font-weight:\s*400;[^}]*font-synthesis-weight:\s*none;/,
      /:where\(\.gridlock-dossier-surface h4\)\s*\{[^}]*font-family:\s*var\(--gridlock-font-sans\);[^}]*font-weight:\s*600;/,
      /:where\(\.gridlock-dossier-title\)\s*\{[^}]*font-family:\s*var\(--gridlock-font-display\);[^}]*font-weight:\s*400;[^}]*font-synthesis-weight:\s*none;/,
      /:where\(\.gridlock-kpi-value\)\s*\{[^}]*font-family:\s*var\(--gridlock-font-sans\);[^}]*font-weight:\s*600;[^}]*font-variant-numeric:\s*tabular-nums;/,
      /:where\(\.gridlock-headline-stat dt\)\s*\{[^}]*font-family:\s*var\(--gridlock-font-label\);[^}]*font-weight:\s*500;/,
      /:where\(\.gridlock-section-heading\)\s*\{[^}]*font-family:\s*var\(--gridlock-font-label\);[^}]*font-weight:\s*500;/,
    ];
    for (const pattern of expectedRules) {
      assert.match(baseCss, pattern);
    }
  });
});

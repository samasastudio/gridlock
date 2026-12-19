import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  GridlockRepairChangelogWidget,
  GridlockTimelineWidget,
  ProjectDossierCard,
} from "../src/index.ts";
import { HealedWithAmortization } from "../stories/GridlockRepairChangelogWidget.stories.tsx";
import { CanonicalAndBranchTimeline } from "../stories/GridlockTimelineWidget.stories.tsx";
import { makeCitedProject } from "./helpers/workspace-card-fixtures.ts";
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

describe("Atlas Dossier CSS Hardening, Contrast & Hit Targets (Ticket #138)", () => {
  test("Seam G2.1: base stylesheet declares @layer base, gridlock-widgets; ahead of @layer gridlock-widgets {", async () => {
    const ssrHtml = renderToStaticMarkup(
      <ProjectDossierCard citedProject={makeCitedProject()} theme="diurnal" />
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

  test("Seam G2.2: diurnal/nocturnal tokens step card surfaces cleanly, meet >= 3:1 border-strong, and apply >= 4.5:1 --gridlock-accent-ink across text and SVG chart lines/markers", async () => {
    const diurnalRepairHtml = renderToStaticMarkup(
      <GridlockRepairChangelogWidget {...HealedWithAmortization.args} theme="diurnal" />
    );
    const nocturnalTimelineHtml = renderToStaticMarkup(
      <GridlockTimelineWidget {...CanonicalAndBranchTimeline.args} theme="nocturnal" apiBaseUrl="" />
    );
    const baseCss = extractStylesheetText(diurnalRepairHtml);

    const diurnalBlock =
      baseCss.match(/\.gridlock-dossier-surface\[data-gridlock-theme="diurnal"\]\s*\{([^}]*)\}/)?.[1] ?? "";
    const nocturnalBlock =
      baseCss.match(/\.gridlock-dossier-surface\[data-gridlock-theme="nocturnal"\]\s*\{([^}]*)\}/)?.[1] ?? "";

    assert.doesNotMatch(diurnalBlock, /--gridlock-card:\s*var\(--atlas-mist/);
    assert.match(diurnalBlock, /--gridlock-accent-ink:\s*#a63a1f/);
    assert.match(nocturnalBlock, /--paper:\s*var\(--background,\s*oklch\(0\.215 0\.026 244\)\)/);
    assert.match(nocturnalBlock, /--gridlock-card:\s*var\(--terrain-estuary,\s*#1b2d3a\)/);
    assert.match(nocturnalBlock, /--gridlock-accent-ink:\s*var\(--gridlock-accent\)/);

    const diurnalBorderAlphaMatch = diurnalBlock.match(/--gridlock-border-strong:\s*oklch\([^/]+\/\s*([0-9.]+)%\)/);
    const nocturnalBorderAlphaMatch = nocturnalBlock.match(/--gridlock-border-strong:\s*oklch\([^/]+\/\s*([0-9.]+)%\)/);
    assert.ok(diurnalBorderAlphaMatch);
    assert.ok(nocturnalBorderAlphaMatch);

    const diurnalPaper = hexToRgb("#f4efe6");
    const diurnalInk = hexToRgb("#18181b");
    const diurnalCard = hexToRgb("#e7e1d7");
    const diurnalAccentInk = hexToRgb("#a63a1f");
    const nocturnalPaper = hexToRgb("#0f1b25");
    const nocturnalInk = hexToRgb("#f4efe6");
    const nocturnalCard = hexToRgb("#1b2d3a");

    assert.ok(contrastRatio(diurnalPaper, diurnalCard) >= 1.1);
    assert.ok(contrastRatio(diurnalAccentInk, diurnalPaper) >= 4.5);
    assert.ok(contrastRatio(diurnalAccentInk, diurnalCard) >= 4.5);
    assert.ok(
      contrastRatio(
        compositeAlpha(diurnalInk, diurnalPaper, Number(diurnalBorderAlphaMatch[1]) / 100),
        diurnalPaper
      ) >= 3.0
    );
    assert.ok(contrastRatio(nocturnalPaper, nocturnalCard) >= 1.15);
    assert.ok(contrastRatio(nocturnalInk, nocturnalCard) >= 4.5);
    assert.ok(
      contrastRatio(
        compositeAlpha(nocturnalInk, nocturnalPaper, Number(nocturnalBorderAlphaMatch[1]) / 100),
        nocturnalPaper
      ) >= 3.0
    );

    assert.match(diurnalRepairHtml, /data-series="actual"[^>]*stroke="var\(--gridlock-accent-ink\)"/);
    assert.match(diurnalRepairHtml, /stroke="var\(--gridlock-accent-ink\)"/);
    assert.match(baseCss, /:where\(\.gridlock-citation-link:hover\)\s*\{[^}]*color:\s*var\(--gridlock-accent-ink\)/);
    const timelineCss = extractStylesheetText(nocturnalTimelineHtml);
    assert.match(
      timelineCss,
      /:where\(\.gridlock-timeline-branch-counter\[data-over-limit="true"\]\)\s*\{[^}]*color:\s*var\(--gridlock-accent-ink\)/
    );
    assert.match(
      timelineCss,
      /:where\(\.gridlock-branch-dot\)\s*\{[^}]*background-color:\s*var\(--gridlock-accent-ink\)/
    );
    assert.match(
      timelineCss,
      /:where\(\.gridlock-timeline-tab-indicator\)\s*\{[^}]*background-color:\s*var\(--gridlock-accent-ink\)/
    );
    assert.match(
      timelineCss,
      /:where\(\.gridlock-timeline-compare-toggle\[aria-pressed="true"\]\)\s*\{[^}]*border-color:\s*var\(--gridlock-accent-ink\)/
    );

    await withWidgetDom(async ({ window: win, container, root }) => {
      await act(async () => {
        root.render(
          <div style={{ "--background": "#0f1b25" } as Record<string, string>}>
            <GridlockRepairChangelogWidget {...HealedWithAmortization.args} theme="diurnal" />
            <GridlockTimelineWidget {...CanonicalAndBranchTimeline.args} theme="nocturnal" apiBaseUrl="" />
          </div>
        );
      });

      unwrapGridlockCascadeLayers(win.document);

      const diurnalEl = container.querySelector('[data-gridlock-theme="diurnal"]')!;
      const nocturnalEl = container.querySelector('[data-gridlock-theme="nocturnal"]')!;
      assert.equal(
        win.getComputedStyle(diurnalEl).getPropertyValue("--gridlock-accent-ink").trim(),
        "#a63a1f"
      );
      assert.match(
        win.getComputedStyle(nocturnalEl).getPropertyValue("--gridlock-paper").trim(),
        /#0f1b25|var\(--background/
      );
      assert.match(
        win.getComputedStyle(nocturnalEl).getPropertyValue("--gridlock-card").trim(),
        /#1b2d3a|var\(--terrain-estuary/
      );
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

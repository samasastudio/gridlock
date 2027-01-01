import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SCENARIO_BRANCH_WATERMARK,
  type FrameTimelineNode,
} from "@samasastudio/gridlock-core";
import { TimelineFrameStage } from "../src/index.ts";
import { extractStylesheetText, withWidgetDom } from "./helpers/dom-harness.ts";
import { seedTestFrameTimeline } from "./helpers/timeline-fixtures.ts";

function ControlledStageHarness(props: {
  nodes: readonly FrameTimelineNode[];
  initialIllustrationId: string;
  overrides?: Readonly<Record<string, string>>;
}) {
  const [activeIllustrationId, setActiveIllustrationId] = useState(props.initialIllustrationId);
  return (
    <TimelineFrameStage
      nodes={props.nodes}
      activeIllustrationId={activeIllustrationId}
      onSelectIllustration={setActiveIllustrationId}
      apiBaseUrl="https://api.example.com/"
      assetUrlOverrides={props.overrides}
    />
  );
}

describe("TimelineFrameStage Scrubber (Ticket #34 Phase 1)", () => {
  test("TimelineFrameStage enforces >= 0.75rem floor, sorts shuffled turns, handles roving keyboard focus, badges branches, and recovers from broken WebP URLs", async () => {
    const seeded = await seedTestFrameTimeline();
    const { nodes } = seeded.timeline;
    const shuffled = [nodes[2]!, nodes[0]!, nodes[3]!, nodes[1]!];

    const ssrHtml = renderToStaticMarkup(
      <TimelineFrameStage nodes={shuffled} activeIllustrationId={seeded.t2.illustrationId} onSelectIllustration={() => {}} apiBaseUrl="" />
    );
    const styleCss = extractStylesheetText(ssrHtml);
    const remSizes = Array.from(styleCss.matchAll(/font-size:\s*([0-9.]+)rem/g), (m) => Number(m[1]));
    assert.ok(remSizes.length > 0 && remSizes.every((size) => size >= 0.75));
    const baseWhereBlock =
      styleCss.match(/:where\(\.gridlock-dossier-surface,\s*\.gridlock-timeline-stage:not\(\.gridlock-dossier-surface \*\)\)\s*\{([^}]*)\}/)?.[1] ?? "";
    const diurnalBlock =
      styleCss.match(/\.gridlock-dossier-surface\[data-gridlock-theme="diurnal"\]\s*\{([^}]*)\}/)?.[1] ?? "";
    assert.ok(baseWhereBlock.length > 0);
    assert.ok(diurnalBlock.length > 0);
    assert.doesNotMatch(baseWhereBlock, /var\(--(?:card|muted-foreground|border)\b/);
    assert.doesNotMatch(diurnalBlock, /var\(--(?:card|muted-foreground|border)\b/);
    assert.match(styleCss, /:where\(\.gridlock-dossier-surface,\s*\.gridlock-timeline-stage:not\(\.gridlock-dossier-surface \*\)\)\s*\{[\s\S]*?--gridlock-ink:[\s\S]*?--gridlock-radius:\s*var\(--plate-radius,\s*0px\)/);
    assert.match(styleCss, /:where\(:is\(\.gridlock-dossier-surface,\s*\.gridlock-timeline-stage\) code\)\s*\{[^}]*font-size:\s*max\(0\.75rem,\s*0\.875em\)/);
    assert.match(styleCss, /:where\(:is\(\.gridlock-dossier-surface,\s*\.gridlock-timeline-stage\) :is\(button, a, input, textarea, select, \[role="button"\], \[tabindex="0"\], summary\)\):focus-visible\s*\{\s*outline:\s*2px solid var\(--gridlock-ink\)/);
    assert.match(styleCss, /:where\(\.gridlock-timeline-stage \.gridlock-status-badge\)\s*\{\s*padding-block:\s*0\.25rem/);
    assert.match(ssrHtml, new RegExp(`src="/api/illustrations/assets/${seeded.t2.illustrationId}\\.webp"`));
    const ssrSublabels = Array.from(
      ssrHtml.matchAll(/<span class="gridlock-timeline-tab-sub">([^<]+)<\/span>/g),
      (m) => m[1]
    );
    assert.deepEqual(ssrSublabels, ["1 filing", "2 filings", "What-If", "What-If"]);

    const baselineNode: FrameTimelineNode = {
      ...nodes[0]!,
      plate: { ...nodes[0]!.plate, projectNumbers: [], triggeringObservationIds: [], rawCaptureHashes: [] },
      triggeringObservations: [],
      rawCaptures: [],
    };
    const baselineSsrHtml = renderToStaticMarkup(
      <TimelineFrameStage nodes={[baselineNode]} activeIllustrationId={baselineNode.plate.illustrationId} onSelectIllustration={() => {}} />
    );
    assert.match(baselineSsrHtml, /<span class="gridlock-timeline-tab-sub">Baseline<\/span>/);

    const blankOverrideFallbackHtml = renderToStaticMarkup(
      <TimelineFrameStage
        nodes={shuffled}
        activeIllustrationId={seeded.t2.illustrationId}
        onSelectIllustration={() => {}}
        assetUrlOverrides={{ [seeded.t2.illustrationId]: "   " }}
      />
    );
    assert.match(blankOverrideFallbackHtml, /data-illustration-fallback="true"/);
    assert.doesNotMatch(blankOverrideFallbackHtml, /src=""/);

    const blankOverrideSameOriginHtml = renderToStaticMarkup(
      <TimelineFrameStage
        nodes={shuffled}
        activeIllustrationId={seeded.t2.illustrationId}
        onSelectIllustration={() => {}}
        apiBaseUrl=""
        assetUrlOverrides={{ [seeded.t2.illustrationId]: "   " }}
      />
    );
    assert.match(blankOverrideSameOriginHtml, new RegExp(`src="/api/illustrations/assets/${seeded.t2.illustrationId}\\.webp"`));

    const omittedIdHtml = renderToStaticMarkup(<TimelineFrameStage nodes={shuffled} onSelectIllustration={() => {}} apiBaseUrl="" />);
    assert.match(omittedIdHtml, new RegExp(`data-illustration-id="${seeded.t2.illustrationId}"`));
    assert.doesNotMatch(omittedIdHtml, new RegExp(SCENARIO_BRANCH_WATERMARK));
    const staleIdHtml = renderToStaticMarkup(<TimelineFrameStage nodes={shuffled} activeIllustrationId="illustration_stale" onSelectIllustration={() => {}} apiBaseUrl="" />);
    assert.match(staleIdHtml, new RegExp(`data-illustration-id="${seeded.t2.illustrationId}"`));
    const branchOnlyHtml = renderToStaticMarkup(<TimelineFrameStage nodes={[nodes[2]!, nodes[3]!]} onSelectIllustration={() => {}} apiBaseUrl="" />);
    assert.match(branchOnlyHtml, new RegExp(`data-illustration-id="${seeded.b2.illustrationId}"`));

    const emptyHtml = renderToStaticMarkup(<TimelineFrameStage nodes={[]} onSelectIllustration={() => {}} />);
    assert.match(emptyHtml, /data-empty-timeline="true"/);
    assert.match(emptyHtml, /0 timeline illustrations recorded/);
    assert.doesNotMatch(emptyHtml, /role="tab"/);

    await withWidgetDom(async ({ window: win, container, root }) => {
      const overrides = {
        [seeded.t1.illustrationId]: "https://cdn.example.com/t1-broken.webp",
        [seeded.t2.illustrationId]: "https://cdn.example.com/t2-valid.webp",
      };
      await act(async () => {
        root.render(<ControlledStageHarness nodes={shuffled} initialIllustrationId={seeded.t2.illustrationId} overrides={overrides} />);
      });

      const getTabs = () => Array.from(container.querySelectorAll('[role="tab"]'));
      assert.deepEqual(
        getTabs().map((tab) => tab.querySelector(".gridlock-timeline-tab-sub")?.textContent?.trim()),
        ["1 filing", "2 filings", "What-If", "What-If"]
      );
      assert.equal(getTabs()[2]?.textContent?.includes("What-If"), true);
      assert.equal(getTabs()[3]?.textContent?.includes("What-If"), true);
      assert.equal(getTabs()[1]?.getAttribute("aria-selected"), "true");
      assert.equal(getTabs()[1]?.getAttribute("tabindex"), "0");
      assert.equal(getTabs()[0]?.getAttribute("tabindex"), "-1");
      assert.match(container.textContent ?? "", /Verified Filing/);
      assert.equal(container.querySelector("img")?.getAttribute("src"), "https://cdn.example.com/t2-valid.webp");

      const pressKey = async (tabIndex: number, key: string) => {
        await act(async () => {
          getTabs()[tabIndex]!.dispatchEvent(new win.KeyboardEvent("keydown", { key, bubbles: true }));
        });
      };

      await pressKey(1, "ArrowRight");
      assert.equal(getTabs()[2]?.getAttribute("aria-selected"), "true");
      assert.equal(win.document.activeElement, getTabs()[2]);
      assert.equal(container.querySelector(".gridlock-timeline-viewport")?.getAttribute("data-branch"), "true");
      assert.equal(container.querySelector(".gridlock-status-badge")?.getAttribute("data-tone"), "alert");
      assert.match(container.textContent ?? "", /What-If Preview \(Unverified\)/);

      await pressKey(2, "End");
      assert.equal(getTabs()[3]?.getAttribute("aria-selected"), "true");
      await pressKey(3, "ArrowRight");
      assert.equal(getTabs()[0]?.getAttribute("aria-selected"), "true");
      await pressKey(0, "ArrowLeft");
      assert.equal(getTabs()[3]?.getAttribute("aria-selected"), "true");
      await pressKey(3, "Home");
      assert.equal(getTabs()[0]?.getAttribute("aria-selected"), "true");

      const t1Img = container.querySelector("img")!;
      assert.equal(t1Img.getAttribute("src"), "https://cdn.example.com/t1-broken.webp");
      await act(async () => { t1Img.dispatchEvent(new win.Event("error")); });
      assert.ok(container.querySelector('[data-illustration-fallback="true"]'));

      await pressKey(0, "ArrowRight");
      assert.equal(container.querySelector('[data-illustration-fallback="true"]'), null);
      assert.equal(container.querySelector("img")?.getAttribute("src"), "https://cdn.example.com/t2-valid.webp");

      await pressKey(1, "ArrowLeft");
      assert.ok(container.querySelector('[data-illustration-fallback="true"]'));

      const recoveredOverrides = { ...overrides, [seeded.t1.illustrationId]: "https://cdn.example.com/t1-recovered.webp" };
      await act(async () => {
        root.render(<ControlledStageHarness nodes={shuffled} initialIllustrationId={seeded.t2.illustrationId} overrides={recoveredOverrides} />);
      });
      assert.equal(container.querySelector('[data-illustration-fallback="true"]'), null);
      assert.equal(container.querySelector("img")?.getAttribute("src"), "https://cdn.example.com/t1-recovered.webp");

      let singleFrameSelections = 0;
      await act(async () => {
        root.render(<TimelineFrameStage nodes={[nodes[0]!]} activeIllustrationId={nodes[0]!.plate.illustrationId} onSelectIllustration={() => { singleFrameSelections += 1; }} />);
      });
      await pressKey(0, "ArrowRight");
      await pressKey(0, "ArrowLeft");
      assert.equal(singleFrameSelections, 0);

      const b1WholeSec: FrameTimelineNode = { ...nodes[2]!, plate: { ...nodes[2]!.plate, createdAt: "2026-10-29T11:00:00Z" } };
      const siblingBranch: FrameTimelineNode = {
        ...b1WholeSec,
        plate: {
          ...b1WholeSec.plate,
          illustrationId: "illustration_branch_t3_sibling",
          interactionId: "inter_timeline_seed_sibling",
          createdAt: "2026-10-29T11:00:00.500Z",
        },
        assetPath: "/api/illustrations/assets/illustration_branch_t3_sibling.webp",
      };
      await act(async () => {
        root.render(<TimelineFrameStage nodes={[siblingBranch, nodes[0]!, nodes[3]!, nodes[1]!, b1WholeSec]} onSelectIllustration={() => {}} />);
      });
      assert.equal(getTabs().length, 5);
      assert.match(getTabs()[2]?.textContent ?? "", /What-If 1 · /);
      assert.match(getTabs()[3]?.textContent ?? "", /What-If 2 · /);
      assert.equal(container.querySelector(".gridlock-timeline-viewport")?.getAttribute("data-illustration-id"), seeded.t2.illustrationId);
      assert.match(getTabs()[2]?.id ?? "", new RegExp(`${seeded.b1.illustrationId}$`));
      assert.match(getTabs()[3]?.id ?? "", /illustration_branch_t3_sibling$/);

      await act(async () => {
        root.render(<TimelineFrameStage nodes={[baselineNode]} onSelectIllustration={() => {}} />);
      });
      assert.equal(getTabs()[0]?.querySelector(".gridlock-timeline-tab-sub")?.textContent?.trim(), "Baseline");
    });
  });

  test("Formats all four filingDateRange branches (single day, same month, cross-month, cross-year) and plain-English alt text", async () => {
    const seeded = await seedTestFrameTimeline();
    const baseNode = seeded.timeline.nodes[0]!;
    const branchNode = seeded.timeline.nodes[2]!;

    const makeRangeNode = (
      id: string,
      turnNumber: number,
      earliest: string,
      latest: string
    ): FrameTimelineNode => ({
      ...baseNode,
      plate: {
        ...baseNode.plate,
        illustrationId: id,
        interactionId: `inter_${id}`,
        turnNumber,
      },
      filingDateRange: { earliest, latest },
    });

    const singleDay = makeRangeNode("ill_single_day", 1, "2026-09-14", "2026-09-14");
    const sameMonth = makeRangeNode("ill_same_month", 2, "2025-03-04", "2025-03-28");
    const crossMonth = makeRangeNode("ill_cross_month", 3, "2025-01-10", "2025-06-22");
    const crossYear = makeRangeNode("ill_cross_year", 4, "2026-02-01", "2027-08-15");
    const whatIfDated: FrameTimelineNode = {
      ...branchNode,
      plate: {
        ...branchNode.plate,
        illustrationId: "ill_whatif_dated",
        turnNumber: 5,
      },
      filingDateRange: { earliest: "2026-09-14", latest: "2026-09-14" },
    };

    const html = renderToStaticMarkup(
      <TimelineFrameStage
        nodes={[singleDay, sameMonth, crossMonth, crossYear, whatIfDated]}
        activeIllustrationId="ill_whatif_dated"
        onSelectIllustration={() => {}}
        apiBaseUrl=""
      />
    );

    const tabLabels = Array.from(
      html.matchAll(
        /<span class="gridlock-timeline-tab-head">(?:<span[^>]*><\/span>)?<span>([^<]+)<\/span><\/span>/g
      ),
      (m) => m[1]
    );
    assert.deepEqual(tabLabels, [
      "Sep 14, 2026",
      "Mar 2025",
      "Jan–Jun 2025",
      "2026–2027",
      "What-If · Sep 14, 2026",
    ]);
    assert.match(html, /alt="What-If Preview \(Unverified\) · Sep 14, 2026 \(ill_whatif_dated\)"/);
    assert.doesNotMatch(html, /Turn 5/);
    assert.doesNotMatch(html, /Scenario Branch \/ Unverified Projection/);
  });
});

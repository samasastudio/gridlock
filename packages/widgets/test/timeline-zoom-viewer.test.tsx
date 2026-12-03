import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CANONICAL_MILESTONE_LABEL, SCENARIO_BRANCH_WATERMARK } from "@samasastudio/gridlock-core";
import { GridlockTimelineWidget, TimelineFrameStage } from "../src/index.ts";
import { extractStylesheetText, withWidgetDom } from "./helpers/dom-harness.ts";
import { seedTestFrameTimeline } from "./helpers/timeline-fixtures.ts";

describe("TimelineLightboxDialog Click-to-Zoom Generated Illustration Viewer (Ticket #139)", () => {
  test("SSR emits accessible zoom trigger only for loaded frames, keeps dialog closed, and enforces overscroll containment", async () => {
    const seeded = await seedTestFrameTimeline();

    const loadedHtml = renderToStaticMarkup(
      <GridlockTimelineWidget timeline={seeded.timeline} apiBaseUrl="" />
    );
    assert.match(loadedHtml, /class="gridlock-timeline-img-btn"/);
    assert.match(
      loadedHtml,
      new RegExp(`aria-label="Inspect full-resolution Generated Illustration[^"]*${seeded.t2.illustrationId}`)
    );
    assert.doesNotMatch(loadedHtml, /<dialog[^>]*open/);

    const css = extractStylesheetText(loadedHtml);
    assert.match(css, /dialog:modal[\s\S]*overscroll-behavior:\s*contain/);
    assert.match(css, /dialog::backdrop[\s\S]*overflow:\s*hidden[\s\S]*overscroll-behavior:\s*contain/);
    const remSizes = Array.from(css.matchAll(/font-size:\s*([0-9.]+)rem/g), (m) => Number(m[1]));
    assert.ok(remSizes.length > 0);
    assert.ok(remSizes.every((size) => size >= 0.75));

    const fallbackHtml = renderToStaticMarkup(
      <TimelineFrameStage
        nodes={seeded.timeline.nodes}
        activeIllustrationId={seeded.t2.illustrationId}
        onSelectIllustration={() => {}}
      />
    );
    assert.match(fallbackHtml, /data-illustration-fallback="true"/);
    assert.doesNotMatch(fallbackHtml, /class="gridlock-timeline-img-btn"/);
  });

  test("Interactive DOM: opens lightbox dialog, dismisses via Close/Escape/backdrop, restores trigger focus, and supports 2-up compare slots", async () => {
    const seeded = await seedTestFrameTimeline();

    await withWidgetDom(async ({ window: win, container, root }) => {
      await act(async () => {
        root.render(<GridlockTimelineWidget timeline={seeded.timeline} apiBaseUrl="" />);
      });

      const getTrigger = () =>
        container.querySelector(".gridlock-timeline-img-btn") as unknown as HTMLButtonElement | null;
      const getDialog = () =>
        container.querySelector("dialog.gridlock-lightbox-dialog") as unknown as HTMLDialogElement | null;
      const getCloseButton = () =>
        container.querySelector("button.gridlock-lightbox-close") as unknown as HTMLButtonElement | null;

      assert.equal(getDialog(), null);
      const trigger = getTrigger()!;
      assert.ok(trigger);

      trigger.focus();
      assert.equal(win.document.activeElement, trigger as unknown);

      await act(async () => {
        trigger.click();
      });

      const dialog = getDialog()!;
      assert.ok(dialog);
      assert.equal(dialog.open, true);
      const zoomedImg = dialog.querySelector("img.gridlock-lightbox-img");
      assert.equal(zoomedImg?.getAttribute("src"), `/api/illustrations/assets/${seeded.t2.illustrationId}.webp`);
      assert.match(dialog.textContent ?? "", new RegExp(CANONICAL_MILESTONE_LABEL));
      assert.match(dialog.textContent ?? "", new RegExp(seeded.t2.illustrationId));

      await act(async () => {
        zoomedImg!.dispatchEvent(new win.MouseEvent("click", { bubbles: true }) as unknown as Event);
      });
      assert.equal(getDialog()?.open, true);

      await act(async () => {
        getCloseButton()!.click();
      });
      assert.equal(getDialog(), null);
      assert.equal(win.document.activeElement, getTrigger() as unknown);

      await act(async () => {
        getTrigger()!.click();
      });
      assert.equal(getDialog()?.open, true);

      await act(async () => {
        getDialog()!.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event);
      });
      assert.equal(getDialog(), null);
      assert.equal(win.document.activeElement, getTrigger() as unknown);

      await act(async () => {
        getTrigger()!.click();
      });
      assert.equal(getDialog()?.open, true);

      await act(async () => {
        const openDialog = getDialog()!;
        openDialog.dispatchEvent(new win.MouseEvent("pointerdown", { bubbles: true }) as unknown as Event);
        openDialog.dispatchEvent(new win.MouseEvent("pointerup", { bubbles: true }) as unknown as Event);
        openDialog.dispatchEvent(new win.MouseEvent("click", { bubbles: true }) as unknown as Event);
      });
      assert.equal(getDialog(), null);
      assert.equal(win.document.activeElement, getTrigger() as unknown);

      await act(async () => {
        root.render(
          <GridlockTimelineWidget
            timeline={seeded.timeline}
            initialIllustrationId={seeded.b1.illustrationId}
            apiBaseUrl=""
          />
        );
      });

      const compareToggle = container.querySelector(
        "button.gridlock-timeline-compare-toggle"
      ) as unknown as HTMLButtonElement;
      await act(async () => {
        compareToggle.click();
      });

      const canonicalTrigger = container.querySelector(
        '[data-comparison-slot="canonical"] .gridlock-timeline-img-btn'
      ) as unknown as HTMLButtonElement;
      const branchTrigger = container.querySelector(
        '[data-comparison-slot="branch"] .gridlock-timeline-img-btn'
      ) as unknown as HTMLButtonElement;
      assert.ok(canonicalTrigger);
      assert.ok(branchTrigger);

      canonicalTrigger.focus();
      await act(async () => {
        canonicalTrigger.click();
      });
      assert.equal(
        getDialog()?.querySelector("img.gridlock-lightbox-img")?.getAttribute("src"),
        `/api/illustrations/assets/${seeded.t2.illustrationId}.webp`
      );
      await act(async () => {
        getCloseButton()!.click();
      });
      assert.equal(win.document.activeElement, canonicalTrigger as unknown);

      branchTrigger.focus();
      await act(async () => {
        branchTrigger.click();
      });
      assert.equal(
        getDialog()?.querySelector("img.gridlock-lightbox-img")?.getAttribute("src"),
        `/api/illustrations/assets/${seeded.b1.illustrationId}.webp`
      );
      assert.match(getDialog()?.textContent ?? "", new RegExp(SCENARIO_BRANCH_WATERMARK));
      await act(async () => {
        getCloseButton()!.click();
      });
      assert.equal(win.document.activeElement, branchTrigger as unknown);
    });
  });

  test("Programmatic activeNode or compareMode changes clear zoomedSelection so returning to that turn never reopens a stale lightbox", async () => {
    const seeded = await seedTestFrameTimeline();

    await withWidgetDom(async ({ container, root }) => {
      const getDialog = () =>
        container.querySelector("dialog.gridlock-lightbox-dialog") as unknown as HTMLDialogElement | null;
      const getTrigger = () =>
        container.querySelector(".gridlock-timeline-img-btn") as unknown as HTMLButtonElement | null;

      await act(async () => {
        root.render(
          <GridlockTimelineWidget
            timeline={seeded.timeline}
            selectedIllustrationId={seeded.t2.illustrationId}
            apiBaseUrl=""
          />
        );
      });

      await act(async () => {
        getTrigger()!.click();
      });
      assert.equal(getDialog()?.open, true);

      await act(async () => {
        root.render(
          <GridlockTimelineWidget
            timeline={seeded.timeline}
            selectedIllustrationId={seeded.t1.illustrationId}
            apiBaseUrl=""
          />
        );
      });
      assert.equal(Boolean(getDialog()), false);

      await act(async () => {
        root.render(
          <GridlockTimelineWidget
            timeline={seeded.timeline}
            selectedIllustrationId={seeded.t2.illustrationId}
            apiBaseUrl=""
          />
        );
      });
      assert.equal(Boolean(getDialog()), false, "Returning to T2 after programmatic switch must not reopen stale lightbox");

      const renderBranchCompareStage = (isComparing: boolean) => (
        <TimelineFrameStage
          nodes={seeded.timeline.nodes}
          edges={seeded.timeline.edges}
          activeCanonicalIllustrationId={seeded.t2.illustrationId}
          activeIllustrationId={seeded.b1.illustrationId}
          isComparing={isComparing}
          onSelectIllustration={() => {}}
          apiBaseUrl=""
        />
      );

      await act(async () => {
        root.render(renderBranchCompareStage(true));
      });

      const canonicalTrigger = container.querySelector(
        '[data-comparison-slot="canonical"] .gridlock-timeline-img-btn'
      ) as unknown as HTMLButtonElement;
      await act(async () => {
        canonicalTrigger.click();
      });
      assert.equal(getDialog()?.open, true);

      await act(async () => {
        root.render(renderBranchCompareStage(false));
      });
      assert.equal(Boolean(getDialog()), false);

      await act(async () => {
        root.render(renderBranchCompareStage(true));
      });
      assert.equal(Boolean(getDialog()), false, "Re-enabling compare mode must not reopen stale canonical lightbox");
    });
  });
});

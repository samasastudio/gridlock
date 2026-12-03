import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TimelineFrameStage } from "../src/index.ts";
import { withWidgetDom } from "./helpers/dom-harness.ts";
import { seedTestFrameTimeline } from "./helpers/timeline-fixtures.ts";

describe("TimelineLightboxDialog Mode-Switch & Drag Dismiss Guards (Ticket #139)", () => {
  test("Stage mode switches clear lightbox state and live asset failures or overrides sync zoomedResolvedSrc", async () => {
    const seeded = await seedTestFrameTimeline();
    const renderT2Stage = (options?: {
      apiBaseUrl?: string;
      assetUrlOverrides?: Readonly<Record<string, string>>;
    }) => (
      <TimelineFrameStage
        nodes={seeded.timeline.nodes}
        activeIllustrationId={seeded.t2.illustrationId}
        onSelectIllustration={() => {}}
        apiBaseUrl={options?.apiBaseUrl}
        assetUrlOverrides={options?.assetUrlOverrides}
      />
    );

    const ssrHtml = renderToStaticMarkup(renderT2Stage({ apiBaseUrl: "" }));
    assert.match(ssrHtml, /class="gridlock-timeline-img-btn"/);

    await withWidgetDom(async ({ window: win, container, root }) => {
      const getDialog = () =>
        container.querySelector("dialog.gridlock-lightbox-dialog") as unknown as HTMLDialogElement | null;
      const getTrigger = () =>
        container.querySelector(".gridlock-timeline-img-btn") as unknown as HTMLButtonElement | null;

      await act(async () => {
        root.render(renderT2Stage({ apiBaseUrl: "" }));
      });

      await act(async () => {
        getTrigger()!.click();
      });
      assert.equal(getDialog()?.open, true);

      await act(async () => {
        root.render(renderT2Stage());
      });
      assert.equal(getDialog(), null, "Switching apiBaseUrl from '' to static must clear lightbox");
      assert.ok(container.querySelector('[data-illustration-fallback="true"]'));

      await act(async () => {
        root.render(
          renderT2Stage({
            apiBaseUrl: "",
            assetUrlOverrides: { [seeded.t2.illustrationId]: "https://cdn.example.com/v1.webp" },
          })
        );
      });
      await act(async () => {
        getTrigger()!.click();
      });
      assert.equal(
        getDialog()?.querySelector("img.gridlock-lightbox-img")?.getAttribute("src"),
        "https://cdn.example.com/v1.webp"
      );

      await act(async () => {
        root.render(
          renderT2Stage({
            apiBaseUrl: "",
            assetUrlOverrides: { [seeded.t2.illustrationId]: "https://cdn.example.com/v2.webp" },
          })
        );
      });
      assert.equal(
        getDialog()?.querySelector("img.gridlock-lightbox-img")?.getAttribute("src"),
        "https://cdn.example.com/v2.webp"
      );

      const viewportImg = container.querySelector("img.gridlock-timeline-img")!;
      await act(async () => {
        viewportImg.dispatchEvent(new win.Event("error"));
      });
      assert.equal(getDialog(), null, "Failing asset key must close lightbox immediately");
    });
  });

  test("Inside-to-outside pointer drag does not dismiss lightbox while direct programmatic backdrop click still closes", async () => {
    const seeded = await seedTestFrameTimeline();

    await withWidgetDom(async ({ window: win, container, root }) => {
      const getDialog = () =>
        container.querySelector("dialog.gridlock-lightbox-dialog") as unknown as HTMLDialogElement | null;
      const getTrigger = () =>
        container.querySelector(".gridlock-timeline-img-btn") as unknown as HTMLButtonElement | null;

      await act(async () => {
        root.render(
          <TimelineFrameStage
            nodes={seeded.timeline.nodes}
            activeIllustrationId={seeded.t2.illustrationId}
            onSelectIllustration={() => {}}
            apiBaseUrl=""
          />
        );
      });

      await act(async () => {
        getTrigger()!.click();
      });
      const dialog = getDialog()!;
      assert.equal(dialog.open, true);
      const zoomedImg = dialog.querySelector("img.gridlock-lightbox-img")!;

      await act(async () => {
        zoomedImg.dispatchEvent(new win.MouseEvent("pointerdown", { bubbles: true }) as unknown as Event);
        dialog.dispatchEvent(new win.MouseEvent("pointerup", { bubbles: true }) as unknown as Event);
        dialog.dispatchEvent(new win.MouseEvent("click", { bubbles: true }) as unknown as Event);
      });
      assert.equal(getDialog()?.open, true, "Inside-to-outside drag must keep lightbox open");

      await act(async () => {
        dialog.dispatchEvent(new win.MouseEvent("click", { bubbles: true }) as unknown as Event);
      });
      assert.equal(getDialog(), null, "Programmatic backdrop click after cleared drag guard must dismiss lightbox");
    });
  });
});

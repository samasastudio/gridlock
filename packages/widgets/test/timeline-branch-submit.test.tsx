import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  FrameTimelineResponseSchema,
  SCENARIO_BRANCH_WATERMARK,
} from "@samasastudio/gridlock-core";
import { GridlockTimelineWidget } from "../src/index.ts";
import { setTextareaValue, waitForDom, withWidgetDom } from "./helpers/dom-harness.ts";
import {
  createGatedGeminiClient,
  seedTestFrameTimeline,
  withTestTimelineServer,
} from "./helpers/timeline-fixtures.ts";

type WidgetContainer = Parameters<Parameters<typeof withWidgetDom>[0]>[0]["container"];

function readTimelineTabs(container: WidgetContainer) {
  return Array.from(container.querySelectorAll("button")).filter(
    (btn) => btn.getAttribute("role") === "tab"
  );
}

function readTimelineKpis(container: WidgetContainer): number[] {
  return Array.from(container.querySelectorAll(".gridlock-kpi-value [aria-label]"), (el) =>
    Number(el.getAttribute("aria-label"))
  );
}

describe("<GridlockTimelineWidget /> Scenario Branch Submission & Auto-Compare (Ticket #35)", () => {
  test("Omits Scenario Branch form in static snapshots and 0-frame empty timelines", async () => {
    const seeded = await seedTestFrameTimeline();
    const emptyTimeline = FrameTimelineResponseSchema.parse({
      timelineId: "empty-corridor",
      activeCanonicalIllustrationId: null,
      nodes: [],
      edges: [],
    });

    const staticHtml = renderToStaticMarkup(
      <GridlockTimelineWidget timeline={seeded.timeline} />
    );
    assert.doesNotMatch(staticHtml, /<form[^>]*class="gridlock-timeline-branch-section"/);
    assert.doesNotMatch(staticHtml, /<textarea/);

    const emptyLiveHtml = renderToStaticMarkup(
      <GridlockTimelineWidget timeline={emptyTimeline} apiBaseUrl="" />
    );
    assert.doesNotMatch(emptyLiveHtml, /<form[^>]*class="gridlock-timeline-branch-section"/);
    assert.doesNotMatch(emptyLiveHtml, /<textarea/);

    const liveComposerHtml = renderToStaticMarkup(
      <GridlockTimelineWidget timeline={seeded.timeline} apiBaseUrl="" />
    );
    assert.match(liveComposerHtml, /<textarea[^>]*placeholder="[^"]*(?:345kV|Texas|Red Oak|ERCOT|corridor)[^"]*"/);
    assert.match(liveComposerHtml, /class="gridlock-timeline-branch-counter"[^>]*aria-live="polite"/);
  });

  test("Locks concurrent 201 submit, pins Forking Turn label on tab switch, and auto-activates 2-up comparison", async () => {
    const seeded = await seedTestFrameTimeline();
    const { gate, geminiClient } = createGatedGeminiClient();

    await withTestTimelineServer(
      { repository: seeded.repository, geminiClient },
      async (apiBaseUrl) => {
        await withWidgetDom(async ({ window: win, container, root }) => {
          await act(async () => {
            root.render(<GridlockTimelineWidget timeline={seeded.timeline} apiBaseUrl={apiBaseUrl} />);
          });

          const getForm = () => container.querySelector("form")!;
          const getTextarea = () => container.querySelector("textarea")!;
          const getSubmit = () =>
            Array.from(container.querySelectorAll("button")).find((btn) => btn.type === "submit")!;

          assert.equal(getSubmit().disabled, true);
          assert.match(
            getTextarea().getAttribute("placeholder") ?? "",
            /345kV|Texas|Red Oak|ERCOT|corridor/i
          );

          await act(async () => {
            setTextareaValue(win, getTextarea(), "   ");
          });
          assert.equal(getSubmit().disabled, true);

          await act(async () => {
            getTextarea().dispatchEvent(
              new win.KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })
            );
          });
          assert.equal(gate.calls, 0);

          await act(async () => {
            setTextareaValue(
              win,
              getTextarea(),
              "Simulate 500MW battery buffer at Navarro substation"
            );
          });
          assert.equal(getSubmit().disabled, false);

          await act(async () => {
            getTextarea().dispatchEvent(
              new win.KeyboardEvent("keydown", { key: "Enter", bubbles: true })
            );
          });
          assert.equal(gate.calls, 0);

          await act(async () => {
            getTextarea().dispatchEvent(
              new win.KeyboardEvent("keydown", {
                key: "Enter",
                ctrlKey: true,
                isComposing: true,
                bubbles: true,
              })
            );
          });
          assert.equal(gate.calls, 0);

          await act(async () => {
            getTextarea().dispatchEvent(
              new win.KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })
            );
            getForm().dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
          });

          await waitForDom(() => gate.release !== null);
          assert.equal(gate.calls, 1);
          assert.equal(getForm().getAttribute("aria-busy"), "true");
          assert.equal(getTextarea().disabled, true);
          assert.equal(getSubmit().disabled, true);
          assert.equal(getSubmit().textContent, "Painting Scenario Branch…");

          await act(async () => {
            readTimelineTabs(container)[0]!.click();
          });
          assert.equal(
            container.querySelector(".gridlock-timeline-viewport")?.getAttribute("data-illustration-id"),
            seeded.t1.illustrationId
          );
          assert.equal(
            container.querySelector(".gridlock-timeline-branch-target")?.textContent,
            `Forking Turn 2 · ${seeded.t2.interactionId}`
          );

          await act(async () => {
            gate.release?.();
          });

          await waitForDom(
            () => container.querySelector('[data-timeline-comparison="split"]') !== null
          );
          assert.deepEqual(readTimelineKpis(container), [2, 3, 2]);
          assert.equal(readTimelineTabs(container).length, 5);
          assert.equal(getTextarea().value, "");
          assert.equal(
            container.querySelector(".gridlock-timeline-compare-toggle")?.getAttribute("aria-pressed"),
            "true"
          );
          assert.equal(
            container.querySelector('[data-comparison-slot="canonical"]')?.getAttribute("data-illustration-id"),
            seeded.t2.illustrationId
          );
          assert.match(
            container.querySelector('[data-comparison-slot="branch"]')?.textContent ?? "",
            new RegExp(SCENARIO_BRANCH_WATERMARK)
          );
          assert.equal(container.querySelectorAll(".gridlock-provenance-hops li").length, 3);

          await act(async () => {
            root.render(
              <GridlockTimelineWidget timeline={seeded.timeline} apiBaseUrl="http://127.0.0.1:1" />
            );
          });
          assert.equal(readTimelineTabs(container).length, 4);
          assert.deepEqual(readTimelineKpis(container), [2, 2, 2]);
          assert.equal(container.querySelector('[data-timeline-comparison="split"]'), null);

          await act(async () => {
            root.render(<GridlockTimelineWidget timeline={seeded.timeline} />);
          });
          assert.equal(readTimelineTabs(container).length, 4);
          assert.deepEqual(readTimelineKpis(container), [2, 2, 2]);
          assert.equal(container.querySelector("form"), null);
        });
      }
    );
  });

  test("Submits 201 branch in pure live-fetch mode and resets local branches when apiBaseUrl changes", async () => {
    const primarySeeded = await seedTestFrameTimeline();
    const secondarySeeded = await seedTestFrameTimeline();

    await withTestTimelineServer(
      { repository: primarySeeded.repository, geminiClient: primarySeeded.geminiClient },
      async (primaryUrl) => {
        await withTestTimelineServer(
          { repository: secondarySeeded.repository, geminiClient: secondarySeeded.geminiClient },
          async (secondaryUrl) => {
            await withWidgetDom(async ({ window: win, container, root }) => {
              await act(async () => {
                root.render(<GridlockTimelineWidget apiBaseUrl={primaryUrl} />);
              });

              await waitForDom(() => container.querySelector("form") !== null);

              await act(async () => {
                setTextareaValue(
                  win,
                  container.querySelector("textarea")!,
                  "Simulate pure live-fetch 345kV interconnect"
                );
              });

              await act(async () => {
                container.querySelector("textarea")!.dispatchEvent(
                  new win.KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true })
                );
              });

              await waitForDom(
                () => container.querySelector('[data-timeline-comparison="split"]') !== null
              );
              assert.equal(readTimelineTabs(container).length, 5);
              assert.deepEqual(readTimelineKpis(container), [2, 3, 2]);

              await act(async () => {
                root.render(<GridlockTimelineWidget apiBaseUrl={secondaryUrl} />);
              });

              await waitForDom(() => readTimelineTabs(container).length === 4);
              assert.deepEqual(readTimelineKpis(container), [2, 2, 2]);
              assert.equal(container.querySelector('[data-timeline-comparison="split"]'), null);
            });
          }
        );
      }
    );
  });
});

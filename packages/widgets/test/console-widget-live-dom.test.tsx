import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act } from "react";
import {
  InvestigatePlanResponseSchema,
  type WorkspaceLayout,
} from "@samasastudio/gridlock-core";
import { GridlockConsoleWidget } from "../src/index.ts";
import {
  EmptyMatchWorkspace,
  MultiPanelWorkspaceDiurnal,
} from "../stories/GridlockConsoleWidget.stories.tsx";
import { withWidgetDom, type WidgetDomContext } from "./helpers/dom-harness.ts";

function setInputValue(
  win: WidgetDomContext["window"],
  input: InstanceType<WidgetDomContext["window"]["HTMLInputElement"]>,
  value: string
): void {
  const setter = Object.getOwnPropertyDescriptor(
    win.HTMLInputElement.prototype,
    "value"
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new win.Event("input", { bubbles: true }));
}

function findButton(container: WidgetDomContext["container"], label: string) {
  return Array.from(container.querySelectorAll("button")).find(
    (btn) => btn.textContent === label
  );
}

const MULTI_PANEL_LAYOUT = MultiPanelWorkspaceDiurnal.args.initialLayout!;
const EMPTY_LAYOUT = EmptyMatchWorkspace.args.initialLayout!;

describe("<GridlockConsoleWidget /> Live Refinement, Alerts & Snapshot Promise (Ticket #40)", () => {
  test("Clicking starter chip submits POST /api/investigate/plan, refines currentLayout in place, blocks concurrent submits, and supports Reset", async () => {
    const origFetch = globalThis.fetch;
    const bodies: Array<Record<string, unknown>> = [];
    const gate: { release: (() => void) | null } = { release: null };

    const refinedLayout: WorkspaceLayout = {
      version: 1,
      generatedAt: "2026-11-20T12:15:00.000Z",
      isEmpty: false,
      nodes: [MULTI_PANEL_LAYOUT.nodes[4]!],
    };

    globalThis.fetch = async (_input, init) => {
      const parsed: unknown = JSON.parse(String(init?.body ?? "{}"));
      bodies.push(parsed as Record<string, unknown>);
      if (bodies.length === 1) {
        await new Promise<void>((resolve) => {
          gate.release = resolve;
        });
        return Response.json(
          InvestigatePlanResponseSchema.parse({
            workspace: MULTI_PANEL_LAYOUT,
            interactionId: "inter_console_turn_1",
            tokensUsed: 190,
          })
        );
      }
      return Response.json(
        InvestigatePlanResponseSchema.parse({
          workspace: refinedLayout,
          interactionId: "inter_console_turn_2",
          tokensUsed: 145,
        })
      );
    };

    try {
      await withWidgetDom(async ({ window: win, container, root }) => {
        await act(async () => {
          root.render(<GridlockConsoleWidget apiBaseUrl="" theme="diurnal" />);
        });

        const firstChip = Array.from(container.querySelectorAll("button")).find((btn) =>
          btn.classList.contains("gridlock-console-starter-chip")
        );
        assert.ok(firstChip);

        await act(async () => {
          firstChip.click();
          firstChip.click();
        });
        assert.equal(bodies.length, 1);
        assert.equal(bodies[0]?.currentLayout, undefined);

        const form = container.querySelector("form")!;
        assert.equal(form.getAttribute("aria-busy"), "true");

        await act(async () => {
          gate.release?.();
        });

        assert.equal(container.querySelectorAll("[data-workspace-card]").length, 5);
        assert.match(container.textContent ?? "", /inter_console_turn_1/);

        const input = container.querySelector('input[name="investigateQuery"]') as
          | InstanceType<typeof win.HTMLInputElement>
          | null;
        assert.ok(input);

        await act(async () => {
          setInputValue(win, input, "Focus only on TDLR connector health");
        });
        await act(async () => {
          form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
        });

        assert.equal(bodies.length, 2);
        assert.deepEqual(bodies[1]?.currentLayout, MULTI_PANEL_LAYOUT);
        assert.equal(container.querySelectorAll("[data-workspace-card]").length, 1);
        assert.ok(container.querySelector('[data-workspace-card="ConnectorHealthCard"]'));

        const resetBtn = findButton(container, "Reset");
        assert.ok(resetBtn);
        await act(async () => {
          resetBtn.click();
        });
        assert.ok(container.querySelector('[data-console-idle="true"]'));
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test("Sad Path: HTTP 429/500 renders mineral alert banner with Retry without losing draft text or rendered workspace, and handles snapshotPromise", async () => {
    const origFetch = globalThis.fetch;
    const state = { attempt: 0 };

    globalThis.fetch = async () => {
      state.attempt += 1;
      if (state.attempt === 1) {
        return Response.json(
          { error: "rate_limited", message: "Corridor quota exceeded" },
          { status: 429 }
        );
      }
      if (state.attempt === 2) {
        return Response.json(
          { error: "internal_error", message: "Upstream planner error" },
          { status: 500 }
        );
      }
      if (state.attempt === 3) {
        throw new TypeError("Failed to fetch");
      }
      return Response.json(
        InvestigatePlanResponseSchema.parse({
          workspace: EMPTY_LAYOUT,
          interactionId: "inter_retry_ok",
          tokensUsed: 95,
        })
      );
    };

    try {
      await withWidgetDom(async ({ window: win, container, root }) => {
        await act(async () => {
          root.render(
            <GridlockConsoleWidget
              initialLayout={MULTI_PANEL_LAYOUT}
              apiBaseUrl=""
              theme="diurnal"
            />
          );
        });

        const input = container.querySelector('input[name="investigateQuery"]') as
          | InstanceType<typeof win.HTMLInputElement>
          | null;
        const form = container.querySelector("form")!;
        assert.ok(input);

        await act(async () => {
          setInputValue(win, input, "Filter to Williamson County only");
        });
        await act(async () => {
          form.dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
        });

        const alert = container.querySelector('[role="alert"]');
        assert.ok(alert);
        assert.equal(alert.getAttribute("data-error-status"), "429");
        assert.match(alert.textContent ?? "", /Corridor quota exceeded/);
        assert.equal(input.value, "Filter to Williamson County only");
        assert.equal(container.querySelectorAll("[data-workspace-card]").length, 5);

        const retryBtn = findButton(container, "Retry");
        assert.ok(retryBtn);
        await act(async () => {
          retryBtn.click();
        });
        assert.equal(container.querySelector('[role="alert"]')?.getAttribute("data-error-status"), "500");

        const retry500 = findButton(container, "Retry");
        assert.ok(retry500);
        await act(async () => {
          retry500.click();
        });
        assert.equal(container.querySelector('[role="alert"]')?.getAttribute("data-error-status"), "network");

        const retryNet = findButton(container, "Retry");
        assert.ok(retryNet);
        await act(async () => {
          retryNet.click();
        });

        assert.equal(state.attempt, 4);
        assert.equal(container.querySelector('[role="alert"]'), null);
        assert.ok(container.querySelector('[data-workspace-layout-empty="true"]'));

        // Mode switch live -> static -> live clears stale live layout and hides Reset in static mode
        await act(async () => {
          root.render(<GridlockConsoleWidget initialLayout={MULTI_PANEL_LAYOUT} theme="diurnal" />);
        });
        assert.equal(findButton(container, "Reset"), undefined);
        await act(async () => {
          root.render(<GridlockConsoleWidget apiBaseUrl="" theme="diurnal" />);
        });
        assert.ok(container.querySelector('[data-console-idle="true"]'));

        // Post-Reset new pending snapshotPromise under same apiBaseUrl must show loading (not idle)
        const firstLivePromise = Promise.resolve(MULTI_PANEL_LAYOUT);
        await act(async () => {
          root.render(
            <GridlockConsoleWidget
              apiBaseUrl=""
              snapshotPromise={firstLivePromise}
              theme="diurnal"
            />
          );
          await firstLivePromise;
        });
        const liveResetBtn = findButton(container, "Reset");
        assert.ok(liveResetBtn);
        await act(async () => {
          liveResetBtn.click();
        });
        assert.ok(container.querySelector('[data-console-idle="true"]'));

        const nextPendingDeferred: { resolve?: (layout: WorkspaceLayout) => void } = {};
        const nextPendingPromise = new Promise<WorkspaceLayout>((resolve) => {
          nextPendingDeferred.resolve = resolve;
        });
        await act(async () => {
          root.render(
            <GridlockConsoleWidget
              apiBaseUrl=""
              snapshotPromise={nextPendingPromise}
              theme="diurnal"
            />
          );
        });
        assert.equal(
          container.querySelector("section")?.getAttribute("data-console-state"),
          "loading"
        );
        assert.ok(container.querySelector('[data-loading-placeholder="console-workspace"]'));
        assert.equal(container.querySelector('[data-console-idle="true"]'), null);
        await act(async () => {
          nextPendingDeferred.resolve?.(EMPTY_LAYOUT);
          await nextPendingPromise;
        });
        assert.ok(container.querySelector('[data-workspace-layout-empty="true"]'));
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

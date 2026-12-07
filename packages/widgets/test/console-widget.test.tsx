import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GridlockConsoleWidget } from "../src/index.ts";
import consoleStoriesMeta, {
  EmptyMatchWorkspace,
  IdleCommandBar,
  MultiPanelWorkspaceDiurnal,
  MultiPanelWorkspaceNocturnal,
} from "../stories/GridlockConsoleWidget.stories.tsx";
import { unwrapGridlockCascadeLayers, withWidgetDom } from "./helpers/dom-harness.ts";

describe("<GridlockConsoleWidget /> Static, Idle & Story Modes (Ticket #40)", () => {
  test("Idle zero-token mount renders starter chips with 0 network calls, and static mode populates input on chip click", async () => {
    const origFetch = globalThis.fetch;
    const state = { calls: 0 };
    globalThis.fetch = async () => {
      state.calls += 1;
      return Response.json({ invalid: true });
    };

    try {
      const idleHtml = renderToStaticMarkup(<GridlockConsoleWidget theme="diurnal" />);
      assert.match(idleHtml, /data-console-state="idle"/);
      assert.match(idleHtml, /Idle · 0 tokens/);
      assert.match(idleHtml, /data-console-idle="true"/);
      assert.equal(state.calls, 0);

      await withWidgetDom(async ({ window: win, container, root }) => {
        const sectionRef = createRef<HTMLElement>();
        await act(async () => {
          root.render(<GridlockConsoleWidget ref={sectionRef} theme="diurnal" />);
        });

        assert.equal(sectionRef.current?.tagName, "SECTION");
        assert.equal(state.calls, 0);
        unwrapGridlockCascadeLayers(win.document, { requireLayerEnvelope: true });

        const chips = Array.from(container.querySelectorAll("button")).filter((btn) =>
          btn.classList.contains("gridlock-console-starter-chip")
        );
        assert.equal(chips.length, 3);
        const input = container.querySelector('input[name="investigateQuery"]') as
          | InstanceType<typeof win.HTMLInputElement>
          | null;
        assert.ok(input);

        await act(async () => {
          chips[0]!.click();
        });
        assert.equal(state.calls, 0);
        assert.equal(input.value, chips[0]!.textContent);
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test("Renders multi-panel diurnal/nocturnal workspaces, empty-match workspaces, and CSF3 stories", () => {
    const diurnalHtml = renderToStaticMarkup(
      <GridlockConsoleWidget {...MultiPanelWorkspaceDiurnal.args} />
    );
    const nocturnalHtml = renderToStaticMarkup(
      <GridlockConsoleWidget {...MultiPanelWorkspaceNocturnal.args} />
    );
    const emptyHtml = renderToStaticMarkup(
      <GridlockConsoleWidget {...EmptyMatchWorkspace.args} />
    );

    assert.match(diurnalHtml, /data-gridlock-theme="diurnal"/);
    assert.match(nocturnalHtml, /data-gridlock-theme="nocturnal"/);
    assert.match(diurnalHtml, /data-console-state="active"/);
    assert.match(diurnalHtml, /data-workspace-card="ProjectDossierCard"/);
    assert.match(diurnalHtml, /data-workspace-card="FrameTimelineScrubber"/);
    assert.match(diurnalHtml, /data-workspace-card="ObservationTimeline"/);
    assert.match(diurnalHtml, /data-workspace-card="MetricComparisonTable"/);
    assert.match(diurnalHtml, /data-workspace-card="ConnectorHealthCard"/);
    assert.match(diurnalHtml, /Refine workspace/);

    assert.match(emptyHtml, /data-console-state="empty"/);
    assert.match(emptyHtml, /0 matches/);
    assert.match(emptyHtml, /No Matching Corridor Records/);

    assert.equal(consoleStoriesMeta.component, GridlockConsoleWidget);
    assert.equal(IdleCommandBar.args.initialLayout, undefined);
  });

  test("Handles snapshotPromise loading, resolution, rejection, malformed initialLayout, and initialLayout precedence without leaking alerts or idle chips", async () => {
    const validLayout = MultiPanelWorkspaceDiurnal.args.initialLayout!;
    const brokenLayout = { version: 99, nodes: "bad" } as unknown as typeof validLayout;

    await withWidgetDom(async ({ container, root }) => {
      const resolver = { resolve: (_layout: typeof validLayout) => {} };
      const pendingPromise = new Promise<typeof validLayout>((resolve) => {
        resolver.resolve = resolve;
      });
      await act(async () => {
        root.render(<GridlockConsoleWidget snapshotPromise={pendingPromise} theme="diurnal" />);
      });
      assert.equal(
        container.querySelector("section")?.getAttribute("data-console-state"),
        "loading"
      );
      assert.ok(container.querySelector('[data-loading-placeholder="console-workspace"]'));
      assert.equal(container.querySelector('[data-console-idle="true"]'), null);

      await act(async () => {
        resolver.resolve(validLayout);
        await pendingPromise;
      });
      assert.equal(
        container.querySelector("section")?.getAttribute("data-console-state"),
        "active"
      );
      assert.ok(container.querySelector('[data-workspace-card="ProjectDossierCard"]'));

      const rejected = Promise.reject(new Error("Snapshot upstream failed"));
      rejected.catch(() => {});
      await act(async () => {
        root.render(<GridlockConsoleWidget snapshotPromise={rejected} theme="diurnal" />);
        await Promise.resolve();
      });
      assert.equal(
        container.querySelector("section")?.getAttribute("data-console-state"),
        "error"
      );
      assert.ok(container.querySelector('[role="alert"]'));
      assert.match(container.textContent ?? "", /Snapshot upstream failed/);
      assert.equal(container.querySelector('[data-console-idle="true"]'), null);

      await act(async () => {
        root.render(
          <GridlockConsoleWidget
            initialLayout={brokenLayout}
            snapshotPromise={Promise.resolve(validLayout)}
            theme="diurnal"
          />
        );
        await Promise.resolve();
      });
      assert.equal(
        container.querySelector("section")?.getAttribute("data-console-state"),
        "error"
      );
      assert.ok(container.querySelector('[role="alert"]'));
      assert.equal(container.querySelector('[data-workspace-card="ProjectDossierCard"]'), null);
      assert.equal(container.querySelector('[data-console-idle="true"]'), null);

      const ignoredReject = Promise.reject(new Error("Should never leak onto valid initialLayout"));
      ignoredReject.catch(() => {});
      await act(async () => {
        root.render(
          <GridlockConsoleWidget
            initialLayout={validLayout}
            snapshotPromise={ignoredReject}
            theme="diurnal"
          />
        );
        await Promise.resolve();
      });
      assert.equal(
        container.querySelector("section")?.getAttribute("data-console-state"),
        "active"
      );
      assert.equal(container.querySelector('[role="alert"]'), null);
      assert.ok(container.querySelector('[data-workspace-card="ProjectDossierCard"]'));
    });
  });
});

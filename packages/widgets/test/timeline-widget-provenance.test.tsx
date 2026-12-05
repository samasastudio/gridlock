import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FrameTimelineResponseSchema } from "@samasastudio/gridlock-core";
import { GridlockTimelineWidget } from "../src/index.ts";
import { withWidgetDom } from "./helpers/dom-harness.ts";
import { buildHighDensityTurnTimeline, seedTestFrameTimeline } from "./helpers/timeline-fixtures.ts";

describe("<GridlockTimelineWidget /> Citations, Disclosures & Ancestor Provenance Walk (Ticket #34 & #139)", () => {
  test("SSR caps inline Observations to primary + 3 concise highlights and collapses remaining Observations and Raw Capture grid with unique project-qualified link labels", () => {
    const denseTimeline = buildHighDensityTurnTimeline();
    const html = renderToStaticMarkup(
      <GridlockTimelineWidget timeline={denseTimeline} apiBaseUrl="" />
    );

    assert.doesNotMatch(html, /<details[^>]*open/);
    assert.match(html, /data-disclosure="observations"/);
    assert.match(html, /data-disclosure="citations"/);
    assert.match(html, /data-disclosure="provenance"/);
    assert.match(html, /Inspect 2 more triggering Observations/);
    assert.match(html, /Inspect Raw Capture SHA-256 citations \(6\)/);

    const inlineObsHtml = html.split('data-disclosure="observations"')[0] ?? "";
    assert.match(inlineObsHtml, /Milestone filing #1 substation scope/);
    assert.match(inlineObsHtml, /NEW CONSTRUCTION OF MULTI-HALL/);
    assert.match(inlineObsHtml, /Milestone filing #3 substation scope/);
    assert.match(inlineObsHtml, /Milestone filing #4 substation scope/);
    assert.doesNotMatch(inlineObsHtml, /Milestone filing #5 substation scope/);
    assert.doesNotMatch(inlineObsHtml, /Milestone filing #6 substation scope/);
    assert.match(inlineObsHtml, /…/);

    const ariaLabels = Array.from(
      html.matchAll(/<a[^>]*class="gridlock-citation-link"[^>]*aria-label="([^"]+)"/g),
      (m) => m[1]!
    );
    assert.equal(ariaLabels.length, 6);
    assert.equal(new Set(ariaLabels).size, 6);
    assert.match(ariaLabels[0]!, /^tdlr-tabs filing for TABS2027001001 \(sha256:111111111111\)$/);
    assert.match(ariaLabels[1]!, /^tdlr-tabs filing for TABS2027001001 \(sha256:222222222222\)$/);
    assert.match(ariaLabels[2]!, /^tdlr-tabs filing for TABS2027001002 \(sha256:333333333333\)$/);
  });

  test("Interactive DOM: keeps disclosures closed by default, copies SHA-256 citations, resets disclosures across scrubbing, walks 4-hop chain, jumps to ancestor, and flags TTL-aged parents", async () => {
    const seeded = await seedTestFrameTimeline();

    await withWidgetDom(async ({ window: win, container, root, getLastCopiedText }) => {
      await act(async () => {
        root.render(<GridlockTimelineWidget timeline={seeded.timeline} apiBaseUrl="" />);
      });

      assert.equal(container.querySelector("section")?.getAttribute("data-gridlock-theme"), "inherit");
      assert.match(
        container.querySelector(".gridlock-timeline-lead")?.textContent ?? "",
        /250,000 sq ft structural steel erection and chilled-water loop expansion/
      );

      const t2CitationsDetails = container.querySelector(
        'details[data-disclosure="citations"]'
      ) as unknown as HTMLDetailsElement | null;
      const t2ProvenanceDetails = container.querySelector(
        'details[data-disclosure="provenance"]'
      ) as unknown as HTMLDetailsElement | null;
      assert.ok(t2CitationsDetails);
      assert.ok(t2ProvenanceDetails);
      assert.equal(t2CitationsDetails.open, false);
      assert.equal(t2ProvenanceDetails.open, false);

      t2CitationsDetails.open = true;
      const hydratedLink = t2CitationsDetails.querySelector(".gridlock-citation-link");
      assert.equal(
        hydratedLink?.getAttribute("href"),
        `https://www.tdlr.texas.gov/TABS/Search/Project/${seeded.h2.slice(0, 8)}`
      );
      assert.equal(hydratedLink?.getAttribute("target"), "_blank");
      assert.equal(
        hydratedLink?.getAttribute("aria-label"),
        `tdlr-tabs filing for TABS2027003697 (sha256:${seeded.h2.slice(0, 12)})`
      );
      assert.match(t2CitationsDetails.textContent ?? "", /90d TTL archived/);

      const citationChips = Array.from(
        t2CitationsDetails.querySelector(".gridlock-citations-row")?.querySelectorAll("button") ?? []
      );
      assert.equal(citationChips.length, 2);
      await act(async () => {
        citationChips[0]!.click();
      });
      assert.equal(getLastCopiedText(), seeded.h2);
      assert.equal(citationChips[0]!.getAttribute("data-copied"), "true");

      t2ProvenanceDetails.open = true;
      assert.equal(t2ProvenanceDetails.open, true);

      const pressArrowRight = async () => {
        const selectedTab = container.querySelector('[role="tab"][aria-selected="true"]')!;
        await act(async () => {
          selectedTab.dispatchEvent(new win.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        });
      };

      await pressArrowRight();
      assert.equal(
        (container.querySelector('details[data-disclosure="citations"]') as unknown as HTMLDetailsElement | null)?.open,
        false
      );
      assert.equal(
        (container.querySelector('details[data-disclosure="provenance"]') as unknown as HTMLDetailsElement | null)?.open,
        false
      );
      assert.match(
        container.querySelector(".gridlock-timeline-lead")?.textContent ?? "",
        /Simulate \+400MW ERCOT substation interconnection delay/
      );
      await pressArrowRight();

      const b2Citations = container.querySelector(
        'details[data-disclosure="citations"]'
      ) as unknown as HTMLDetailsElement;
      const b2Details = container.querySelector(
        'details[data-disclosure="provenance"]'
      ) as unknown as HTMLDetailsElement;
      assert.equal(b2Citations.open, false);
      assert.equal(b2Details.open, false);
      assert.match(
        container.querySelector(".gridlock-timeline-lead")?.textContent ?? "",
        /Model dual-feed 345kV transmission reroute around Ellis County/
      );
      const b2CitationChip = b2Citations.querySelector(".gridlock-citations-row button")!;
      assert.equal(b2CitationChip.getAttribute("data-copied"), "false");

      b2Details.open = true;
      const hopItems = Array.from(container.querySelectorAll(".gridlock-provenance-hops > li"));
      assert.equal(hopItems.length, 4);
      assert.equal(hopItems[3]?.getAttribute("aria-current"), "step");
      assert.match(hopItems[3]?.textContent ?? "", new RegExp(`← parent ${seeded.b1.interactionId}`));
      assert.match(hopItems[3]?.textContent ?? "", /re-bootstrapped from parent WebP/);

      const metaChips = Array.from(
        container.querySelector(".gridlock-provenance-meta")?.querySelectorAll("button") ?? []
      );
      await act(async () => {
        metaChips[1]!.click();
      });
      assert.equal(getLastCopiedText(), seeded.b2.sha256);

      const turn1HopBtn = container.querySelector(".gridlock-provenance-hops")?.querySelector("button")!;
      assert.match(turn1HopBtn.textContent ?? "", new RegExp(`· ${seeded.t1.interactionId}$`));
      await act(async () => {
        turn1HopBtn.click();
      });
      assert.equal(
        container.querySelector(".gridlock-timeline-viewport")?.getAttribute("data-illustration-id"),
        seeded.t1.illustrationId
      );
      assert.match(
        container.querySelector(".gridlock-timeline-lead")?.textContent ?? "",
        /250,000 sq ft hyperscale data center hall and 345kV substation yard/
      );

      const agedOutParentTimeline = FrameTimelineResponseSchema.parse({
        timelineId: seeded.timeline.timelineId,
        activeCanonicalIllustrationId: seeded.t1.illustrationId,
        nodes: [
          seeded.timeline.nodes.find((n) => n.plate.illustrationId === seeded.t1.illustrationId)!,
          seeded.timeline.nodes.find((n) => n.plate.illustrationId === seeded.b2.illustrationId)!,
        ],
        edges: [],
      });
      await act(async () => {
        root.render(
          <GridlockTimelineWidget
            timeline={agedOutParentTimeline}
            selectedIllustrationId={seeded.b2.illustrationId}
            apiBaseUrl=""
          />
        );
      });
      assert.match(container.textContent ?? "", /parent aged past 90d TTL/);
    });
  });

  test("Interactive DOM: Observations disclosure starts closed, toggles open, and resets closed when switching turns", async () => {
    const denseTimeline = buildHighDensityTurnTimeline({ includeSecondTurn: true });

    await withWidgetDom(async ({ container, root }) => {
      await act(async () => {
        root.render(<GridlockTimelineWidget timeline={denseTimeline} apiBaseUrl="" />);
      });

      const getObsDetails = () =>
        container.querySelector(
          'details[data-disclosure="observations"]'
        ) as unknown as HTMLDetailsElement | null;

      const t1Obs = getObsDetails();
      assert.ok(t1Obs);
      assert.equal(t1Obs.open, false);

      await act(async () => {
        t1Obs.open = true;
      });
      assert.equal(getObsDetails()?.open, true);
      assert.match(getObsDetails()?.textContent ?? "", /Milestone filing #5 substation scope/);

      const tabs = Array.from(container.querySelectorAll('[role="tab"]')) as unknown as HTMLButtonElement[];
      assert.equal(tabs.length, 2);
      await act(async () => {
        tabs[1]!.click();
      });

      const t2Obs = getObsDetails();
      assert.ok(t2Obs);
      assert.equal(t2Obs.open, false, "Observations disclosure must reset closed on turn switch");
    });
  });
});

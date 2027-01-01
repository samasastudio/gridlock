import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createInMemoryGridlockRepository,
  type GridlockRepository,
} from "@samasastudio/gridlock-core";
import {
  buildFrameTimelineUrl,
  buildIllustrationAssetUrl,
  fetchFrameTimelineSnapshot,
  fetchRepairChangelogSnapshot,
} from "../src/index.ts";
import { seedTestFrameTimeline, withTestTimelineServer } from "./helpers/timeline-fixtures.ts";

describe("Frame Timeline HTTP Client (Ticket #34 Phase 1)", () => {
  test("buildFrameTimelineUrl, buildIllustrationAssetUrl, and fetchFrameTimelineSnapshot handle same-origin, 200, 400, 500, malformed JSON, and AbortSignal", async () => {
    assert.equal(buildFrameTimelineUrl({ apiBaseUrl: "" }), "/api/illustrations/timeline");
    assert.equal(
      buildFrameTimelineUrl({ apiBaseUrl: "https://api.example.com///", timelineId: " ercot-west " }),
      "https://api.example.com/api/illustrations/timeline?timeline_id=ercot-west"
    );
    assert.equal(
      buildIllustrationAssetUrl("", "/api/illustrations/assets/illustration_1.webp"),
      "/api/illustrations/assets/illustration_1.webp"
    );
    assert.equal(
      buildIllustrationAssetUrl("", "//example.com/illustration_1.webp"),
      "/example.com/illustration_1.webp"
    );
    assert.equal(
      buildIllustrationAssetUrl("https://api.example.com/", "api/illustrations/assets/illustration_1.webp"),
      "https://api.example.com/api/illustrations/assets/illustration_1.webp"
    );

    const seeded = await seedTestFrameTimeline();
    await withTestTimelineServer({ repository: seeded.repository }, async (apiBaseUrl) => {
      const okSnap = await fetchFrameTimelineSnapshot({ apiBaseUrl });
      assert.equal(okSnap.ok, true);
      if (!okSnap.ok) return;
      assert.equal(okSnap.timeline.activeCanonicalIllustrationId, seeded.t2.illustrationId);
      assert.equal(okSnap.timeline.nodes.length, 4);
      const t2Node = okSnap.timeline.nodes.find((n) => n.plate.illustrationId === seeded.t2.illustrationId);
      assert.deepEqual(
        t2Node?.rawCaptures.map((a) => a.sha256),
        [seeded.h2]
      );
      assert.ok(t2Node?.plate.rawCaptureHashes.includes(seeded.hAged));

      const emptySnap = await fetchFrameTimelineSnapshot({
        apiBaseUrl,
        timelineId: "unknown-corridor",
      });
      assert.equal(emptySnap.ok, true);
      if (emptySnap.ok) {
        assert.equal(emptySnap.timeline.activeCanonicalIllustrationId, null);
        assert.equal(emptySnap.timeline.nodes.length, 0);
      }

      const badQuery = await fetchFrameTimelineSnapshot({ apiBaseUrl, timelineId: "bad/id" });
      assert.equal(badQuery.ok, false);
      if (!badQuery.ok) {
        assert.equal(badQuery.statusCode, 400);
        assert.match(badQuery.message, /timeline_id/i);
      }

      const abortController = new AbortController();
      abortController.abort(new Error("Caller cancelled timeline request"));
      const aborted = await fetchFrameTimelineSnapshot({
        apiBaseUrl,
        signal: abortController.signal,
      });
      assert.equal(aborted.ok, false);
      if (!aborted.ok) {
        assert.equal(aborted.statusCode, undefined);
        assert.match(aborted.message, /Caller cancelled timeline request/);
      }
    });

    const corruptRepo: GridlockRepository = {
      ...createInMemoryGridlockRepository(),
      async listGeneratedIllustrationsByTimeline() {
        return [{ broken: true }] as never;
      },
    };
    await withTestTimelineServer({ repository: corruptRepo }, async (apiBaseUrl) => {
      const err500 = await fetchFrameTimelineSnapshot({ apiBaseUrl });
      assert.equal(err500.ok, false);
      if (!err500.ok) assert.equal(err500.statusCode, 500);
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ timelineId: 42 });
    try {
      const malformed = await fetchFrameTimelineSnapshot({ apiBaseUrl: "" });
      assert.deepEqual(malformed, { ok: false, message: "Malformed Frame Timeline payload" });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test("Shared JSON transport parses structured errorCode, non-JSON error bodies, AbortSignal, and network failures across snapshot clients", async () => {
    const origFetch = globalThis.fetch;
    try {
      const seenSignals: Array<AbortSignal | null | undefined> = [];
      globalThis.fetch = async (_input, init) => {
        seenSignals.push(init?.signal);
        return Response.json(
          { error: "invalid_query_parameters", message: "Query parameter timeline_id is invalid" },
          { status: 400 }
        );
      };
      const controller = new AbortController();
      const timelineErr = await fetchFrameTimelineSnapshot({
        apiBaseUrl: "https://api.example.com",
        timelineId: "bad/id",
        signal: controller.signal,
      });
      assert.deepEqual(timelineErr, {
        ok: false,
        statusCode: 400,
        errorCode: "invalid_query_parameters",
        message: "Query parameter timeline_id is invalid",
      });
      assert.equal(seenSignals[0], controller.signal);

      globalThis.fetch = async (input, init) => {
        seenSignals.push(init?.signal);
        const url = String(input);
        if (url.includes("/api/repairs/changelog")) {
          return Response.json(
            { error: "connector_not_found", message: "Unknown connector" },
            { status: 404 }
          );
        }
        return Response.json({ runs: [] }, { status: 200 });
      };
      const changelogErr = await fetchRepairChangelogSnapshot({
        apiBaseUrl: "https://api.example.com",
        connectorId: "missing-connector",
        signal: controller.signal,
      });
      assert.deepEqual(changelogErr, {
        ok: false,
        statusCode: 404,
        errorCode: "connector_not_found",
        message: "Unknown connector",
      });
      assert.equal(seenSignals[1], controller.signal);

      globalThis.fetch = async () =>
        new Response("<html>502 Bad Gateway</html>", {
          status: 502,
          headers: { "content-type": "text/html" },
        });
      const nonJsonTimeline = await fetchFrameTimelineSnapshot({ apiBaseUrl: "" });
      assert.deepEqual(nonJsonTimeline, {
        ok: false,
        statusCode: 502,
        message: "Frame Timeline HTTP 502",
      });
      const nonJsonChangelog = await fetchRepairChangelogSnapshot({ apiBaseUrl: "" });
      assert.deepEqual(nonJsonChangelog, {
        ok: false,
        statusCode: 502,
        message: "Repair Changelog HTTP 502",
      });

      globalThis.fetch = async () => {
        throw new TypeError("Failed to fetch");
      };
      const networkErr = await fetchRepairChangelogSnapshot({ apiBaseUrl: "" });
      assert.deepEqual(networkErr, {
        ok: false,
        message: "Failed to fetch",
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

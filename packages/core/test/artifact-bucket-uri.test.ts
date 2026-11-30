import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  ARTIFACT_BUCKET_URI,
  ObservationSchema,
  bootstrapCanvas,
  branchTimeline,
  createGridlockHttpServer,
  createInMemoryGridlockRepository,
  handleGridlockHttpRequest,
  ingestTdlrFiling,
  paintMilestoneDelta,
  runTdlrDiscoverySweep,
  type GeminiInteractionsClient,
  type PageLoader,
  type SearchLoader,
} from "../src/index.ts";
import {
  FROZEN_TABS_2027003697_HTML,
  MUTATED_PORTAL_V2_HTML,
  createPainterTestObservations,
  createSamplePngBuffer,
} from "./helpers/fixtures.ts";

describe("Configurable artifactBucketUri Threading (Ticket #11 Slice 2b)", () => {
  const customBucket = "gs://samasastudio-gridlock-artifacts";

  test("TDLR ingest and quarantine use configured artifactBucketUri (normalizing trailing slash) and preserve default when omitted", async () => {
    const pageLoader: PageLoader = async (url) => {
      if (url.endsWith("/robots.txt")) {
        return { status: 200, contentType: "text/plain", body: "User-agent: *\nAllow: /" };
      }
      if (url.endsWith("/TABS2027003697")) {
        return { status: 200, contentType: "text/html", body: FROZEN_TABS_2027003697_HTML };
      }
      return { status: 200, contentType: "text/html", body: MUTATED_PORTAL_V2_HTML };
    };

    const repo = createInMemoryGridlockRepository();
    const shaCanonical = createHash("sha256")
      .update(Buffer.from(FROZEN_TABS_2027003697_HTML, "utf-8"))
      .digest("hex");
    const ingested = await ingestTdlrFiling(
      { projectNumber: "TABS2027003697", artifactBucketUri: `${customBucket}/` },
      { repository: repo, pageLoader }
    );
    assert.equal(ingested.status, "ingested");
    assert.equal(ingested.rawCapture.storageUri, `${customBucket}/artifacts/${shaCanonical}.gz`);

    const shaMutated = createHash("sha256")
      .update(Buffer.from(MUTATED_PORTAL_V2_HTML, "utf-8"))
      .digest("hex");
    const quarantined = await ingestTdlrFiling(
      { projectNumber: "TABS2027009888", artifactBucketUri: customBucket },
      { repository: repo, pageLoader }
    );
    assert.equal(quarantined.status, "selector_anomaly");
    assert.equal(quarantined.rawCapture.storageUri, `${customBucket}/quarantine/${shaMutated}.gz`);

    const defaultRepo = createInMemoryGridlockRepository();
    const defaultIngested = await ingestTdlrFiling(
      { projectNumber: "TABS2027003697" },
      { repository: defaultRepo, pageLoader }
    );
    assert.equal(defaultIngested.status, "ingested");
    assert.equal(defaultIngested.rawCapture.storageUri, `${ARTIFACT_BUCKET_URI}/artifacts/${shaCanonical}.gz`);
  });

  test("TDLR discovery sweep threads artifactBucketUri into ingested RawCaptures", async () => {
    const repo = createInMemoryGridlockRepository();
    const pageLoader: PageLoader = async (url) => {
      if (url.endsWith("/robots.txt")) {
        return { status: 200, contentType: "text/plain", body: "User-agent: *\nAllow: /" };
      }
      return { status: 200, contentType: "text/html", body: FROZEN_TABS_2027003697_HTML };
    };
    const searchLoader: SearchLoader = async () => ({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            ProjectCreatedOn: "10/15/2026",
            ProjectNumber: "TABS2027003697",
            ProjectName: "Compass Datacenters - DFWIII-III",
            FacilityName: "DFWIII III",
            OwnerName: "COMPASS DATACENTERS DFW III-I LLC",
            ScopeOfWork: "Data Center",
            EstimatedCost: 100_000_000,
          },
        ],
      }),
    });

    const sweep = await runTdlrDiscoverySweep(
      {
        mode: "backfill",
        searchFilters: [{ field: "ProjectName", value: "Data Center" }],
        minDelayMs: 1_500,
        artifactBucketUri: customBucket,
      },
      {
        repository: repo,
        pageLoader,
        searchLoader,
        sleep: async () => {},
        jitterMs: () => 0,
      }
    );
    assert.equal(sweep.status, "completed");
    assert.equal(sweep.results.length, 1);
    const first = sweep.results[0];
    assert.ok(first && first.status === "ingested");
    assert.ok(first.rawCapture.storageUri.startsWith(`${customBucket}/artifacts/`));
  });

  test("Stateful Painter Agent and HTTP POST /api/illustrations/branch emit storageUri under configured artifactBucketUri", async () => {
    const repo = createInMemoryGridlockRepository();
    const { milestoneObs } = createPainterTestObservations();
    const pngB64 = createSamplePngBuffer().toString("base64");
    let turnCounter = 0;
    const geminiClient: GeminiInteractionsClient = {
      interactions: {
        create: async () => {
          turnCounter += 1;
          return {
            id: `inter_custom_${turnCounter}`,
            status: "completed",
            output_image: { data: pngB64, mime_type: "image/png" },
            usage: { total_tokens: 100 },
          };
        },
      },
    };

    const boot = await bootstrapCanvas(
      { observations: [milestoneObs] },
      { repository: repo, geminiClient, artifactBucketUri: customBucket }
    );
    assert.equal(boot.status, "illustration_painted");
    assert.ok(boot.illustration.storageUri.startsWith(`${customBucket}/illustrations/`));

    const obs2 = ObservationSchema.parse({
      ...milestoneObs,
      id: "obs_TABS2027003697_m2",
      rawCaptureHash: "b".repeat(64),
    });
    const delta = await paintMilestoneDelta(
      { observations: [obs2] },
      { repository: repo, geminiClient, artifactBucketUri: customBucket }
    );
    assert.equal(delta.status, "illustration_painted");
    assert.ok(delta.illustration.storageUri.startsWith(`${customBucket}/illustrations/`));

    const branch = await branchTimeline(
      { parentInteractionId: delta.illustration.interactionId, scenarioPrompt: "Add 200MW substation" },
      { repository: repo, geminiClient, artifactBucketUri: customBucket }
    );
    assert.equal(branch.status, "illustration_painted");
    assert.ok(branch.illustration.storageUri.startsWith(`${customBucket}/branches/ephemeral/`));

    const server = createGridlockHttpServer({
      repository: repo,
      geminiClient,
      artifactBucketUri: customBucket,
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    try {
      const address = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${address.port}/api/illustrations/branch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          interactionId: delta.illustration.interactionId,
          scenarioPrompt: "Simulate phase 2 expansion",
        }),
      });
      assert.equal(res.status, 201);
      const body = (await res.json()) as { plate: { storageUri: string } };
      assert.ok(body.plate.storageUri.startsWith(`${customBucket}/branches/ephemeral/`));
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });

  test("Sad Path: invalid artifactBucketUri fails fast at 0 network calls, 0 Gemini tokens, and 0 repository writes", async () => {
    const badUris = ["https://not-gcs", "gs://bucket/subpath", "gs://UPPERCASE", "", "gs://bad..bucket"];
    for (const badUri of badUris) {
      let networkCalls = 0;
      let geminiCalls = 0;
      const repo = createInMemoryGridlockRepository();
      const pageLoader: PageLoader = async () => {
        networkCalls += 1;
        return { status: 200, contentType: "text/html", body: FROZEN_TABS_2027003697_HTML };
      };
      const searchLoader: SearchLoader = async () => {
        networkCalls += 1;
        return { status: 200, contentType: "application/json", body: '{"data":[]}' };
      };
      const geminiClient: GeminiInteractionsClient = {
        interactions: {
          create: async () => {
            geminiCalls += 1;
            return { id: "inter_never", status: "completed" };
          },
        },
      };
      const { milestoneObs } = createPainterTestObservations();

      await assert.rejects(() =>
        ingestTdlrFiling({ projectNumber: "TABS2027003697", artifactBucketUri: badUri }, { repository: repo, pageLoader })
      );
      await assert.rejects(() =>
        runTdlrDiscoverySweep({ artifactBucketUri: badUri }, { repository: repo, pageLoader, searchLoader })
      );
      await assert.rejects(() =>
        bootstrapCanvas({ observations: [milestoneObs] }, { repository: repo, geminiClient, artifactBucketUri: badUri })
      );
      await assert.rejects(() =>
        branchTimeline(
          { parentInteractionId: "inter_any", scenarioPrompt: "Test" },
          { repository: repo, geminiClient, artifactBucketUri: badUri }
        )
      );
      assert.throws(() => createGridlockHttpServer({ repository: repo, geminiClient, artifactBucketUri: badUri }));

      assert.equal(networkCalls, 0);
      assert.equal(geminiCalls, 0);
      assert.equal((await repo.listRunRecords()).length, 0);
      assert.equal((await repo.listProjects()).length, 0);
    }
  });

  test("Sad Path: handleGridlockHttpRequest returns HTTP 500 JSON on invalid artifactBucketUri across all routes without unhandled rejections", async () => {
    let geminiCalls = 0;
    const repo = createInMemoryGridlockRepository();
    const geminiClient: GeminiInteractionsClient = {
      interactions: {
        create: async () => {
          geminiCalls += 1;
          return { id: "inter_never", status: "completed" };
        },
      },
    };
    const server = createHttpServer((req, res) => {
      void handleGridlockHttpRequest(req, res, {
        repository: repo,
        geminiClient,
        artifactBucketUri: "https://not-gcs",
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    try {
      const address = server.address() as AddressInfo;
      const getRes = await fetch(`http://127.0.0.1:${address.port}/api/efficiency/scorecard`);
      assert.equal(getRes.status, 500);
      const getBody = (await getRes.json()) as { error: string };
      assert.equal(getBody.error, "invalid_server_config");

      const postRes = await fetch(`http://127.0.0.1:${address.port}/api/illustrations/branch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ interactionId: "inter_1", scenarioPrompt: "Test" }),
      });
      assert.equal(postRes.status, 500);
      const postBody = (await postRes.json()) as { error: string };
      assert.equal(postBody.error, "invalid_server_config");

      assert.equal(geminiCalls, 0);
      assert.equal((await repo.listRunRecords()).length, 0);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });
});

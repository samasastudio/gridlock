import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { describe, test } from "node:test";
import {
  ARTIFACT_BUCKET_URI,
  bootstrapCanvas,
  createGridlockHttpServer,
  createInMemoryGridlockRepository,
  DEFAULT_TIMELINE_ID,
  isWebpBuffer,
  FrameTimelineNodeSchema,
  NINETY_DAYS_MS,
  ObservationSchema,
  PAINTER_AGENT_MODEL,
  paintMilestoneDelta,
  FrameTimelineResponseSchema,
  SCENARIO_BRANCH_WATERMARK,
  RawCaptureSchema,
  GeneratedIllustrationSchema,
  type GeminiInteractionsClient,
  type GridlockHttpDeps,
  type GridlockRepository,
} from "../src/index.ts";
import {
  createFixtureWebpBuffer,
  createPainterTestObservations,
} from "./helpers/fixtures.ts";

async function withPlatesServer(
  deps: GridlockHttpDeps,
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = createGridlockHttpServer(deps);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = server.address() as AddressInfo;
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

async function assertErr(
  resPromise: Promise<Response>,
  expectedStatus: number,
  expectedError: string
): Promise<Response> {
  const res = await resPromise;
  assert.equal(res.status, expectedStatus);
  const payload = (await res.json()) as { error: string };
  assert.equal(payload.error, expectedError);
  return res;
}

async function seedLineageGraph() {
  const repository = createInMemoryGridlockRepository();
  const { milestoneObs: obs1 } = createPainterTestObservations();

  const h1 = "a".repeat(64);
  const h2 = "b".repeat(64);
  const hAged = "c".repeat(64);
  const hQuar = "d".repeat(64);
  const gzBuffer = Buffer.from("gz");

  const mkArtifact = (
    sha256: string,
    storageUri: string,
    expiresAt: string | null
  ) =>
    RawCaptureSchema.parse({
      sha256,
      connectorId: "tdlr-tabs",
      sourceUrl: `https://www.tdlr.texas.gov/TABS/Search/Project/${sha256.slice(0, 8)}`,
      contentType: "text/html",
      rawByteLength: 512,
      compressedByteLength: 128,
      storageUri,
      capturedAt: "2026-10-27T14:00:00.000Z",
      expiresAt,
      referencedByMilestone: false,
    });

  for (const [hash, dir] of [
    [h1, "artifacts"],
    [h2, "artifacts"],
    [hQuar, "quarantine"],
  ] as const) {
    await repository.saveRawCapture(
      mkArtifact(
        hash,
        `${ARTIFACT_BUCKET_URI}/${dir}/${hash}.gz`,
        "2027-01-25T14:00:00.000Z"
      ),
      gzBuffer
    );
  }

  const [obs2, obsAged, obsQuar] = [h2, hAged, hQuar].map((hash, index) =>
    ObservationSchema.parse({
      ...obs1,
      id: `obs_TABS2027003697_m${index + 2}`,
      rawCaptureHash: hash,
      observedAt: `2026-10-27T14:1${index}:00.000Z`,
    })
  );
  for (const obs of [obs1, obs2, obsAged, obsQuar]) {
    await repository.appendObservation(obs);
  }

  let seq = 0;
  const geminiClient: GeminiInteractionsClient = {
    interactions: {
      create: async () => ({
        id: `inter_seed_${++seq}`,
        status: "completed",
        output_image: {
          mime_type: "image/webp",
          data: createFixtureWebpBuffer(`seed-${seq}`).toString("base64"),
        },
        usage: { total_tokens: 120 },
      }),
    },
  };

  const t1 = await bootstrapCanvas(
    { observations: [obs1], now: new Date("2026-10-27T14:05:00.000Z") },
    { repository, geminiClient }
  );
  const t2 = await paintMilestoneDelta(
    {
      observations: [obs2, obsAged, obsQuar],
      now: new Date("2026-10-27T14:15:00.000Z"),
    },
    { repository, geminiClient }
  );
  await repository.saveRawCapture(
    mkArtifact(
      hAged,
      `${ARTIFACT_BUCKET_URI}/artifacts/${hAged}.gz`,
      "2026-11-16T00:00:00.000Z"
    ),
    gzBuffer
  );

  assert.equal(t1.status, "illustration_painted");
  assert.equal(t2.status, "illustration_painted");

  const b1Webp = createFixtureWebpBuffer("legacy-branch-1");
  const b1CreatedAt = "2026-10-27T14:20:00.000Z";
  const b1 = GeneratedIllustrationSchema.parse({
    illustrationId: `branch_${DEFAULT_TIMELINE_ID}_t3_legacyb1`,
    timelineId: DEFAULT_TIMELINE_ID,
    turnNumber: 3,
    model: PAINTER_AGENT_MODEL,
    interactionId: "inter_seed_legacy_b1",
    parentInteractionId: t2.illustration.interactionId,
    parentIllustrationId: t2.illustration.illustrationId,
    rebootstrappedFromParentWebp: false,
    projectNumbers: t2.illustration.projectNumbers,
    triggeringObservationIds: t2.illustration.triggeringObservationIds,
    rawCaptureHashes: t2.illustration.rawCaptureHashes,
    prompt: "Legacy speculative scenario branch 1",
    storageUri: `${ARTIFACT_BUCKET_URI}/branches/ephemeral/${DEFAULT_TIMELINE_ID}/branch_${DEFAULT_TIMELINE_ID}_t3_legacyb1.webp`,
    mimeType: "image/webp",
    byteLength: b1Webp.byteLength,
    sha256: createHash("sha256").update(b1Webp).digest("hex"),
    isBranch: true,
    scenarioPrompt: "Simulate +400MW interconnection delay",
    epistemicLabel: SCENARIO_BRANCH_WATERMARK,
    watermarkText: SCENARIO_BRANCH_WATERMARK,
    createdAt: b1CreatedAt,
    expiresAt: new Date(Date.parse(b1CreatedAt) + NINETY_DAYS_MS).toISOString(),
  });
  await repository.saveGeneratedIllustration(b1, b1Webp);

  const b2Webp = createFixtureWebpBuffer("legacy-branch-2");
  const b2CreatedAt = "2026-12-10T14:20:00.000Z";
  const b2 = GeneratedIllustrationSchema.parse({
    illustrationId: `branch_${DEFAULT_TIMELINE_ID}_t4_legacyb2`,
    timelineId: DEFAULT_TIMELINE_ID,
    turnNumber: 4,
    model: PAINTER_AGENT_MODEL,
    interactionId: "inter_seed_legacy_b2",
    parentInteractionId: b1.interactionId,
    parentIllustrationId: b1.illustrationId,
    rebootstrappedFromParentWebp: false,
    projectNumbers: b1.projectNumbers,
    triggeringObservationIds: b1.triggeringObservationIds,
    rawCaptureHashes: b1.rawCaptureHashes,
    prompt: "Legacy speculative scenario branch 2",
    storageUri: `${ARTIFACT_BUCKET_URI}/branches/ephemeral/${DEFAULT_TIMELINE_ID}/branch_${DEFAULT_TIMELINE_ID}_t4_legacyb2.webp`,
    mimeType: "image/webp",
    byteLength: b2Webp.byteLength,
    sha256: createHash("sha256").update(b2Webp).digest("hex"),
    isBranch: true,
    scenarioPrompt: "Add ERCOT transmission constraint",
    epistemicLabel: SCENARIO_BRANCH_WATERMARK,
    watermarkText: SCENARIO_BRANCH_WATERMARK,
    createdAt: b2CreatedAt,
    expiresAt: new Date(Date.parse(b2CreatedAt) + NINETY_DAYS_MS).toISOString(),
  });
  await repository.saveGeneratedIllustration(b2, b2Webp);

  return {
    repository,
    obs1,
    t1: t1.illustration,
    t2: t2.illustration,
    b1,
    b2,
    h1,
    h2,
    hAged,
    hQuar,
  };
}

describe("GET /api/illustrations/timeline HTTP Seam (Seam 3 API, Ticket #33 Phase 1)", () => {
  test("Empty timeline returns 200 across default and explicit unknown timeline_id, and schema rejects broken cross-record invariants", async () => {
    await withPlatesServer(
      { repository: createInMemoryGridlockRepository() },
      async (baseUrl) => {
        for (const [suffix, expectedId] of [
          ["", DEFAULT_TIMELINE_ID],
          ["?timeline_id=unknown-corridor", "unknown-corridor"],
        ] as const) {
          const res = await fetch(`${baseUrl}/api/illustrations/timeline${suffix}`);
          assert.equal(res.status, 200);
          assert.equal(res.headers.get("cache-control"), "no-store");
          assert.deepEqual(FrameTimelineResponseSchema.parse(await res.json()), {
            timelineId: expectedId,
            activeCanonicalIllustrationId: null,
            nodes: [],
            edges: [],
          });
        }
      }
    );

    assert.throws(() =>
      FrameTimelineResponseSchema.parse({
        timelineId: DEFAULT_TIMELINE_ID,
        activeCanonicalIllustrationId: "ghost",
        nodes: [],
        edges: [],
      })
    );

    const { obs1, t1, t2 } = await seedLineageGraph();
    assert.equal(GeneratedIllustrationSchema.safeParse({ ...t1, illustrationId: "plate/1" }).success, false);
    assert.equal(GeneratedIllustrationSchema.safeParse({ ...t1, timelineId: "austin/north" }).success, false);
    assert.equal(GeneratedIllustrationSchema.safeParse({ ...t1, timelineId: "austin north" }).success, false);
    const t1NodeBase = {
      plate: t1,
      assetPath: `/api/illustrations/assets/${t1.illustrationId}.webp`,
      triggeringObservations: [obs1],
      rawCaptures: [],
    };
    assert.equal(
      FrameTimelineNodeSchema.safeParse({
        ...t1NodeBase,
        assetPath: "/api/illustrations/assets/other_plate.webp",
      }).success,
      false
    );
    assert.equal(
      FrameTimelineNodeSchema.safeParse({
        ...t1NodeBase,
        triggeringObservations: [{ ...obs1, id: "obs_unreferenced" }],
      }).success,
      false
    );
    assert.equal(
      FrameTimelineResponseSchema.safeParse({
        timelineId: DEFAULT_TIMELINE_ID,
        activeCanonicalIllustrationId: t1.illustrationId,
        nodes: [t1NodeBase],
        edges: [
          {
            parentInteractionId: t1.interactionId,
            childInteractionId: t2.interactionId,
            parentIllustrationId: t1.illustrationId,
            childIllustrationId: t2.illustrationId,
            isBranch: false,
          },
        ],
      }).success,
      false
    );
  });

  test("Hydrates multi-turn canonical + branch graph and enforces +90d branch TTL, non-milestone artifact expiry, and quarantine filtering", async () => {
    const { repository, obs1, t1, t2, b1, b2, h1, h2, hAged, hQuar } =
      await seedLineageGraph();
    let clock = new Date("2026-11-01T00:00:00.000Z");

    await withPlatesServer(
      { repository, now: () => clock },
      async (baseUrl) => {
        const initialRes = await fetch(`${baseUrl}/api/illustrations/timeline`);
        const initial = FrameTimelineResponseSchema.parse(await initialRes.json());

        assert.equal(initial.activeCanonicalIllustrationId, t2.illustrationId);
        assert.deepEqual(
          initial.nodes.map((node) => node.plate.illustrationId),
          [t1.illustrationId, t2.illustrationId, b1.illustrationId, b2.illustrationId]
        );
        assert.deepEqual(initial.nodes[0]?.triggeringObservations, [obs1]);
        assert.equal(
          initial.nodes[2]?.plate.epistemicLabel,
          SCENARIO_BRANCH_WATERMARK
        );
        assert.equal(initial.nodes[0]?.rawCaptures[0]?.sha256, h1);
        assert.equal(
          initial.nodes[0]?.rawCaptures[0]?.referencedByMilestone,
          true
        );
        assert.deepEqual(
          initial.nodes[1]?.rawCaptures.map((art) => art.sha256),
          [h2, hAged]
        );
        assert.deepEqual(initial.nodes[1]?.plate.rawCaptureHashes, [
          h2,
          hAged,
          hQuar,
        ]);
        assert.equal(initial.edges.length, 3);

        clock = new Date(Date.parse(b1.createdAt) + NINETY_DAYS_MS + 1_000);
        const afterTtlRes = await fetch(`${baseUrl}/api/illustrations/timeline`);
        const afterTtl = FrameTimelineResponseSchema.parse(await afterTtlRes.json());

        assert.deepEqual(
          afterTtl.nodes.map((node) => node.plate.illustrationId),
          [t1.illustrationId, t2.illustrationId, b2.illustrationId]
        );
        assert.equal(afterTtl.nodes[2]?.plate.parentInteractionId, b1.interactionId);
        assert.deepEqual(afterTtl.edges, [
          {
            parentInteractionId: t1.interactionId,
            childInteractionId: t2.interactionId,
            parentIllustrationId: t1.illustrationId,
            childIllustrationId: t2.illustrationId,
            isBranch: false,
          },
        ]);
        assert.deepEqual(
          afterTtl.nodes[1]?.rawCaptures.map((art) => art.sha256),
          [h2]
        );
      }
    );
  });

  test("Enforces 400 strict single-value query params, 405 Allow: GET, and 500 fail-closed storage corruption with clean 200 recovery", async () => {
    const { repository, t1 } = await seedLineageGraph();
    let fault: "none" | "plate" | "obs" | "art" | "throw" = "none";

    const proxyRepo: GridlockRepository = {
      ...repository,
      listGeneratedIllustrationsByTimeline: async (id) => {
        if (fault === "throw") {
          throw new Error("db down");
        }
        if (fault === "plate") {
          return [{ ...t1, timelineId: "wrong" }] as never;
        }
        return repository.listGeneratedIllustrationsByTimeline(id);
      },
      listObservationsByProject: async (projectNumber) =>
        fault === "obs"
          ? ([{ id: "bad" }] as never)
          : repository.listObservationsByProject(projectNumber),
      getRawCaptureByHash: async (hash) =>
        fault === "art"
          ? ({ sha256: "mismatch" } as never)
          : repository.getRawCaptureByHash(hash),
    };

    await withPlatesServer(
      { repository: proxyRepo, now: () => new Date("2026-11-01T00:00:00.000Z") },
      async (baseUrl) => {
        for (const bad of [
          "?timeline_id=a&timeline_id=b",
          "?timeline_id=%20",
          "?timeline_id=austin%2Fnorth",
          "?timeline_id=..",
          "?timeline_id=.",
          "?foo=1",
        ]) {
          await assertErr(
            fetch(`${baseUrl}/api/illustrations/timeline${bad}`),
            400,
            "invalid_query_parameters"
          );
        }

        const methodErr = await assertErr(
          fetch(`${baseUrl}/api/illustrations/timeline`, { method: "POST" }),
          405,
          "method_not_allowed"
        );
        assert.equal(methodErr.headers.get("allow"), "GET");

        for (const mode of ["plate", "obs", "art", "throw"] as const) {
          fault = mode;
          await assertErr(
            fetch(`${baseUrl}/api/illustrations/timeline`),
            500,
            "frame_timeline_error"
          );
        }

        fault = "none";
        const okRes = await fetch(`${baseUrl}/api/illustrations/timeline`);
        assert.equal(okRes.status, 200);
        const okLineage = FrameTimelineResponseSchema.parse(await okRes.json());
        assert.equal(okLineage.nodes.length, 4);
      }
    );
  });
});

describe("GET /api/illustrations/assets/:illustrationId.webp HTTP Seam (Seam 3 API, Ticket #33 Phase 2)", () => {
  test("Round-trips 200 canonical (immutable) and active branch (no-store) WebP bytes and enforces 404 on missing, expired, blobless, or malformed paths", async () => {
    const { repository, t1, b1, b2 } = await seedLineageGraph();
    let clock = new Date("2026-11-01T00:00:00.000Z");
    let dropBlob = false;
    let readWebpCalls = 0;

    const proxyRepo: GridlockRepository = {
      ...repository,
      readGeneratedIllustrationWebp: async (id) => {
        readWebpCalls += 1;
        return dropBlob ? null : repository.readGeneratedIllustrationWebp(id);
      },
    };

    await withPlatesServer(
      { repository: proxyRepo, now: () => clock },
      async (baseUrl) => {
        const timeline = FrameTimelineResponseSchema.parse(
          await (await fetch(`${baseUrl}/api/illustrations/timeline`)).json()
        );
        assert.equal(timeline.nodes.length, 4);

        for (const node of timeline.nodes) {
          const res = await fetch(`${baseUrl}${node.assetPath}`);
          assert.equal(res.status, 200);
          assert.equal(res.headers.get("content-type"), "image/webp");
          assert.equal(
            res.headers.get("content-length"),
            String(node.plate.byteLength)
          );
          assert.equal(res.headers.get("access-control-allow-origin"), "*");
          assert.equal(
            res.headers.get("cache-control"),
            node.plate.isBranch
              ? "no-store"
              : "public, max-age=31536000, immutable"
          );

          const buf = Buffer.from(await res.arrayBuffer());
          assert.ok(isWebpBuffer(buf));
          assert.equal(
            createHash("sha256").update(buf).digest("hex"),
            node.plate.sha256
          );
        }

        readWebpCalls = 0;
        for (const bad of [
          "unknown_plate.webp",
          "",
          ".webp",
          "foo.png",
          "sub/x.webp",
          "%E0%A4%A.webp",
          "a%2Fb.webp",
          `%20${t1.illustrationId}%20.webp`,
          "..webp",
        ]) {
          assert.equal(
            (await fetch(`${baseUrl}/api/illustrations/assets/${bad}`)).status,
            404
          );
        }
        assert.equal(readWebpCalls, 0);

        dropBlob = true;
        await assertErr(
          fetch(`${baseUrl}/api/illustrations/assets/${t1.illustrationId}.webp`),
          404,
          "illustration_not_found"
        );
        dropBlob = false;

        clock = new Date(Date.parse(b1.createdAt) + NINETY_DAYS_MS + 1_000);
        readWebpCalls = 0;
        assert.equal(
          (await fetch(`${baseUrl}/api/illustrations/assets/${b1.illustrationId}.webp`))
            .status,
          404
        );
        assert.equal(readWebpCalls, 0);
        assert.equal(
          (await fetch(`${baseUrl}/api/illustrations/assets/${t1.illustrationId}.webp`))
            .status,
          200
        );
        assert.equal(
          (await fetch(`${baseUrl}/api/illustrations/assets/${b2.illustrationId}.webp`))
            .status,
          200
        );
      }
    );
  });

  test("Enforces 400 query rejection, 405 Allow: GET, and 500 fail-closed metadata/WebP integrity verification with clean 200 recovery", async () => {
    const { repository, t1 } = await seedLineageGraph();
    const validBuf = (await repository.readGeneratedIllustrationWebp(t1.illustrationId))!;
    const flippedBuf = Buffer.from(validBuf);
    flippedBuf[flippedBuf.byteLength - 1] = (flippedBuf[flippedBuf.byteLength - 1] ?? 0) ^ 0xff;

    assert.ok(isWebpBuffer(flippedBuf));
    assert.equal(flippedBuf.byteLength, t1.byteLength);
    assert.notEqual(
      createHash("sha256").update(flippedBuf).digest("hex"),
      t1.sha256
    );

    let fault:
      | "none"
      | "id_mismatch"
      | "bad_schema"
      | "non_webp"
      | "len_mismatch"
      | "sha_mismatch"
      | "throw" = "none";

    const metaFaults: Record<string, unknown> = {
      id_mismatch: { ...t1, illustrationId: "wrong_id" },
      bad_schema: { illustrationId: t1.illustrationId },
    };
    const blobFaults: Record<string, Buffer> = {
      non_webp: Buffer.alloc(t1.byteLength, 0x42),
      len_mismatch: Buffer.concat([validBuf, Buffer.from([0, 0])]),
      sha_mismatch: flippedBuf,
    };

    let readWebpCalls = 0;
    const proxyRepo: GridlockRepository = {
      ...repository,
      getGeneratedIllustrationById: async (id) => {
        if (fault === "throw") {
          throw new Error("offline");
        }
        if (fault in metaFaults) {
          return metaFaults[fault] as never;
        }
        return repository.getGeneratedIllustrationById(id);
      },
      readGeneratedIllustrationWebp: async (id) => {
        readWebpCalls += 1;
        return fault in blobFaults
          ? blobFaults[fault]!
          : repository.readGeneratedIllustrationWebp(id);
      },
    };

    await withPlatesServer(
      { repository: proxyRepo, now: () => new Date("2026-11-01T00:00:00.000Z") },
      async (baseUrl) => {
        const assetUrl = `${baseUrl}/api/illustrations/assets/${encodeURIComponent(t1.illustrationId)}.webp`;

        await assertErr(
          fetch(`${assetUrl}?unexpected=1`),
          400,
          "invalid_query_parameters"
        );
        const methodErr = await assertErr(
          fetch(assetUrl, { method: "POST" }),
          405,
          "method_not_allowed"
        );
        assert.equal(methodErr.headers.get("allow"), "GET");

        for (const mode of [
          "id_mismatch",
          "bad_schema",
          "non_webp",
          "len_mismatch",
          "sha_mismatch",
          "throw",
        ] as const) {
          fault = mode;
          readWebpCalls = 0;
          const corruptRes = await assertErr(
            fetch(assetUrl),
            500,
            "illustration_asset_error"
          );
          assert.equal(corruptRes.headers.get("cache-control"), "no-store");
          if (mode === "id_mismatch" || mode === "bad_schema") {
            assert.equal(readWebpCalls, 0);
          }
        }

        fault = "none";
        assert.equal((await fetch(assetUrl)).status, 200);
      }
    );
  });

  test("Retired POST /api/illustrations/branch returns 404, CORS narrows to GET, OPTIONS, and unexpired legacy isBranch docs remain readable", async () => {
    const { repository, b1 } = await seedLineageGraph();
    await withPlatesServer(
      { repository, now: () => new Date("2026-11-01T00:00:00.000Z") },
      async (baseUrl) => {
        const branchRes = await fetch(`${baseUrl}/api/illustrations/branch`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            interactionId: b1.parentInteractionId,
            scenarioPrompt: "Retired endpoint check",
          }),
        });
        assert.equal(branchRes.status, 404);
        assert.equal(
          ((await branchRes.json()) as { error: string }).error,
          "not_found"
        );

        const optionsRes = await fetch(`${baseUrl}/api/illustrations/timeline`, {
          method: "OPTIONS",
        });
        assert.equal(optionsRes.status, 204);
        assert.equal(
          optionsRes.headers.get("access-control-allow-methods"),
          "GET, OPTIONS"
        );

        const timelineRes = await fetch(`${baseUrl}/api/illustrations/timeline`);
        assert.equal(timelineRes.status, 200);
        assert.equal(
          timelineRes.headers.get("access-control-allow-methods"),
          "GET, OPTIONS"
        );
        const timeline = FrameTimelineResponseSchema.parse(await timelineRes.json());
        assert.ok(
          timeline.nodes.some((node) => node.plate.illustrationId === b1.illustrationId)
        );

        const legacyAssetRes = await fetch(
          `${baseUrl}/api/illustrations/assets/${encodeURIComponent(b1.illustrationId)}.webp`
        );
        assert.equal(legacyAssetRes.status, 200);
        assert.equal(legacyAssetRes.headers.get("cache-control"), "no-store");
        assert.ok(isWebpBuffer(Buffer.from(await legacyAssetRes.arrayBuffer())));
      }
    );
  });
});


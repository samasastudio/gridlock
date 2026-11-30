import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, test } from "node:test";
import { Firestore, Timestamp } from "@google-cloud/firestore";
import { Storage } from "@google-cloud/storage";
import {
  ARTIFACT_BUCKET_URI,
  ArtifactBucketUriSchema,
  CANONICAL_MILESTONE_LABEL,
  createCorridorBaseCanvasWebp,
  createFirestoreGcsGridlockRepository,
  DEFAULT_EFFICIENCY_SCORECARD,
  DEFAULT_GCP_PROJECT_ID,
  DEFAULT_TDLR_CONNECTOR_CONFIG,
  GeneratedIllustrationSchema,
  NINETY_DAYS_MS,
  ObservationSchema,
  PAINTER_AGENT_MODEL,
  RECENT_RUN_RECORDS_LIMIT,
  recordStageRun,
  RepairChangelogEntrySchema,
  SCENARIO_BRANCH_WATERMARK,
  UnknownConnectorError,
  type GeneratedIllustration,
  type RepairChangelogEntry,
} from "../src/index.ts";
import {
  createFakeFirestore,
  createFakeGcsBucket,
  createStubGcsBucket,
} from "./helpers/fake-firestore-gcs.ts";
import {
  createPainterTestObservations,
  createTestProject,
  createTestRawCapture,
  GZIP_HTML_STUB,
} from "./helpers/fixtures.ts";

function createFakeRepo() {
  const fakeFs = createFakeFirestore();
  const fakeGcs = createFakeGcsBucket();
  const repo = createFirestoreGcsGridlockRepository({
    artifactBucketUri: ARTIFACT_BUCKET_URI,
    firestoreClient: fakeFs.client,
    bucketClient: fakeGcs.bucket,
  });
  return { fakeFs, fakeGcs, repo };
}

function createTestIllustration(
  webpByteLength: number,
  sha: string,
  overrides: Partial<GeneratedIllustration> = {}
): GeneratedIllustration {
  const illustrationId = overrides.illustrationId ?? "plate_corridor_t1";
  const timelineId = overrides.timelineId ?? "texas-corridor-main";
  return GeneratedIllustrationSchema.parse({
    illustrationId,
    timelineId,
    turnNumber: 1,
    model: PAINTER_AGENT_MODEL,
    interactionId: `inter_${illustrationId}`,
    parentInteractionId: null,
    parentIllustrationId: null,
    projectNumbers: ["TABS2027003697"],
    triggeringObservationIds: ["obs_1"],
    rawCaptureHashes: [sha],
    prompt: "Bootstrap corridor",
    storageUri: `${ARTIFACT_BUCKET_URI}/illustrations/${timelineId}/${illustrationId}.webp`,
    mimeType: "image/webp",
    byteLength: webpByteLength,
    sha256: "b".repeat(64),
    isBranch: false,
    epistemicLabel: CANONICAL_MILESTONE_LABEL,
    watermarkText: null,
    createdAt: "2026-10-25T14:00:00.000Z",
    expiresAt: null,
    ...overrides,
  });
}

function buildTestChangelogEntry(
  overrides: Partial<RepairChangelogEntry> = {}
): RepairChangelogEntry {
  return RepairChangelogEntrySchema.parse({
    id: "repair_tdlr-tabs_v2_eeeeeeee",
    connectorId: "tdlr-tabs",
    previousVersion: 1,
    promotedVersion: 2,
    quarantinedArtifactHash: "e".repeat(64),
    brokenInvariants: ["document: Missing detailContainerSelector"],
    selectorDiffs: [
      {
        field: "detailContainerSelector",
        before: ".project-details",
        after: ".project-details, .tabs-project-details-v2",
      },
    ],
    rootCauseSummary: "TDLR detail container updated",
    historicalFixturesTested: 1,
    historicalFixturesPassed: 1,
    totalFixturesVerified: 2,
    anomalyDetectedAt: "2026-10-26T18:00:00.000Z",
    patchPromotedAt: "2026-10-26T18:00:05.000Z",
    mttrMs: 5_000,
    interactionId: "inter_repair_v2",
    repairTokensUsed: 200,
    estimatedRepairCostUsd: 0.0005,
    subsequentDeterministicRunsServed: 0,
    expiresAt: null,
    ...overrides,
  });
}

describe("Firestore + GCS GridlockRepository Adapter (Ticket #11 Slice 3)", () => {
  test("Happy Path (Slice 3a): connector defaults/status, Project upsert/list, and Observation chronological ordering", async () => {
    const fakeFs = createFakeFirestore();
    const bucketClient = createStubGcsBucket();
    const repo = createFirestoreGcsGridlockRepository({
      artifactBucketUri: ARTIFACT_BUCKET_URI,
      firestoreClient: fakeFs.client,
      bucketClient,
    });

    const initial = await repo.getActiveConnectorConfig("tdlr-tabs");
    assert.deepEqual(initial, DEFAULT_TDLR_CONNECTOR_CONFIG);

    const degraded = await repo.setConnectorStatus(
      "tdlr-tabs",
      "selector_anomaly",
      "2026-11-30T03:00:00.000Z"
    );
    assert.equal(degraded.status, "selector_anomaly");
    assert.equal(
      (await repo.getActiveConnectorConfig("tdlr-tabs")).status,
      "selector_anomaly"
    );

    const project = createTestProject("TABS2027003697", "a".repeat(64));
    await repo.upsertProject(project);
    assert.deepEqual(await repo.getProjectByNumber("TABS2027003697"), project);
    assert.equal(await repo.getProjectByNumber("TABS2027999999"), null);
    assert.deepEqual(await repo.listProjects(), [project]);

    const { milestoneObs: earlyObs } = createPainterTestObservations();
    const lateObs = {
      ...earlyObs,
      id: "obs_TABS2027003697_late",
      rawCaptureHash: "b".repeat(64),
      observedAt: "2026-10-28T14:00:00.000Z",
      status: "Construction Complete",
    };

    await repo.appendObservation(lateObs);
    await repo.appendObservation(earlyObs);
    await repo.appendObservation({ ...earlyObs });
    const observations = await repo.listObservationsByProject("TABS2027003697");
    assert.deepEqual(
      observations.map((obs) => obs.id),
      [earlyObs.id, lateObs.id]
    );
  });

  test("Sad Path (Slice 3a): rejects mismatched bucketClient, unknown/invalid doc IDs, identity mismatches, and observation collisions", async () => {
    const fakeFs = createFakeFirestore();
    const bucketClient = createStubGcsBucket("gridlock-artifacts");

    assert.throws(
      () =>
        createFirestoreGcsGridlockRepository({
          artifactBucketUri: "gs://other-bucket",
          firestoreClient: fakeFs.client,
          bucketClient,
        }),
      /does not match/
    );

    const repo = createFirestoreGcsGridlockRepository({
      artifactBucketUri: ARTIFACT_BUCKET_URI,
      firestoreClient: fakeFs.client,
      bucketClient,
    });

    const invalidIds = ["", ".", "..", "foo/bar", "a/b/c", "__reserved__"];
    for (const badId of ["unknown-connector", ...invalidIds]) {
      await assert.rejects(
        () => repo.getActiveConnectorConfig(badId),
        UnknownConnectorError
      );
      await assert.rejects(
        () =>
          repo.setConnectorStatus(
            badId,
            "blocked_by_waf",
            "2026-11-30T03:00:00.000Z"
          ),
        UnknownConnectorError
      );
    }

    const { milestoneObs } = createPainterTestObservations();
    for (const invalidId of invalidIds) {
      assert.equal(await repo.getProjectByNumber(invalidId), null);
      await assert.rejects(() =>
        repo.appendObservation({ ...milestoneObs, id: invalidId })
      );
    }

    await repo.appendObservation(milestoneObs);
    await assert.rejects(
      () =>
        repo.appendObservation({
          ...milestoneObs,
          status: "Conflicting Status",
        }),
      /already exists with conflicting fields/
    );
    const storedObs = await repo.listObservationsByProject(
      milestoneObs.projectNumber
    );
    assert.deepEqual(storedObs, [milestoneObs]);

    const mismatched = createTestProject("TABS2027009999", "a".repeat(64));
    fakeFs.store.set("projects", new Map([["TABS2027003697", mismatched]]));
    await assert.rejects(
      () => repo.getProjectByNumber("TABS2027003697"),
      /identity mismatch/
    );
  });

  test("Happy Path (Slice 3b): RawCapture and GeneratedIllustration serialize non-null expiresAt as Firestore Timestamp, round-trip GCS blobs, and pin metadata without re-uploading .gz bytes", async () => {
    const fakeFs = createFakeFirestore();
    const fakeGcs = createFakeGcsBucket();
    const repo = createFirestoreGcsGridlockRepository({
      artifactBucketUri: ARTIFACT_BUCKET_URI,
      firestoreClient: fakeFs.client,
      bucketClient: fakeGcs.bucket,
    });

    const sha = "a".repeat(64);
    const ttlIso = "2027-01-24T18:00:00.000Z";
    const capture = createTestRawCapture(sha, "TABS2027003697", {
      expiresAt: ttlIso,
      referencedByMilestone: false,
    });
    await repo.saveRawCapture(capture, GZIP_HTML_STUB);

    const storedRaw = fakeFs.store.get("raw_captures")?.get(sha);
    assert.ok(storedRaw?.expiresAt instanceof Timestamp);
    assert.equal(storedRaw.expiresAt.toDate().toISOString(), ttlIso);
    assert.deepEqual(await repo.getRawCaptureByHash(sha), capture);
    assert.deepEqual(await repo.readArtifactGzip(sha), GZIP_HTML_STUB);
    assert.equal(fakeGcs.blobs.get(`artifacts/${sha}.gz`)?.contentType, "application/gzip");

    const savesBeforePin = fakeGcs.saveCount();
    const pinned = await repo.updateRawCaptureMetadata(sha, (existing) => ({
      ...existing,
      referencedByMilestone: true,
      expiresAt: null,
    }));
    assert.equal(pinned?.expiresAt, null);
    assert.equal(pinned?.referencedByMilestone, true);
    assert.equal(fakeFs.store.get("raw_captures")?.get(sha)?.expiresAt, null);
    assert.equal(fakeGcs.saveCount(), savesBeforePin);
    assert.equal(await repo.updateRawCaptureMetadata("f".repeat(64), (e) => e), null);
    assert.deepEqual(await repo.updateRawCaptureMetadata(sha, () => null), pinned);

    const webp = createCorridorBaseCanvasWebp("firestore-gcs-slice-3b");
    const canonical = createTestIllustration(webp.byteLength, sha, {
      interactionId: "inter_canon_1",
    });
    const otherTimeline = createTestIllustration(webp.byteLength, sha, {
      illustrationId: "plate_west_t1",
      timelineId: "west-corridor",
      createdAt: "2026-10-25T15:00:00.000Z",
    });
    const branch = createTestIllustration(webp.byteLength, sha, {
      illustrationId: "branch_corridor_t2",
      turnNumber: 2,
      interactionId: "inter_branch_2",
      parentInteractionId: "inter_canon_1",
      parentIllustrationId: "plate_corridor_t1",
      storageUri: `${ARTIFACT_BUCKET_URI}/branches/ephemeral/texas-corridor-main/branch_corridor_t2.webp`,
      isBranch: true,
      scenarioPrompt: "Simulate +500MW substation",
      epistemicLabel: SCENARIO_BRANCH_WATERMARK,
      watermarkText: SCENARIO_BRANCH_WATERMARK,
      createdAt: "2026-10-26T14:00:00.000Z",
      expiresAt: ttlIso,
    });

    await repo.saveGeneratedIllustration(branch, webp);
    await repo.saveGeneratedIllustration(otherTimeline, webp);
    await repo.saveGeneratedIllustration(canonical, webp);

    const illustrationsCol = fakeFs.store.get("generated_illustrations");
    assert.ok(illustrationsCol?.get(branch.illustrationId)?.expiresAt instanceof Timestamp);
    assert.equal(illustrationsCol?.get(canonical.illustrationId)?.expiresAt, null);
    assert.deepEqual(await repo.getGeneratedIllustrationById(branch.illustrationId), branch);
    assert.deepEqual(await repo.getGeneratedIllustrationByInteractionId("inter_branch_2"), branch);
    const scopedList = await repo.listGeneratedIllustrationsByTimeline("texas-corridor-main");
    assert.deepEqual(
      scopedList.map((item) => item.illustrationId),
      [canonical.illustrationId, branch.illustrationId]
    );
    const allList = await repo.listGeneratedIllustrationsByTimeline();
    assert.deepEqual(
      allList.map((item) => item.illustrationId),
      [canonical.illustrationId, otherTimeline.illustrationId, branch.illustrationId]
    );
    assert.deepEqual(await repo.readGeneratedIllustrationWebp(canonical.illustrationId), webp);
  });

  test("Sad Path (Slice 3b): handles GCS 404 vs 500, rejects mismatched buckets, invalid paths/doc IDs, and sha256 changes, and fails closed on corrupted stored docs", async () => {
    const fakeFs = createFakeFirestore();
    const fakeGcs = createFakeGcsBucket("gridlock-artifacts");
    const repo = createFirestoreGcsGridlockRepository({
      artifactBucketUri: ARTIFACT_BUCKET_URI,
      firestoreClient: fakeFs.client,
      bucketClient: fakeGcs.bucket,
    });

    const sha = "c".repeat(64);
    await assert.rejects(
      () =>
        repo.saveRawCapture(
          createTestRawCapture(sha, "TABS2027003697", {
            storageUri: `gs://wrong-bucket/artifacts/${sha}.gz`,
          }),
          GZIP_HTML_STUB
        ),
      /does not match configured bucket/
    );
    assert.equal(fakeGcs.saveCount(), 0);
    assert.equal(await repo.getRawCaptureByHash(sha), null);

    const capture = createTestRawCapture(sha, "TABS2027003697");
    await repo.saveRawCapture(capture, GZIP_HTML_STUB);
    const badTransitions: Array<[Partial<typeof capture>, RegExp]> = [
      [{ sha256: "d".repeat(64) }, /changed sha256/],
      [
        { storageUri: `gs://wrong-bucket/artifacts/${sha}.gz` },
        /does not match configured bucket/,
      ],
      [
        { storageUri: `${ARTIFACT_BUCKET_URI}/artifacts/../${sha}.gz` },
        /Invalid GCS object path/,
      ],
    ];
    for (const [patch, pattern] of badTransitions) {
      await assert.rejects(
        () =>
          repo.updateRawCaptureMetadata(sha, (existing) => ({
            ...existing,
            ...patch,
          })),
        pattern
      );
    }
    assert.deepEqual(await repo.getRawCaptureByHash(sha), capture);

    fakeGcs.blobs.delete(`artifacts/${sha}.gz`);
    assert.equal(await repo.readArtifactGzip(sha), null);

    fakeGcs.setNextDownloadError(
      Object.assign(new Error("GCS backend unavailable"), { code: 500 })
    );
    await assert.rejects(() => repo.readArtifactGzip(sha), /GCS backend unavailable/);

    const webp = createCorridorBaseCanvasWebp("firestore-gcs-slice-3b-sad");
    const savesBeforeBadIllustration = fakeGcs.saveCount();
    await assert.rejects(
      () =>
        repo.saveGeneratedIllustration(
          createTestIllustration(webp.byteLength, sha, {
            illustrationId: "plate_wrong_bucket",
            storageUri:
              "gs://wrong-bucket/illustrations/texas-corridor-main/plate_wrong_bucket.webp",
          }),
          webp
        ),
      /does not match configured bucket/
    );
    await assert.rejects(
      () =>
        repo.saveGeneratedIllustration(
          createTestIllustration(webp.byteLength, sha, {
            illustrationId: "__reserved__",
          }),
          webp
        ),
      /Invalid Firestore GeneratedIllustration document ID/
    );
    assert.equal(fakeGcs.saveCount(), savesBeforeBadIllustration);
    assert.equal(await repo.getGeneratedIllustrationById("plate_wrong_bucket"), null);
    assert.equal(
      fakeFs.store.get("generated_illustrations")?.has("__reserved__") ?? false,
      false
    );

    const validIllustration = createTestIllustration(webp.byteLength, sha);
    await repo.saveGeneratedIllustration(validIllustration, webp);
    fakeGcs.blobs.delete("illustrations/texas-corridor-main/plate_corridor_t1.webp");
    assert.equal(await repo.readGeneratedIllustrationWebp("plate_corridor_t1"), null);

    fakeGcs.setNextDownloadError(
      Object.assign(new Error("GCS illustration read failed"), { code: 500 })
    );
    await assert.rejects(
      () => repo.readGeneratedIllustrationWebp("plate_corridor_t1"),
      /GCS illustration read failed/
    );

    for (const badId of ["foo/bar", ".."]) {
      fakeFs.store.get("raw_captures")?.set(badId, capture);
      fakeFs.store.get("generated_illustrations")?.set(badId, validIllustration);
      assert.equal(await repo.getRawCaptureByHash(badId), null);
      assert.equal(await repo.updateRawCaptureMetadata(badId, (e) => e), null);
      assert.equal(await repo.readArtifactGzip(badId), null);
      assert.equal(await repo.getGeneratedIllustrationById(badId), null);
      assert.equal(await repo.readGeneratedIllustrationWebp(badId), null);
    }

    fakeFs.store.get("raw_captures")?.set(sha, { ...capture, expiresAt: 12345 });
    await assert.rejects(() => repo.getRawCaptureByHash(sha));
  });

  test("Happy Path (Slice 3c): transactional recordRunRecord, bounded chronological listRunRecords, and promoteConnectorConfig without .gz re-upload", async () => {
    const { fakeGcs, repo } = createFakeRepo();

    const quarantineHash = "e".repeat(64);
    const quarantined = createTestRawCapture(quarantineHash, "TABS2027003697", {
      storageUri: `${ARTIFACT_BUCKET_URI}/quarantine/${quarantineHash}.gz`,
      expiresAt: "2027-01-24T18:00:00.000Z",
      referencedByMilestone: false,
    });
    await repo.saveRawCapture(quarantined, GZIP_HTML_STUB);
    const savesBeforePromotion = fakeGcs.saveCount();

    const changelogEntry = buildTestChangelogEntry({
      quarantinedArtifactHash: quarantineHash,
    });

    await repo.promoteConnectorConfig(
      { ...DEFAULT_TDLR_CONNECTOR_CONFIG, version: 2 },
      changelogEntry,
      ({ currentScorecard, quarantinedArtifact }) => ({
        updatedScorecard: {
          ...currentScorecard,
          averageRepairMttrMs: 5_000,
          updatedAt: changelogEntry.patchPromotedAt,
        },
        promotedArtifact: quarantinedArtifact
          ? { ...quarantinedArtifact, referencedByMilestone: true, expiresAt: null }
          : null,
      })
    );

    assert.equal(fakeGcs.saveCount(), savesBeforePromotion);
    assert.equal((await repo.getRawCaptureByHash(quarantineHash))?.expiresAt, null);
    assert.equal((await repo.getActiveConnectorConfig("tdlr-tabs")).version, 2);

    const anchorMs = Date.parse("2026-10-27T00:00:00.000Z");
    for (let idx = 0; idx < 55; idx += 1) {
      const startedAt = new Date(anchorMs + idx * 1_000);
      await recordStageRun(
        {
          stage: "tdlr_ingest",
          connectorId: "tdlr-tabs",
          execution_mode: "deterministic",
          status: "ingested",
          rawByteLength: 400,
          tokensUsed: 0,
          naiveTokensAvoided: 100,
          startedAt,
          endedAt: new Date(startedAt.getTime() + 10),
        },
        { repository: repo }
      );
    }

    const bounded = await repo.listRunRecords();
    assert.equal(bounded.length, RECENT_RUN_RECORDS_LIMIT);
    assert.ok(
      bounded[0]!.recordedAt < bounded[bounded.length - 1]!.recordedAt,
      "Expected ascending chronological order"
    );
    assert.equal((await repo.listRunRecords({ limit: 5 })).length, 5);
    assert.equal((await repo.listRunRecords({ limit: 0 })).length, 0);
    assert.equal(
      (await repo.listRunRecords({ executionMode: "agentic" })).length,
      0
    );

    const scorecard = await repo.getEfficiencyScorecard({ limit: 5 });
    assert.equal(scorecard.totalRunsCount, 55);
    assert.equal(scorecard.subsequentDeterministicRunsServed, 55);
    assert.equal(scorecard.recentRuns.length, 5);
    const changelog = await repo.listRepairChangelog("tdlr-tabs");
    assert.equal(changelog[0]?.subsequentDeterministicRunsServed, 55);
  });

  test("Sad Path (Slice 3c): throwing or invalid transaction callbacks leave Firestore state unchanged with zero partial writes", async () => {
    const { repo } = createFakeRepo();

    const startedAt = new Date("2026-10-27T03:00:00.000Z");
    const { run } = await recordStageRun(
      {
        stage: "tdlr_ingest",
        connectorId: "tdlr-tabs",
        execution_mode: "deterministic",
        status: "aborted",
        rawByteLength: 400,
        tokensUsed: 0,
        naiveTokensAvoided: 0,
        startedAt,
        endedAt: new Date(startedAt.getTime() + 10),
      },
      { repository: repo }
    );
    const before = await repo.getEfficiencyScorecard();

    await assert.rejects(
      () =>
        repo.recordRunRecord(run, () => {
          throw new Error("Transaction boom");
        }),
      /Transaction boom/
    );
    await assert.rejects(
      () =>
        repo.recordRunRecord(run, ({ currentScorecard }) => ({
          updatedScorecard: {
            ...currentScorecard,
            scorecardId: "wrong_scorecard_id",
          },
        })),
      /identity mismatch/
    );
    await assert.rejects(
      () =>
        repo.recordRunRecord(
          { ...run, runId: "bad/run/id" },
          ({ currentScorecard }) => ({ updatedScorecard: currentScorecard })
        ),
      /Invalid Firestore run_records document ID/
    );
    assert.deepEqual(await repo.getEfficiencyScorecard(), before);
    assert.equal((await repo.listRunRecords()).length, 1);

    const v2Config = { ...DEFAULT_TDLR_CONNECTOR_CONFIG, version: 2 };
    await assert.rejects(
      () =>
        repo.promoteConnectorConfig(
          v2Config,
          buildTestChangelogEntry({
            id: "repair_tdlr-tabs_v2_11111111",
            quarantinedArtifactHash: "1".repeat(64),
            interactionId: "inter_fail",
          }),
          ({ currentScorecard }) => ({
            updatedScorecard: currentScorecard,
            promotedArtifact: createTestRawCapture("1".repeat(64), "TABS2027003697"),
          })
        ),
      /missing quarantined RawCapture/
    );

    const badBucketHash = "2".repeat(64);
    const badBucketCapture = createTestRawCapture(badBucketHash, "TABS2027003697", {
      storageUri: `${ARTIFACT_BUCKET_URI}/quarantine/${badBucketHash}.gz`,
      expiresAt: "2027-01-24T18:00:00.000Z",
      referencedByMilestone: false,
    });
    await repo.saveRawCapture(badBucketCapture, GZIP_HTML_STUB);
    await assert.rejects(
      () =>
        repo.promoteConnectorConfig(
          v2Config,
          buildTestChangelogEntry({
            id: "repair_tdlr-tabs_v2_22222222",
            quarantinedArtifactHash: badBucketHash,
          }),
          ({ currentScorecard, quarantinedArtifact }) => ({
            updatedScorecard: currentScorecard,
            promotedArtifact: {
              ...quarantinedArtifact!,
              storageUri: `gs://wrong-bucket/quarantine/${badBucketHash}.gz`,
              expiresAt: null,
            },
          })
        ),
      /does not match configured bucket/
    );
    assert.equal(
      (await repo.getRawCaptureByHash(badBucketHash))?.expiresAt,
      badBucketCapture.expiresAt
    );
    assert.equal((await repo.getActiveConnectorConfig("tdlr-tabs")).version, 1);
    assert.equal((await repo.listRepairChangelog()).length, 0);
  });

  test(
    "Smoke Step 3: live Firestore + GCS round-trip for Project, Observation, RawCapture (.gz + Timestamp TTL), GeneratedIllustration (.webp), and RunRecord (opt-in via LIVE_GCP_TEST=1)",
    { skip: process.env.LIVE_GCP_TEST !== "1" },
    async () => {
      const nonce = randomBytes(4).toString("hex");
      const projectId =
        process.env.GCP_PROJECT_ID?.trim() || DEFAULT_GCP_PROJECT_ID;
      const artifactBucketUri = ArtifactBucketUriSchema.parse(
        process.env.GRIDLOCK_ARTIFACT_BUCKET_URI?.trim() || undefined
      );
      const bucketName = artifactBucketUri.slice("gs://".length);
      const scorecardId = `efficiency_scorecard_smoke_${nonce}`;
      const projectNumber = `TABS9999${Number.parseInt(nonce.slice(0, 4), 16) % 10000}`;
      const sha = nonce.repeat(8);
      const timelineId = `smoke-gcp-${nonce}`;
      const illustrationId = `plate_${timelineId}_t1`;
      const obsId = `obs_${projectNumber}_${nonce}`;

      const repo = createFirestoreGcsGridlockRepository({
        projectId,
        artifactBucketUri,
        initialScorecard: { ...DEFAULT_EFFICIENCY_SCORECARD, scorecardId },
      });
      const firestore = new Firestore({ projectId });
      const bucket = new Storage({ projectId }).bucket(bucketName);
      const createdRunIds: string[] = [];

      try {
        const capture = createTestRawCapture(sha, projectNumber, {
          storageUri: `${artifactBucketUri}/artifacts/${sha}.gz`,
          expiresAt: new Date(Date.now() + NINETY_DAYS_MS).toISOString(),
          referencedByMilestone: false,
        });
        await repo.saveRawCapture(capture, GZIP_HTML_STUB);
        const liveRawSnap = await firestore
          .collection("raw_captures")
          .doc(sha)
          .get();
        assert.ok(liveRawSnap.data()?.expiresAt instanceof Timestamp);
        assert.deepEqual(await repo.getRawCaptureByHash(sha), capture);
        assert.deepEqual(await repo.readArtifactGzip(sha), GZIP_HTML_STUB);

        const pinned = await repo.updateRawCaptureMetadata(sha, (existing) => ({
          ...existing,
          referencedByMilestone: true,
          expiresAt: null,
        }));
        assert.equal(pinned?.expiresAt, null);

        const project = createTestProject(projectNumber, sha);
        await repo.upsertProject(project);
        assert.deepEqual(await repo.getProjectByNumber(projectNumber), project);

        const obs = ObservationSchema.parse({
          id: obsId,
          projectNumber,
          rawCaptureHash: sha,
          observedAt: "2026-11-30T03:30:00.000Z",
          status: "Project Registered",
          estimatedCostUsd: 80_000_000,
          squareFootage: 180_000,
          scopeOfWork: "Smoke Step 3 verification",
          isMilestone: true,
        });
        await repo.appendObservation(obs);
        assert.deepEqual(await repo.listObservationsByProject(projectNumber), [obs]);

        const webp = createCorridorBaseCanvasWebp(`smoke-${nonce}`);
        const plate = createTestIllustration(webp.byteLength, sha, {
          illustrationId,
          timelineId,
          interactionId: `inter_smoke_${nonce}`,
          projectNumbers: [projectNumber],
          triggeringObservationIds: [obsId],
          prompt: "Smoke Step 3 illustration",
          storageUri: `${artifactBucketUri}/illustrations/${timelineId}/${illustrationId}.webp`,
          sha256: sha,
          createdAt: "2026-11-30T03:30:00.000Z",
        });
        await repo.saveGeneratedIllustration(plate, webp);
        assert.deepEqual(
          await repo.getGeneratedIllustrationById(illustrationId),
          plate
        );
        assert.deepEqual(
          await repo.listGeneratedIllustrationsByTimeline(timelineId),
          [plate]
        );
        assert.deepEqual(await repo.readGeneratedIllustrationWebp(illustrationId), webp);

        const startedAt = new Date();
        const { run, scorecard } = await recordStageRun(
          {
            stage: "tdlr_ingest",
            projectNumber,
            rawCaptureHash: sha,
            execution_mode: "deterministic",
            status: "ingested",
            rawByteLength: 256,
            tokensUsed: 0,
            naiveTokensAvoided: 64,
            startedAt,
            endedAt: new Date(startedAt.getTime() + 15),
          },
          { repository: repo }
        );
        createdRunIds.push(run.runId);
        assert.equal(scorecard.totalRunsCount, 1);

        const readRuns = await repo.listRunRecords({
          limit: RECENT_RUN_RECORDS_LIMIT,
          executionMode: "deterministic",
        });
        assert.ok(readRuns.some((entry) => entry.runId === run.runId));
        const readScorecard = await repo.getEfficiencyScorecard({
          limit: RECENT_RUN_RECORDS_LIMIT,
        });
        assert.equal(readScorecard.totalRunsCount, 1);
      } finally {
        await Promise.allSettled([
          firestore.collection("projects").doc(projectNumber).delete(),
          firestore.collection("observations").doc(obsId).delete(),
          firestore.collection("raw_captures").doc(sha).delete(),
          firestore.collection("generated_illustrations").doc(illustrationId).delete(),
          firestore.collection("efficiency_scorecard").doc(scorecardId).delete(),
          ...createdRunIds.map((id) =>
            firestore.collection("run_records").doc(id).delete()
          ),
          bucket.file(`artifacts/${sha}.gz`).delete({ ignoreNotFound: true }),
          bucket
            .file(`illustrations/${timelineId}/${illustrationId}.webp`)
            .delete({ ignoreNotFound: true }),
        ]);
      }
    }
  );
});

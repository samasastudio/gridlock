import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Timestamp } from "@google-cloud/firestore";
import {
  ARTIFACT_BUCKET_URI,
  CANONICAL_MILESTONE_LABEL,
  createCorridorBaseCanvasWebp,
  createFirestoreGcsGridlockRepository,
  DEFAULT_TDLR_CONNECTOR_CONFIG,
  GeneratedIllustrationSchema,
  PAINTER_AGENT_MODEL,
  SCENARIO_BRANCH_WATERMARK,
  UnknownConnectorError,
  type GeneratedIllustration,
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
});

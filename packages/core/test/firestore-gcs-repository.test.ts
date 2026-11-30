import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ARTIFACT_BUCKET_URI,
  createFirestoreGcsGridlockRepository,
  DEFAULT_TDLR_CONNECTOR_CONFIG,
  UnknownConnectorError,
} from "../src/index.ts";
import {
  createFakeFirestore,
  createStubGcsBucket,
} from "./helpers/fake-firestore-gcs.ts";
import {
  createPainterTestObservations,
  createTestProject,
} from "./helpers/fixtures.ts";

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
});

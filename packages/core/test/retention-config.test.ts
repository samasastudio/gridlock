import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  ARTIFACT_BUCKET_URI,
  CANONICAL_EXEMPT_FIRESTORE_COLLECTIONS,
  CANONICAL_MILESTONE_LABEL,
  GeneratedIllustrationSchema,
  NINETY_DAYS_MS,
  PAINTER_AGENT_MODEL,
  RETENTION_TTL_DAYS,
  RawCaptureSchema,
  SCENARIO_BRANCH_WATERMARK,
  TTL_ENABLED_FIRESTORE_COLLECTIONS,
  validateRetentionSpineConfig,
} from "../src/index.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

function loadRepoRetentionInputs() {
  return {
    firebaseConfig: JSON.parse(readFileSync(join(REPO_ROOT, "firebase.json"), "utf-8")) as unknown,
    firestoreRules: readFileSync(join(REPO_ROOT, "firestore.rules"), "utf-8"),
    firestoreIndexes: JSON.parse(readFileSync(join(REPO_ROOT, "firestore.indexes.json"), "utf-8")) as unknown,
    gcsLifecycle: JSON.parse(readFileSync(join(REPO_ROOT, "infra", "gcs-lifecycle.json"), "utf-8")) as unknown,
  };
}

describe("Retention Spine Config Validator (Ticket #11 Slice 2a)", () => {
  test("Happy Path: real repository firebase.json, firestore.rules, firestore.indexes.json, and infra/gcs-lifecycle.json pass", () => {
    assert.equal(NINETY_DAYS_MS, RETENTION_TTL_DAYS * 24 * 60 * 60 * 1000);
    const result = validateRetentionSpineConfig(loadRepoRetentionInputs());
    assert.deepEqual(result, { ok: true, violations: [] });
  });

  test("Happy Path (Milestone Exemption): RawCapture and canonical GeneratedIllustration keep expiresAt: null while Scenario Branches require 90-day TTL", () => {
    const sha = "a".repeat(64);
    const milestoneCapture = RawCaptureSchema.parse({
      sha256: sha,
      connectorId: "tdlr-tabs",
      sourceUrl: "https://www.tdlr.texas.gov/TABS/Search/Project/TABS2027003697",
      contentType: "text/html",
      rawByteLength: 256,
      compressedByteLength: 128,
      storageUri: `${ARTIFACT_BUCKET_URI}/artifacts/${sha}.gz`,
      capturedAt: "2026-10-25T14:00:00.000Z",
      expiresAt: null,
      referencedByMilestone: true,
    });
    assert.equal(milestoneCapture.expiresAt, null);

    const canonicalPlate = GeneratedIllustrationSchema.parse({
      illustrationId: "plate_corridor_t1",
      timelineId: "texas-corridor-main",
      turnNumber: 1,
      model: PAINTER_AGENT_MODEL,
      interactionId: "inter_1",
      parentInteractionId: null,
      parentIllustrationId: null,
      projectNumbers: ["TABS2027003697"],
      triggeringObservationIds: ["obs_1"],
      rawCaptureHashes: [sha],
      prompt: "Paint corridor",
      storageUri: `${ARTIFACT_BUCKET_URI}/illustrations/texas-corridor-main/plate_corridor_t1.webp`,
      mimeType: "image/webp",
      byteLength: 1024,
      sha256: sha,
      isBranch: false,
      epistemicLabel: CANONICAL_MILESTONE_LABEL,
      watermarkText: null,
      createdAt: "2026-10-25T14:00:00.000Z",
      expiresAt: null,
    });
    assert.equal(canonicalPlate.expiresAt, null);

    assert.equal(
      GeneratedIllustrationSchema.safeParse({
        ...canonicalPlate,
        illustrationId: "branch_corridor_t2",
        isBranch: true,
        scenarioPrompt: "What if?",
        epistemicLabel: SCENARIO_BRANCH_WATERMARK,
        watermarkText: SCENARIO_BRANCH_WATERMARK,
        storageUri: `${ARTIFACT_BUCKET_URI}/branches/ephemeral/texas-corridor-main/branch_corridor_t2.webp`,
        expiresAt: null,
      }).success,
      false
    );
  });

  test("Sad Path (Firestore TTL protection): rejects TTL on canonical collections, missing/duplicate TTL on TTL collections, wrong fieldPath, or missing composite indexes", () => {
    const base = loadRepoRetentionInputs();
    const baseIndexes = base.firestoreIndexes as {
      indexes: Array<{ collectionGroup: string; queryScope: string; fields: Array<{ fieldPath: string; order: string }> }>;
      fieldOverrides: Array<{ collectionGroup: string; fieldPath: string; ttl?: boolean; indexes: unknown[] }>;
    };

    for (const collectionGroup of CANONICAL_EXEMPT_FIRESTORE_COLLECTIONS) {
      const res = validateRetentionSpineConfig({
        ...base,
        firestoreIndexes: {
          ...baseIndexes,
          fieldOverrides: [
            ...baseIndexes.fieldOverrides,
            { collectionGroup, fieldPath: "expiresAt", ttl: true, indexes: [] },
          ],
        },
      });
      assert.equal(res.ok, false, `Expected canonical collection ${collectionGroup} with ttl: true to fail`);
      assert.ok(res.violations.some((v) => v.includes(collectionGroup)));
    }

    for (const col of TTL_ENABLED_FIRESTORE_COLLECTIONS) {
      const missingTtl = validateRetentionSpineConfig({
        ...base,
        firestoreIndexes: {
          ...baseIndexes,
          fieldOverrides: baseIndexes.fieldOverrides.filter((e) => e.collectionGroup !== col),
        },
      });
      assert.equal(missingTtl.ok, false, `Expected missing ${col}.expiresAt TTL to fail`);

      const duplicateTtl = validateRetentionSpineConfig({
        ...base,
        firestoreIndexes: {
          ...baseIndexes,
          fieldOverrides: [
            ...baseIndexes.fieldOverrides,
            { collectionGroup: col, fieldPath: "expiresAt", ttl: true, indexes: [] },
          ],
        },
      });
      assert.equal(duplicateTtl.ok, false, `Expected duplicate ${col}.expiresAt TTL to fail`);
    }

    const wrongFieldPath = validateRetentionSpineConfig({
      ...base,
      firestoreIndexes: {
        ...baseIndexes,
        fieldOverrides: [
          { collectionGroup: "raw_captures", fieldPath: "capturedAt", ttl: true, indexes: [] },
          { collectionGroup: "generated_illustrations", fieldPath: "expiresAt", ttl: true, indexes: [] },
        ],
      },
    });
    assert.equal(wrongFieldPath.ok, false);

    const missingComposite = validateRetentionSpineConfig({
      ...base,
      firestoreIndexes: {
        ...baseIndexes,
        indexes: baseIndexes.indexes.slice(1),
      },
    });
    assert.equal(missingComposite.ok, false);
  });

  test("Sad Path (GCS Lifecycle protection): rejects canonical prefixes, bucket-wide wipes, leading slashes, wrong age, lowercase/non-Delete actions, and extra condition keys", () => {
    const base = loadRepoRetentionInputs();
    const invalidLifecycles = [
      { lifecycle: { rule: [{ action: { type: "Delete" }, condition: { age: 90, matchesPrefix: ["artifacts/", "quarantine/", "branches/ephemeral/"] } }] } },
      { lifecycle: { rule: [{ action: { type: "Delete" }, condition: { age: 90, matchesPrefix: ["illustrations/", "quarantine/", "branches/ephemeral/"] } }] } },
      { lifecycle: { rule: [{ action: { type: "Delete" }, condition: { age: 90 } }] } },
      { lifecycle: { rule: [{ action: { type: "Delete" }, condition: { age: 90, matchesPrefix: ["/quarantine/", "branches/ephemeral/"] } }] } },
      { lifecycle: { rule: [{ action: { type: "Delete" }, condition: { age: 30, matchesPrefix: ["quarantine/", "branches/ephemeral/"] } }] } },
      { lifecycle: { rule: [{ action: { type: "Delete" }, condition: { age: 90, matchesPrefix: ["quarantine/"] } }] } },
      { lifecycle: { rule: [{ action: { type: "delete" }, condition: { age: 90, matchesPrefix: ["quarantine/", "branches/ephemeral/"] } }] } },
      {
        lifecycle: {
          rule: [
            { action: { type: "Delete" }, condition: { age: 90, matchesPrefix: ["quarantine/", "branches/ephemeral/"] } },
            { action: { type: "SetStorageClass" }, condition: { age: 30, matchesPrefix: ["artifacts/"] } },
          ],
        },
      },
      { lifecycle: { rule: [{ action: { type: "Delete" }, condition: { age: 90, matchesPrefix: ["quarantine/", "branches/ephemeral/"], createdBefore: "2026-01-01" } }] } },
      { lifecycle: { rule: [{ action: { type: "Delete" }, condition: { age: 90, matchesPrefix: ["quarantine/", "branches/ephemeral/"], matchesSuffix: [".gz"] } }] } },
    ];

    for (const gcsLifecycle of invalidLifecycles) {
      const res = validateRetentionSpineConfig({ ...base, gcsLifecycle });
      assert.equal(res.ok, false);
    }
  });

  test("Sad Path (Firestore Rules & firebase.json): rejects permissive rules, missing rules_version/deny-all, or misconfigured firebase.json", () => {
    const base = loadRepoRetentionInputs();

    const permissive = validateRetentionSpineConfig({
      ...base,
      firestoreRules: `rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    match /{document=**} {\n      allow read: if true;\n      allow read, write: if false;\n    }\n  }\n}`,
    });
    assert.equal(permissive.ok, false);

    const missingVersion = validateRetentionSpineConfig({
      ...base,
      firestoreRules: `service cloud.firestore {\n  match /databases/{database}/documents {\n    match /{document=**} {\n      allow read, write: if false;\n    }\n  }\n}`,
    });
    assert.equal(missingVersion.ok, false);

    const missingDenyAll = validateRetentionSpineConfig({
      ...base,
      firestoreRules: `rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n  }\n}`,
    });
    assert.equal(missingDenyAll.ok, false);

    const badFirebase = validateRetentionSpineConfig({
      ...base,
      firebaseConfig: {
        firestore: { database: "other-db", rules: "firestore.rules", indexes: "firestore.indexes.json" },
      },
    });
    assert.equal(badFirebase.ok, false);
  });
});

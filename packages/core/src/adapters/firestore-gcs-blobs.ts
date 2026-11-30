import type { Buffer } from "node:buffer";
import {
  GeneratedIllustrationSchema,
  RawCaptureSchema,
  type GeneratedIllustration,
  type GridlockRepository,
  type RawCapture,
  type RawCaptureMetadataTransition,
} from "../interfaces/index.ts";
import {
  assertStoredIdentity,
  assertValidFirestoreDocId,
  FIRESTORE_COLLECTIONS,
  isValidFirestoreDocId,
  parseGcsStorageUri,
  parseRawCaptureDoc,
  serializeTtlDoc,
  withNormalizedExpiresAt,
  type FirestoreClientLike,
  type GcsBucketLike,
} from "./firestore-gcs-helpers.ts";

type BlobRepositoryMethods = Pick<
  GridlockRepository,
  | "getRawCaptureByHash"
  | "saveRawCapture"
  | "updateRawCaptureMetadata"
  | "readArtifactGzip"
  | "saveGeneratedIllustration"
  | "getGeneratedIllustrationById"
  | "getGeneratedIllustrationByInteractionId"
  | "listGeneratedIllustrationsByTimeline"
  | "readGeneratedIllustrationWebp"
>;

function isGcsNotFoundError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const candidate = error as Record<string, unknown>;
  return (
    candidate.code === 404 ||
    candidate.code === "404" ||
    candidate.statusCode === 404
  );
}

function parseIllustrationDoc(
  data: Record<string, unknown> | undefined
): GeneratedIllustration {
  return GeneratedIllustrationSchema.parse(withNormalizedExpiresAt(data));
}

export function createFirestoreGcsBlobMethods(deps: {
  firestore: FirestoreClientLike;
  bucket: GcsBucketLike;
  bucketName: string;
}): BlobRepositoryMethods {
  const { firestore, bucket, bucketName } = deps;

  const saveBlobAndDoc = async <
    T extends { storageUri: string; expiresAt: string | null },
  >(
    entity: string,
    collectionName: string,
    docId: string,
    doc: T,
    blob: Buffer,
    contentType: string
  ): Promise<void> => {
    assertValidFirestoreDocId(entity, docId);
    const objectPath = parseGcsStorageUri(doc.storageUri, bucketName);
    await bucket.file(objectPath).save(blob, {
      contentType,
      resumable: false,
    });
    await firestore
      .collection(collectionName)
      .doc(docId)
      .set(serializeTtlDoc(doc));
  };

  const downloadGcsObject = async (
    storageUri: string
  ): Promise<Buffer | null> => {
    const objectPath = parseGcsStorageUri(storageUri, bucketName);
    try {
      const [buffer] = await bucket.file(objectPath).download();
      return buffer;
    } catch (error: unknown) {
      if (isGcsNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  };

  return {
    async getRawCaptureByHash(sha256: string): Promise<RawCapture | null> {
      if (!isValidFirestoreDocId(sha256)) {
        return null;
      }
      const snap = await firestore
        .collection(FIRESTORE_COLLECTIONS.rawCaptures)
        .doc(sha256)
        .get();
      return snap.exists ? parseRawCaptureDoc(sha256, snap.data()) : null;
    },

    async saveRawCapture(
      artifact: RawCapture,
      gzipBuffer: Buffer
    ): Promise<void> {
      const validated = RawCaptureSchema.parse(artifact);
      await saveBlobAndDoc(
        "RawCapture",
        FIRESTORE_COLLECTIONS.rawCaptures,
        validated.sha256,
        validated,
        gzipBuffer,
        "application/gzip"
      );
    },

    async updateRawCaptureMetadata(
      sha256: string,
      transition: RawCaptureMetadataTransition
    ): Promise<RawCapture | null> {
      if (!isValidFirestoreDocId(sha256)) {
        return null;
      }
      const docRef = firestore
        .collection(FIRESTORE_COLLECTIONS.rawCaptures)
        .doc(sha256);
      return firestore.runTransaction(async (tx) => {
        const snap = await tx.getDoc(docRef);
        if (!snap.exists) {
          return null;
        }
        const existing = parseRawCaptureDoc(sha256, snap.data());
        const nextMetadata = transition(structuredClone(existing));
        if (nextMetadata === null) {
          return existing;
        }
        const validated = RawCaptureSchema.parse(nextMetadata);
        if (validated.sha256 !== sha256) {
          throw new Error(
            `RawCapture metadata transition changed sha256 from ${sha256} to ${validated.sha256}`
          );
        }
        parseGcsStorageUri(validated.storageUri, bucketName);
        tx.set(docRef, serializeTtlDoc(validated));
        return validated;
      });
    },

    async readArtifactGzip(sha256: string): Promise<Buffer | null> {
      const capture = await this.getRawCaptureByHash(sha256);
      return capture ? downloadGcsObject(capture.storageUri) : null;
    },

    async saveGeneratedIllustration(
      illustration: GeneratedIllustration,
      webpBuffer: Buffer
    ): Promise<void> {
      const validated = GeneratedIllustrationSchema.parse(illustration);
      await saveBlobAndDoc(
        "GeneratedIllustration",
        FIRESTORE_COLLECTIONS.generatedIllustrations,
        validated.illustrationId,
        validated,
        webpBuffer,
        "image/webp"
      );
    },

    async getGeneratedIllustrationById(
      illustrationId: string
    ): Promise<GeneratedIllustration | null> {
      if (!isValidFirestoreDocId(illustrationId)) {
        return null;
      }
      const snap = await firestore
        .collection(FIRESTORE_COLLECTIONS.generatedIllustrations)
        .doc(illustrationId)
        .get();
      if (!snap.exists) {
        return null;
      }
      const parsed = parseIllustrationDoc(snap.data());
      assertStoredIdentity(
        "GeneratedIllustration",
        illustrationId,
        parsed.illustrationId
      );
      return parsed;
    },

    async getGeneratedIllustrationByInteractionId(
      interactionId: string
    ): Promise<GeneratedIllustration | null> {
      const snap = await firestore
        .collection(FIRESTORE_COLLECTIONS.generatedIllustrations)
        .where("interactionId", "==", interactionId)
        .limit(1)
        .get();
      const first = snap.docs[0];
      if (!first) {
        return null;
      }
      const parsed = parseIllustrationDoc(first.data());
      assertStoredIdentity(
        "GeneratedIllustration",
        interactionId,
        parsed.interactionId
      );
      return parsed;
    },

    async listGeneratedIllustrationsByTimeline(
      timelineId?: string
    ): Promise<GeneratedIllustration[]> {
      const base = firestore.collection(
        FIRESTORE_COLLECTIONS.generatedIllustrations
      );
      const scoped = timelineId
        ? base.where("timelineId", "==", timelineId)
        : base;
      const snap = await scoped
        .orderBy("turnNumber", "asc")
        .orderBy("createdAt", "asc")
        .get();
      return snap.docs.map((doc) => {
        const parsed = parseIllustrationDoc(doc.data());
        if (timelineId) {
          assertStoredIdentity(
            "GeneratedIllustration",
            timelineId,
            parsed.timelineId
          );
        }
        return parsed;
      });
    },

    async readGeneratedIllustrationWebp(
      illustrationId: string
    ): Promise<Buffer | null> {
      const illustration =
        await this.getGeneratedIllustrationById(illustrationId);
      return illustration ? downloadGcsObject(illustration.storageUri) : null;
    },
  };
}

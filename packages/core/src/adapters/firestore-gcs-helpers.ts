import { Buffer } from "node:buffer";
import {
  Timestamp,
  type DocumentReference,
  type Firestore,
  type Query,
} from "@google-cloud/firestore";
import type { Bucket } from "@google-cloud/storage";
import {
  ConnectorConfigSchema,
  RawCaptureSchema,
  type CANONICAL_EXEMPT_FIRESTORE_COLLECTIONS,
  type ConnectorConfig,
  type RawCapture,
  type TTL_ENABLED_FIRESTORE_COLLECTIONS,
} from "../interfaces/index.ts";

type FirestoreCollectionName =
  | (typeof CANONICAL_EXEMPT_FIRESTORE_COLLECTIONS)[number]
  | (typeof TTL_ENABLED_FIRESTORE_COLLECTIONS)[number];

export const FIRESTORE_COLLECTIONS = {
  projects: "projects",
  observations: "observations",
  rawCaptures: "raw_captures",
  generatedIllustrations: "generated_illustrations",
  connectorConfigs: "connector_configs",
  repairChangelog: "repair_changelog",
  runRecords: "run_records",
  efficiencyScorecard: "efficiency_scorecard",
} as const satisfies Record<string, FirestoreCollectionName>;

const INVALID_FIRESTORE_DOC_ID_RE = /^(?:\.{1,2}|__.*__)$/;
const MAX_FIRESTORE_DOC_ID_BYTES = 1_500;

export function isValidFirestoreDocId(id: string): boolean {
  return (
    id.length > 0 &&
    Buffer.byteLength(id, "utf-8") <= MAX_FIRESTORE_DOC_ID_BYTES &&
    !id.includes("/") &&
    !INVALID_FIRESTORE_DOC_ID_RE.test(id)
  );
}

export function assertValidFirestoreDocId(entity: string, id: string): void {
  if (!isValidFirestoreDocId(id)) {
    throw new Error(`Invalid Firestore ${entity} document ID "${id}"`);
  }
}

export interface FirestoreDocSnapshotLike {
  readonly exists: boolean;
  data(): Record<string, unknown> | undefined;
}

export interface FirestoreQuerySnapshotLike {
  readonly docs: readonly FirestoreDocSnapshotLike[];
}

export interface FirestoreQueryLike {
  where(
    field: string,
    op: "==",
    value: string | number | boolean
  ): FirestoreQueryLike;
  orderBy(field: string, direction?: "asc" | "desc"): FirestoreQueryLike;
  limit(limit: number): FirestoreQueryLike;
  get(): Promise<FirestoreQuerySnapshotLike>;
}

export interface FirestoreDocRefLike {
  readonly id: string;
  get(): Promise<FirestoreDocSnapshotLike>;
  set(data: Record<string, unknown>): Promise<unknown>;
}

export interface FirestoreCollectionLike extends FirestoreQueryLike {
  doc(id: string): FirestoreDocRefLike;
}

export interface FirestoreTransactionLike {
  getDoc(ref: FirestoreDocRefLike): Promise<FirestoreDocSnapshotLike>;
  getQuery(query: FirestoreQueryLike): Promise<FirestoreQuerySnapshotLike>;
  set(ref: FirestoreDocRefLike, data: Record<string, unknown>): void;
}

export interface FirestoreClientLike {
  collection(name: string): FirestoreCollectionLike;
  runTransaction<T>(
    fn: (tx: FirestoreTransactionLike) => Promise<T>
  ): Promise<T>;
}

export interface GcsFileLike {
  save(
    data: Buffer,
    options: { contentType: string; resumable: false }
  ): Promise<void>;
  download(): Promise<[Buffer]>;
}

export interface GcsBucketLike {
  readonly name: string;
  file(objectPath: string): GcsFileLike;
}

const rawDocRefs = new WeakMap<FirestoreDocRefLike, DocumentReference>();
const rawQueries = new WeakMap<FirestoreQueryLike, Query>();

function wrapDocSnapshot(snap: {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}): FirestoreDocSnapshotLike {
  return {
    exists: snap.exists,
    data: () => snap.data(),
  };
}

function wrapQuery(query: Query): FirestoreQueryLike {
  const wrapped: FirestoreQueryLike = {
    where: (field, op, value) => wrapQuery(query.where(field, op, value)),
    orderBy: (field, direction) => wrapQuery(query.orderBy(field, direction)),
    limit: (limit) => wrapQuery(query.limit(limit)),
    get: async () => {
      const snap = await query.get();
      return { docs: snap.docs.map((doc) => wrapDocSnapshot(doc)) };
    },
  };
  rawQueries.set(wrapped, query);
  return wrapped;
}

function wrapDocRef(ref: DocumentReference): FirestoreDocRefLike {
  const wrapped: FirestoreDocRefLike = {
    id: ref.id,
    get: async () => wrapDocSnapshot(await ref.get()),
    set: (data) => ref.set(data),
  };
  rawDocRefs.set(wrapped, ref);
  return wrapped;
}

function requireRawDocRef(ref: FirestoreDocRefLike): DocumentReference {
  const raw = rawDocRefs.get(ref);
  if (!raw) {
    throw new Error(`Unrecognized Firestore document ref "${ref.id}"`);
  }
  return raw;
}

export function wrapFirestoreSdk(firestore: Firestore): FirestoreClientLike {
  return {
    collection: (name: string): FirestoreCollectionLike => {
      const col = firestore.collection(name);
      const base = wrapQuery(col);
      const wrapped: FirestoreCollectionLike = {
        ...base,
        doc: (id: string) => wrapDocRef(col.doc(id)),
      };
      rawQueries.set(wrapped, col);
      return wrapped;
    },
    runTransaction: <T>(
      fn: (tx: FirestoreTransactionLike) => Promise<T>
    ): Promise<T> =>
      firestore.runTransaction((tx) =>
        fn({
          getDoc: async (ref) =>
            wrapDocSnapshot(await tx.get(requireRawDocRef(ref))),
          getQuery: async (query) => {
            const raw = rawQueries.get(query);
            if (!raw) {
              throw new Error("Unrecognized Firestore query handle");
            }
            const snap = await tx.get(raw);
            return { docs: snap.docs.map((doc) => wrapDocSnapshot(doc)) };
          },
          set: (ref, data) => {
            tx.set(requireRawDocRef(ref), data);
          },
        })
      ),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function stripUndefinedFields<T extends Record<string, unknown>>(
  record: T
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).flatMap(([key, value]) => {
      if (value === undefined) {
        return [];
      }
      if (Array.isArray(value)) {
        const cleaned = value.map((item: unknown) =>
          isPlainObject(item) ? stripUndefinedFields(item) : item
        );
        return [[key, cleaned]];
      }
      if (isPlainObject(value)) {
        return [[key, stripUndefinedFields(value)]];
      }
      return [[key, value]];
    })
  );
}

export function assertStoredIdentity(
  entity: string,
  expected: string,
  actual: string
): void {
  if (actual !== expected) {
    throw new Error(
      `Stored ${entity} identity mismatch: expected "${expected}", got "${actual}"`
    );
  }
}

export function resolveConnectorDoc(
  connectorId: string,
  snap: FirestoreDocSnapshotLike | null,
  initialConfig: ConnectorConfig
): ConnectorConfig | null {
  if (snap?.exists) {
    const parsed = ConnectorConfigSchema.parse(snap.data());
    assertStoredIdentity("ConnectorConfig", connectorId, parsed.connectorId);
    return parsed;
  }
  return connectorId === initialConfig.connectorId
    ? structuredClone(initialConfig)
    : null;
}

export function wrapGcsBucketSdk(bucket: Bucket): GcsBucketLike {
  return {
    name: bucket.name,
    file: (objectPath: string): GcsFileLike => {
      const file = bucket.file(objectPath);
      return {
        save: (data, options) => file.save(data, options),
        download: async () => {
          const [buffer] = await file.download();
          return [buffer];
        },
      };
    },
  };
}

function serializeExpiresAt(expiresAt: string | null): Timestamp | null {
  if (expiresAt === null) {
    return null;
  }
  const parsedMs = Date.parse(expiresAt);
  if (!Number.isFinite(parsedMs)) {
    throw new Error(`Invalid ISO-8601 expiresAt timestamp: "${expiresAt}"`);
  }
  return Timestamp.fromMillis(parsedMs);
}

function normalizeExpiresAt(value: unknown): unknown {
  if (value === null || typeof value === "string") {
    return value;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? value : value.toISOString();
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "toDate" in value &&
    typeof (value as { toDate?: unknown }).toDate === "function"
  ) {
    const date = (value as { toDate: () => unknown }).toDate();
    if (date instanceof Date && !Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  }
  return value;
}

export function withNormalizedExpiresAt(
  data: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  return data !== undefined
    ? { ...data, expiresAt: normalizeExpiresAt(data.expiresAt) }
    : undefined;
}

export function serializeTtlDoc<T extends { expiresAt: string | null }>(
  doc: T
): Record<string, unknown> {
  return stripUndefinedFields({
    ...doc,
    expiresAt: serializeExpiresAt(doc.expiresAt),
  });
}

export function parseRawCaptureDoc(
  sha256: string,
  data: Record<string, unknown> | undefined
): RawCapture {
  const parsed = RawCaptureSchema.parse(withNormalizedExpiresAt(data));
  assertStoredIdentity("RawCapture", sha256, parsed.sha256);
  return parsed;
}

export function parseGcsStorageUri(
  storageUri: string,
  expectedBucketName: string
): string {
  if (!storageUri.startsWith("gs://")) {
    throw new Error(`Expected gs:// storageUri, got "${storageUri}"`);
  }
  const remainder = storageUri.slice("gs://".length);
  const slashIndex = remainder.indexOf("/");
  if (slashIndex <= 0) {
    throw new Error(`GCS storageUri missing object path: "${storageUri}"`);
  }
  const bucketName = remainder.slice(0, slashIndex);
  const objectPath = remainder.slice(slashIndex + 1);
  if (bucketName !== expectedBucketName) {
    throw new Error(
      `GCS storageUri bucket "${bucketName}" does not match configured bucket "${expectedBucketName}"`
    );
  }
  if (
    objectPath.length === 0 ||
    objectPath.startsWith("/") ||
    objectPath
      .split("/")
      .some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    throw new Error(`Invalid GCS object path in storageUri: "${storageUri}"`);
  }
  return objectPath;
}

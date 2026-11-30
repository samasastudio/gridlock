import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import type {
  FirestoreClientLike,
  FirestoreCollectionLike,
  FirestoreDocRefLike,
  FirestoreDocSnapshotLike,
  FirestoreQueryLike,
  FirestoreQuerySnapshotLike,
  GcsBucketLike,
} from "../../src/index.ts";

interface FakeQuerySpec {
  collectionName: string;
  filters: Array<{ field: string; value: string | number | boolean }>;
  orders: Array<{ field: string; direction: "asc" | "desc" }>;
  limitCount?: number;
}

const INVALID_DOC_ID_RE = /^(?:\.{1,2}|__.*__)$/;

function assertValidFakeDocId(id: string): void {
  if (id.length === 0 || id.includes("/") || INVALID_DOC_ID_RE.test(id)) {
    throw new Error(
      `Value for argument "documentPath" is not a valid resource path: "${id}"`
    );
  }
}

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") {
    return a - b;
  }
  return String(a ?? "").localeCompare(String(b ?? ""));
}

export function createFakeFirestore(): {
  client: FirestoreClientLike;
  store: Map<string, Map<string, Record<string, unknown>>>;
} {
  const store = new Map<string, Map<string, Record<string, unknown>>>();
  const docMeta = new WeakMap<
    FirestoreDocRefLike,
    { collectionName: string; id: string }
  >();
  const queryMeta = new WeakMap<FirestoreQueryLike, FakeQuerySpec>();

  const getColMap = (name: string) => {
    const existing = store.get(name);
    if (existing) return existing;
    const created = new Map<string, Record<string, unknown>>();
    store.set(name, created);
    return created;
  };

  const snapFromData = (
    data: Record<string, unknown> | undefined
  ): FirestoreDocSnapshotLike => ({
    exists: data !== undefined,
    data: () => (data ? { ...data } : undefined),
  });

  const runQuery = (spec: FakeQuerySpec): FirestoreQuerySnapshotLike => {
    const rows = Array.from(store.get(spec.collectionName)?.values() ?? []);
    const filtered = rows.filter((row) =>
      spec.filters.every((filter) => row[filter.field] === filter.value)
    );
    const sorted = [...filtered].sort((left, right) => {
      for (const order of spec.orders) {
        const cmp = compareValues(left[order.field], right[order.field]);
        if (cmp !== 0) return order.direction === "desc" ? -cmp : cmp;
      }
      return 0;
    });
    const sliced =
      spec.limitCount !== undefined ? sorted.slice(0, spec.limitCount) : sorted;
    return { docs: sliced.map((row) => snapFromData(row)) };
  };

  const makeQuery = (spec: FakeQuerySpec): FirestoreQueryLike => {
    const query: FirestoreQueryLike = {
      where: (field, _op, value) =>
        makeQuery({ ...spec, filters: [...spec.filters, { field, value }] }),
      orderBy: (field, direction = "asc") =>
        makeQuery({ ...spec, orders: [...spec.orders, { field, direction }] }),
      limit: (limitCount) => makeQuery({ ...spec, limitCount }),
      get: async () => runQuery(spec),
    };
    queryMeta.set(query, spec);
    return query;
  };

  const makeDocRef = (
    collectionName: string,
    id: string
  ): FirestoreDocRefLike => {
    assertValidFakeDocId(id);
    const ref: FirestoreDocRefLike = {
      id,
      get: async () => snapFromData(store.get(collectionName)?.get(id)),
      set: async (data) => {
        getColMap(collectionName).set(id, { ...data });
      },
    };
    docMeta.set(ref, { collectionName, id });
    return ref;
  };

  const client: FirestoreClientLike = {
    collection: (name: string): FirestoreCollectionLike => {
      const spec: FakeQuerySpec = {
        collectionName: name,
        filters: [],
        orders: [],
      };
      const col: FirestoreCollectionLike = {
        ...makeQuery(spec),
        doc: (id: string) => makeDocRef(name, id),
      };
      queryMeta.set(col, spec);
      return col;
    },
    runTransaction: async <T>(
      fn: Parameters<FirestoreClientLike["runTransaction"]>[0]
    ): Promise<T> => {
      let wrote = false;
      const pendingWrites: Array<{
        collectionName: string;
        id: string;
        data: Record<string, unknown>;
      }> = [];
      const result = (await fn({
        getDoc: async (ref) => {
          assert.equal(wrote, false, "Transactions require reads before writes");
          const meta = docMeta.get(ref);
          assert.ok(meta, "Unknown FirestoreDocRefLike");
          return snapFromData(store.get(meta.collectionName)?.get(meta.id));
        },
        getQuery: async (query) => {
          assert.equal(wrote, false, "Transactions require reads before writes");
          const spec = queryMeta.get(query);
          assert.ok(spec, "Unknown FirestoreQueryLike");
          return runQuery(spec);
        },
        set: (ref, data) => {
          wrote = true;
          const meta = docMeta.get(ref);
          assert.ok(meta, "Unknown FirestoreDocRefLike");
          pendingWrites.push({
            collectionName: meta.collectionName,
            id: meta.id,
            data: { ...data },
          });
        },
      })) as T;
      for (const write of pendingWrites) {
        getColMap(write.collectionName).set(write.id, write.data);
      }
      return result;
    },
  };

  return { client, store };
}

export function createStubGcsBucket(name = "gridlock-artifacts"): GcsBucketLike {
  return {
    name,
    file: () => ({
      save: async () => {
        throw new Error("Stub GCS bucket does not support save");
      },
      download: async () => {
        throw new Error("Stub GCS bucket does not support download");
      },
    }),
  };
}

export function createFakeGcsBucket(name = "gridlock-artifacts"): {
  bucket: GcsBucketLike;
  blobs: Map<string, { buffer: Buffer; contentType: string }>;
  saveCount: () => number;
  setNextDownloadError: (err: unknown) => void;
} {
  const blobs = new Map<string, { buffer: Buffer; contentType: string }>();
  let saves = 0;
  let nextDownloadError: unknown = null;

  const bucket: GcsBucketLike = {
    name,
    file: (objectPath) => ({
      save: async (data, options) => {
        saves += 1;
        blobs.set(objectPath, {
          buffer: Buffer.from(data),
          contentType: options.contentType,
        });
      },
      download: async () => {
        if (nextDownloadError !== null) {
          const err = nextDownloadError;
          nextDownloadError = null;
          throw err;
        }
        const entry = blobs.get(objectPath);
        if (!entry) {
          throw Object.assign(new Error(`No such object: ${objectPath}`), {
            code: 404,
          });
        }
        return [Buffer.from(entry.buffer)];
      },
    }),
  };

  return {
    bucket,
    blobs,
    saveCount: () => saves,
    setNextDownloadError: (err) => {
      nextDownloadError = err;
    },
  };
}

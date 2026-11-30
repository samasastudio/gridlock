import { Firestore } from "@google-cloud/firestore";
import { Storage } from "@google-cloud/storage";
import {
  ArtifactBucketUriSchema,
  ConnectorConfigSchema,
  DEFAULT_EFFICIENCY_SCORECARD,
  DEFAULT_GCP_PROJECT_ID,
  DEFAULT_TDLR_CONNECTOR_CONFIG,
  EfficiencyScorecardSchema,
  ObservationSchema,
  ProjectSchema,
  UnknownConnectorError,
  type ConnectorConfig,
  type ConnectorStatus,
  type EfficiencyScorecard,
  type GridlockRepository,
  type Observation,
  type Project,
} from "../interfaces/index.ts";
import { createFirestoreGcsBlobMethods } from "./firestore-gcs-blobs.ts";
import { createFirestoreGcsTransactionMethods } from "./firestore-gcs-transactions.ts";
import {
  assertStoredIdentity,
  assertValidFirestoreDocId,
  FIRESTORE_COLLECTIONS,
  isValidFirestoreDocId,
  resolveConnectorDoc,
  stripUndefinedFields,
  wrapFirestoreSdk,
  wrapGcsBucketSdk,
  type FirestoreClientLike,
  type GcsBucketLike,
} from "./firestore-gcs-helpers.ts";

export interface FirestoreGcsRepositoryOptions {
  projectId?: string;
  databaseId?: string;
  artifactBucketUri?: string;
  initialConfig?: ConnectorConfig;
  initialScorecard?: EfficiencyScorecard;
  firestoreClient?: FirestoreClientLike;
  bucketClient?: GcsBucketLike;
}

export function createFirestoreGcsGridlockRepository(
  options: FirestoreGcsRepositoryOptions = {}
): GridlockRepository {
  const artifactBucketUri = ArtifactBucketUriSchema.parse(
    options.artifactBucketUri
  );
  const bucketName = artifactBucketUri.slice("gs://".length);
  const initialConfig = ConnectorConfigSchema.parse(
    options.initialConfig ?? DEFAULT_TDLR_CONNECTOR_CONFIG
  );
  const initialScorecard = EfficiencyScorecardSchema.parse(
    options.initialScorecard ?? DEFAULT_EFFICIENCY_SCORECARD
  );

  if (options.bucketClient && options.bucketClient.name !== bucketName) {
    throw new Error(
      `Configured bucketClient "${options.bucketClient.name}" does not match artifactBucketUri bucket "${bucketName}"`
    );
  }

  const projectId = options.projectId?.trim() || DEFAULT_GCP_PROJECT_ID;
  const firestore =
    options.firestoreClient ??
    wrapFirestoreSdk(
      new Firestore({
        projectId,
        ...(options.databaseId !== undefined
          ? { databaseId: options.databaseId }
          : {}),
        ignoreUndefinedProperties: true,
      })
    );
  const bucket =
    options.bucketClient ??
    wrapGcsBucketSdk(new Storage({ projectId }).bucket(bucketName));

  return {
    ...createFirestoreGcsBlobMethods({ firestore, bucket, bucketName }),
    ...createFirestoreGcsTransactionMethods({
      firestore,
      bucketName,
      initialConfig,
      initialScorecard,
    }),
    async getActiveConnectorConfig(
      connectorId: string
    ): Promise<ConnectorConfig> {
      if (!isValidFirestoreDocId(connectorId)) {
        throw new UnknownConnectorError(connectorId);
      }

      const snap = await firestore
        .collection(FIRESTORE_COLLECTIONS.connectorConfigs)
        .doc(connectorId)
        .get();
      const resolved = resolveConnectorDoc(connectorId, snap, initialConfig);
      if (!resolved) {
        throw new UnknownConnectorError(connectorId);
      }
      return resolved;
    },

    async setConnectorStatus(
      connectorId: string,
      status: ConnectorStatus,
      updatedAt: string
    ): Promise<ConnectorConfig> {
      if (!isValidFirestoreDocId(connectorId)) {
        throw new UnknownConnectorError(connectorId);
      }

      const docRef = firestore
        .collection(FIRESTORE_COLLECTIONS.connectorConfigs)
        .doc(connectorId);
      return firestore.runTransaction(async (tx) => {
        const snap = await tx.getDoc(docRef);
        const existing = resolveConnectorDoc(connectorId, snap, initialConfig);
        if (!existing) {
          throw new UnknownConnectorError(connectorId);
        }
        const updated = ConnectorConfigSchema.parse({
          ...existing,
          status,
          updatedAt,
        });
        tx.set(docRef, stripUndefinedFields(updated));
        return updated;
      });
    },

    async getProjectByNumber(projectNumber: string): Promise<Project | null> {
      if (!isValidFirestoreDocId(projectNumber)) {
        return null;
      }

      const snap = await firestore
        .collection(FIRESTORE_COLLECTIONS.projects)
        .doc(projectNumber)
        .get();
      if (!snap.exists) {
        return null;
      }
      const parsed = ProjectSchema.parse(snap.data());
      assertStoredIdentity("Project", projectNumber, parsed.projectNumber);
      return parsed;
    },

    async upsertProject(project: Project): Promise<void> {
      const validated = ProjectSchema.parse(project);
      assertValidFirestoreDocId("Project", validated.projectNumber);
      await firestore
        .collection(FIRESTORE_COLLECTIONS.projects)
        .doc(validated.projectNumber)
        .set(stripUndefinedFields(validated));
    },

    async appendObservation(observation: Observation): Promise<void> {
      const validated = ObservationSchema.parse(observation);
      assertValidFirestoreDocId("Observation", validated.id);
      const docRef = firestore
        .collection(FIRESTORE_COLLECTIONS.observations)
        .doc(validated.id);
      const serialized = stripUndefinedFields(validated);

      await firestore.runTransaction(async (tx) => {
        const snap = await tx.getDoc(docRef);
        if (snap.exists) {
          const existing = ObservationSchema.parse(snap.data());
          if (
            JSON.stringify(stripUndefinedFields(existing)) ===
            JSON.stringify(serialized)
          ) {
            return;
          }
          throw new Error(
            `Observation "${validated.id}" already exists with conflicting fields`
          );
        }
        tx.set(docRef, serialized);
      });
    },

    async listObservationsByProject(
      projectNumber: string
    ): Promise<Observation[]> {
      const snap = await firestore
        .collection(FIRESTORE_COLLECTIONS.observations)
        .where("projectNumber", "==", projectNumber)
        .orderBy("observedAt", "asc")
        .get();
      return snap.docs.map((doc) => {
        const parsed = ObservationSchema.parse(doc.data());
        assertStoredIdentity("Observation", projectNumber, parsed.projectNumber);
        return parsed;
      });
    },

    async listProjects(): Promise<Project[]> {
      const snap = await firestore
        .collection(FIRESTORE_COLLECTIONS.projects)
        .get();
      return snap.docs.map((doc) => ProjectSchema.parse(doc.data()));
    },
  };
}

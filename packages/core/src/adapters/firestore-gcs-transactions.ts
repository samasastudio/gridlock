import {
  ConnectorConfigSchema,
  EfficiencyScorecardSchema,
  RawCaptureSchema,
  RECENT_RUN_RECORDS_LIMIT,
  RepairChangelogEntrySchema,
  RunRecordSchema,
  type ConnectorConfig,
  type ConnectorPromotionTransition,
  type EfficiencyScorecard,
  type GridlockRepository,
  type RecordRunTransition,
  type RepairChangelogEntry,
  type RunRecord,
  type ScorecardQueryOptions,
} from "../interfaces/index.ts";
import {
  assertStoredIdentity,
  assertValidFirestoreDocId,
  FIRESTORE_COLLECTIONS,
  isValidFirestoreDocId,
  parseGcsStorageUri,
  parseRawCaptureDoc,
  resolveConnectorDoc,
  serializeTtlDoc,
  stripUndefinedFields,
  type FirestoreClientLike,
  type FirestoreDocSnapshotLike,
} from "./firestore-gcs-helpers.ts";

type TransactionRepositoryMethods = Pick<
  GridlockRepository,
  | "recordRunRecord"
  | "getEfficiencyScorecard"
  | "listRunRecords"
  | "promoteConnectorConfig"
  | "listRepairChangelog"
>;

function parseMatchingChangelog(
  data: Record<string, unknown> | undefined,
  config: ConnectorConfig
): RepairChangelogEntry {
  const parsed = RepairChangelogEntrySchema.parse(data);
  assertStoredIdentity(
    "RepairChangelogEntry",
    config.connectorId,
    parsed.connectorId
  );
  assertStoredIdentity(
    "RepairChangelogEntry",
    String(config.version),
    String(parsed.promotedVersion)
  );
  return parsed;
}

function resolveRunLimit(options?: ScorecardQueryOptions): number {
  const rawLimit = options?.limit ?? RECENT_RUN_RECORDS_LIMIT;
  return Number.isFinite(rawLimit)
    ? Math.floor(rawLimit)
    : RECENT_RUN_RECORDS_LIMIT;
}

export function createFirestoreGcsTransactionMethods(deps: {
  firestore: FirestoreClientLike;
  bucketName: string;
  initialConfig: ConnectorConfig;
  initialScorecard: EfficiencyScorecard;
}): TransactionRepositoryMethods {
  const { firestore, bucketName, initialConfig, initialScorecard } = deps;
  const col = (key: keyof typeof FIRESTORE_COLLECTIONS) =>
    firestore.collection(FIRESTORE_COLLECTIONS[key]);
  const docRef = (key: keyof typeof FIRESTORE_COLLECTIONS, id: string) => {
    assertValidFirestoreDocId(FIRESTORE_COLLECTIONS[key], id);
    return col(key).doc(id);
  };

  const scorecardRef = docRef(
    "efficiencyScorecard",
    initialScorecard.scorecardId
  );
  const scorecardId = scorecardRef.id;

  const parseValidatedScorecard = (data: unknown): EfficiencyScorecard => {
    const parsed = EfficiencyScorecardSchema.parse(data);
    assertStoredIdentity("EfficiencyScorecard", scorecardId, parsed.scorecardId);
    return parsed;
  };

  const parseScorecardOrDefault = (
    snap: FirestoreDocSnapshotLike
  ): EfficiencyScorecard =>
    snap.exists
      ? parseValidatedScorecard(snap.data())
      : structuredClone(initialScorecard);

  const listRunRecords = async (
    options?: ScorecardQueryOptions
  ): Promise<RunRecord[]> => {
    const limit = resolveRunLimit(options);
    if (limit <= 0) {
      return [];
    }
    const base = col("runRecords");
    const scoped = options?.executionMode
      ? base.where("execution_mode", "==", options.executionMode)
      : base;
    const snap = await scoped
      .orderBy("recordedAt", "desc")
      .limit(limit)
      .get();
    return snap.docs.map((doc) => RunRecordSchema.parse(doc.data())).reverse();
  };

  return {
    async recordRunRecord(
      run: RunRecord,
      transition: RecordRunTransition
    ): Promise<EfficiencyScorecard> {
      const validatedRun = RunRecordSchema.parse(run);
      const runRef = docRef("runRecords", validatedRun.runId);
      const recentRunsQuery = col("runRecords")
        .orderBy("recordedAt", "desc")
        .limit(RECENT_RUN_RECORDS_LIMIT);
      const connectorId = validatedRun.connectorId;
      const connectorRef =
        connectorId && isValidFirestoreDocId(connectorId)
          ? col("connectorConfigs").doc(connectorId)
          : null;

      return firestore.runTransaction(async (tx) => {
        const [scorecardSnap, recentRunsSnap, connectorSnap] =
          await Promise.all([
            tx.getDoc(scorecardRef),
            tx.getQuery(recentRunsQuery),
            connectorRef ? tx.getDoc(connectorRef) : Promise.resolve(null),
          ]);

        const currentScorecard = parseScorecardOrDefault(scorecardSnap);
        const recentRuns = recentRunsSnap.docs
          .map((doc) => RunRecordSchema.parse(doc.data()))
          .reverse();
        const activeConfig =
          connectorId === undefined
            ? null
            : resolveConnectorDoc(connectorId, connectorSnap, initialConfig);

        const activePromoted =
          activeConfig && activeConfig.version > 1 ? activeConfig : null;
        const changelogSnap = activePromoted
          ? await tx.getQuery(
              col("repairChangelog")
                .where("connectorId", "==", activePromoted.connectorId)
                .where("promotedVersion", "==", activePromoted.version)
                .limit(1)
            )
          : null;
        const rawChangelogDoc = changelogSnap?.docs[0];
        const matchingChangelogEntry =
          rawChangelogDoc && activePromoted
            ? parseMatchingChangelog(rawChangelogDoc.data(), activePromoted)
            : null;

        const transitionResult = transition({
          currentScorecard: structuredClone(currentScorecard),
          recentRuns,
          activeConfig: activeConfig ? structuredClone(activeConfig) : null,
          matchingChangelogEntry: matchingChangelogEntry
            ? structuredClone(matchingChangelogEntry)
            : null,
        });

        const validatedScorecard = parseValidatedScorecard(
          transitionResult.updatedScorecard
        );
        const validatedChangelogEntry =
          transitionResult.updatedChangelogEntry != null
            ? RepairChangelogEntrySchema.parse(
                transitionResult.updatedChangelogEntry
              )
            : null;
        if (
          validatedChangelogEntry &&
          validatedChangelogEntry.id !== matchingChangelogEntry?.id
        ) {
          throw new Error(
            `Run transition attempted to update non-matching RepairChangelogEntry ${validatedChangelogEntry.id}`
          );
        }
        const changelogWriteRef = validatedChangelogEntry
          ? docRef("repairChangelog", validatedChangelogEntry.id)
          : null;

        tx.set(runRef, stripUndefinedFields(validatedRun));
        tx.set(scorecardRef, stripUndefinedFields(validatedScorecard));
        if (validatedChangelogEntry && changelogWriteRef) {
          tx.set(
            changelogWriteRef,
            stripUndefinedFields(validatedChangelogEntry)
          );
        }
        return validatedScorecard;
      });
    },

    async getEfficiencyScorecard(
      options?: ScorecardQueryOptions
    ): Promise<EfficiencyScorecard> {
      const [scorecardSnap, boundedRuns] = await Promise.all([
        scorecardRef.get(),
        listRunRecords(options),
      ]);
      const baseScorecard = parseScorecardOrDefault(scorecardSnap);
      return parseValidatedScorecard({
        ...baseScorecard,
        recentRuns: boundedRuns,
      });
    },

    listRunRecords,

    async promoteConnectorConfig(
      config: ConnectorConfig,
      changelogEntry: RepairChangelogEntry,
      transition: ConnectorPromotionTransition
    ): Promise<void> {
      const validatedConfig = ConnectorConfigSchema.parse(config);
      const validatedEntry = RepairChangelogEntrySchema.parse(changelogEntry);
      const configRef = docRef("connectorConfigs", validatedConfig.connectorId);
      const changelogRef = docRef("repairChangelog", validatedEntry.id);
      const quarantinedRef = docRef(
        "rawCaptures",
        validatedEntry.quarantinedArtifactHash
      );
      const changelogQuery = col("repairChangelog").orderBy(
        "patchPromotedAt",
        "asc"
      );

      await firestore.runTransaction(async (tx) => {
        const [scorecardSnap, changelogSnap, quarantinedSnap] =
          await Promise.all([
            tx.getDoc(scorecardRef),
            tx.getQuery(changelogQuery),
            tx.getDoc(quarantinedRef),
          ]);

        const currentScorecard = parseScorecardOrDefault(scorecardSnap);
        const existingChangelog = changelogSnap.docs.map((doc) =>
          RepairChangelogEntrySchema.parse(doc.data())
        );
        const quarantinedArtifact = quarantinedSnap.exists
          ? parseRawCaptureDoc(quarantinedRef.id, quarantinedSnap.data())
          : null;

        const transitionResult = transition({
          currentScorecard: structuredClone(currentScorecard),
          existingChangelog,
          quarantinedArtifact: quarantinedArtifact
            ? structuredClone(quarantinedArtifact)
            : null,
        });

        const validatedScorecard = parseValidatedScorecard(
          transitionResult.updatedScorecard
        );
        const validatedPromotedArtifact =
          transitionResult.promotedArtifact != null
            ? RawCaptureSchema.parse(transitionResult.promotedArtifact)
            : null;
        if (validatedPromotedArtifact) {
          if (!quarantinedArtifact) {
            throw new Error(
              `Connector promotion cannot update missing quarantined RawCapture ${quarantinedRef.id}`
            );
          }
          if (validatedPromotedArtifact.sha256 !== quarantinedRef.id) {
            throw new Error(
              `Connector promotion artifact hash mismatch: expected ${quarantinedRef.id}, got ${validatedPromotedArtifact.sha256}`
            );
          }
          parseGcsStorageUri(validatedPromotedArtifact.storageUri, bucketName);
        }

        tx.set(configRef, stripUndefinedFields(validatedConfig));
        tx.set(changelogRef, stripUndefinedFields(validatedEntry));
        if (validatedPromotedArtifact) {
          tx.set(quarantinedRef, serializeTtlDoc(validatedPromotedArtifact));
        }
        tx.set(scorecardRef, stripUndefinedFields(validatedScorecard));
      });
    },

    async listRepairChangelog(
      connectorId?: string
    ): Promise<RepairChangelogEntry[]> {
      const base = col("repairChangelog");
      const scoped = connectorId
        ? base.where("connectorId", "==", connectorId)
        : base;
      const snap = await scoped.orderBy("patchPromotedAt", "asc").get();
      return snap.docs.map((doc) => {
        const parsed = RepairChangelogEntrySchema.parse(doc.data());
        if (connectorId) {
          assertStoredIdentity(
            "RepairChangelogEntry",
            connectorId,
            parsed.connectorId
          );
        }
        return parsed;
      });
    },
  };
}

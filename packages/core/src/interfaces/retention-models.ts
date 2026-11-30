import { z } from "zod";

export const CANONICAL_EXEMPT_FIRESTORE_COLLECTIONS = [
  "projects",
  "observations",
  "connector_configs",
  "repair_changelog",
  "run_records",
  "efficiency_scorecard",
] as const;

export const TTL_ENABLED_FIRESTORE_COLLECTIONS = [
  "raw_captures",
  "generated_illustrations",
] as const;

export const PERMITTED_GCS_DELETE_PREFIXES = [
  "quarantine/",
  "branches/ephemeral/",
] as const;

export const FirebaseFirestoreConfigSchema = z
  .object({
    firestore: z
      .object({
        database: z.literal("(default)"),
        rules: z.literal("firestore.rules"),
        indexes: z.literal("firestore.indexes.json"),
      })
      .strict(),
  })
  .strict();

export type FirebaseFirestoreConfig = z.infer<
  typeof FirebaseFirestoreConfigSchema
>;

const FirestoreIndexFieldSchema = z
  .object({
    fieldPath: z.string().min(1),
    order: z.enum(["ASCENDING", "DESCENDING"]),
  })
  .strict();

const FirestoreCompositeIndexSchema = z
  .object({
    collectionGroup: z.string().min(1),
    queryScope: z.literal("COLLECTION"),
    fields: z.array(FirestoreIndexFieldSchema).min(2),
  })
  .strict();

const FirestoreFieldOverrideSchema = z
  .object({
    collectionGroup: z.string().min(1),
    fieldPath: z.string().min(1),
    ttl: z.boolean().optional(),
    indexes: z.array(z.unknown()),
  })
  .strict();

export const FirestoreIndexesConfigSchema = z
  .object({
    indexes: z.array(FirestoreCompositeIndexSchema),
    fieldOverrides: z.array(FirestoreFieldOverrideSchema),
  })
  .strict();

export type FirestoreIndexesConfig = z.infer<
  typeof FirestoreIndexesConfigSchema
>;

const GcsLifecycleRuleSchema = z
  .object({
    action: z
      .object({
        type: z.string().min(1),
      })
      .strict(),
    condition: z
      .object({
        age: z.number().int().nonnegative().optional(),
        matchesPrefix: z.array(z.string()).optional(),
      })
      .strict(),
  })
  .strict();

export const GcsLifecycleConfigSchema = z
  .object({
    lifecycle: z
      .object({
        rule: z.array(GcsLifecycleRuleSchema).min(1),
      })
      .strict(),
  })
  .strict();

export type GcsLifecycleConfig = z.infer<typeof GcsLifecycleConfigSchema>;

export interface RetentionSpineConfigInput {
  readonly firebaseConfig: unknown;
  readonly firestoreRules: string;
  readonly firestoreIndexes: unknown;
  readonly gcsLifecycle: unknown;
}

export interface RetentionConfigValidationResult {
  readonly ok: boolean;
  readonly violations: readonly string[];
}

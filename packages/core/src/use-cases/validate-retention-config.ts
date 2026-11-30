import {
  CANONICAL_EXEMPT_FIRESTORE_COLLECTIONS,
  FirebaseFirestoreConfigSchema,
  FirestoreIndexesConfigSchema,
  GcsLifecycleConfigSchema,
  PERMITTED_GCS_DELETE_PREFIXES,
  RETENTION_TTL_DAYS,
  TTL_ENABLED_FIRESTORE_COLLECTIONS,
  type FirestoreIndexesConfig,
  type RetentionConfigValidationResult,
  type RetentionSpineConfigInput,
} from "../interfaces/index.ts";

interface RequiredCompositeIndexSpec {
  readonly collectionGroup: string;
  readonly fields: readonly { readonly fieldPath: string; readonly order: "ASCENDING" | "DESCENDING" }[];
}

const REQUIRED_COMPOSITE_INDEXES: readonly RequiredCompositeIndexSpec[] = [
  {
    collectionGroup: "observations",
    fields: [
      { fieldPath: "projectNumber", order: "ASCENDING" },
      { fieldPath: "observedAt", order: "ASCENDING" },
    ],
  },
  {
    collectionGroup: "run_records",
    fields: [
      { fieldPath: "execution_mode", order: "ASCENDING" },
      { fieldPath: "recordedAt", order: "DESCENDING" },
    ],
  },
  {
    collectionGroup: "repair_changelog",
    fields: [
      { fieldPath: "connectorId", order: "ASCENDING" },
      { fieldPath: "patchPromotedAt", order: "ASCENDING" },
    ],
  },
  {
    collectionGroup: "generated_illustrations",
    fields: [
      { fieldPath: "timelineId", order: "ASCENDING" },
      { fieldPath: "turnNumber", order: "ASCENDING" },
      { fieldPath: "createdAt", order: "ASCENDING" },
    ],
  },
  {
    collectionGroup: "generated_illustrations",
    fields: [
      { fieldPath: "turnNumber", order: "ASCENDING" },
      { fieldPath: "createdAt", order: "ASCENDING" },
    ],
  },
];

function formatZodIssues(
  fileLabel: string,
  issues: readonly { readonly path: readonly PropertyKey[]; readonly message: string }[]
): string[] {
  return issues.map(
    (issue) => `${fileLabel} ${issue.path.map(String).join(".") || "root"}: ${issue.message}`
  );
}

function validateFirebaseConfig(firebaseConfig: unknown): string[] {
  const parsed = FirebaseFirestoreConfigSchema.safeParse(firebaseConfig);
  return parsed.success ? [] : formatZodIssues("firebase.json", parsed.error.issues);
}

function validateFirestoreRules(firestoreRules: string): string[] {
  const stripped = firestoreRules
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ");
  const missingMarkers = [
    ...(!/rules_version\s*=\s*['"]2['"]\s*;/.test(stripped)
      ? ["firestore.rules: missing rules_version = '2';"]
      : []),
    ...(!/service\s+cloud\.firestore\s*\{/.test(stripped)
      ? ["firestore.rules: missing service cloud.firestore block"]
      : []),
    ...(!/match\s+\/databases\/\{database\}\/documents\s*\{/.test(stripped)
      ? ["firestore.rules: missing match /databases/{database}/documents block"]
      : []),
    ...(!/allow\s+read\s*,\s*write\s*:\s*if\s+false\s*;/.test(stripped)
      ? ["firestore.rules: missing strict deny-all rule `allow read, write: if false;`"]
      : []),
  ];

  const allowStatements = Array.from(
    stripped.matchAll(/\ballow\s+[^;]+;/g),
    (match) => match[0]
  );
  const permissiveViolations = allowStatements
    .filter((stmt) => !/:\s*if\s+false\s*;$/.test(stmt))
    .map((stmt) => `firestore.rules: permissive client rule prohibited ("${stmt.trim()}")`);

  return [...missingMarkers, ...permissiveViolations];
}

function hasCompositeIndex(
  config: FirestoreIndexesConfig,
  spec: RequiredCompositeIndexSpec
): boolean {
  return config.indexes.some(
    (idx) =>
      idx.collectionGroup === spec.collectionGroup &&
      idx.fields.length === spec.fields.length &&
      spec.fields.every(
        (field, i) =>
          idx.fields[i]?.fieldPath === field.fieldPath &&
          idx.fields[i]?.order === field.order
      )
  );
}

function validateFirestoreIndexes(firestoreIndexes: unknown): string[] {
  const parsed = FirestoreIndexesConfigSchema.safeParse(firestoreIndexes);
  if (!parsed.success) {
    return formatZodIssues("firestore.indexes.json", parsed.error.issues);
  }
  const config = parsed.data;
  const canonicalSet = new Set<string>(CANONICAL_EXEMPT_FIRESTORE_COLLECTIONS);
  const ttlAllowedSet = new Set<string>(TTL_ENABLED_FIRESTORE_COLLECTIONS);

  const missingIndexViolations = REQUIRED_COMPOSITE_INDEXES.filter(
    (spec) => !hasCompositeIndex(config, spec)
  ).map(
    (spec) =>
      `firestore.indexes.json: missing composite index on ${spec.collectionGroup} (${spec.fields.map((f) => `${f.fieldPath}:${f.order}`).join(", ")})`
  );

  const ttlOverrides = config.fieldOverrides.filter((entry) => entry.ttl === true);
  const ttlViolations = ttlOverrides.flatMap((entry) => {
    if (canonicalSet.has(entry.collectionGroup)) {
      return [
        `firestore.indexes.json: canonical collection "${entry.collectionGroup}" must never enable ttl: true`,
      ];
    }
    if (!ttlAllowedSet.has(entry.collectionGroup) || entry.fieldPath !== "expiresAt") {
      return [
        `firestore.indexes.json: TTL override must target expiresAt on [${TTL_ENABLED_FIRESTORE_COLLECTIONS.join(", ")}], got ${entry.collectionGroup}.${entry.fieldPath}`,
      ];
    }
    if (entry.indexes.length > 0) {
      return [
        `firestore.indexes.json: ${entry.collectionGroup}.expiresAt TTL override must set indexes: []`,
      ];
    }
    return [];
  });

  const duplicateTtlViolations = TTL_ENABLED_FIRESTORE_COLLECTIONS.filter(
    (col) => ttlOverrides.filter((entry) => entry.collectionGroup === col).length > 1
  ).map(
    (col) => `firestore.indexes.json: duplicate TTL fieldOverride for ${col}.expiresAt`
  );

  const missingTtlViolations = TTL_ENABLED_FIRESTORE_COLLECTIONS.filter(
    (col) =>
      !ttlOverrides.some(
        (entry) =>
          entry.collectionGroup === col &&
          entry.fieldPath === "expiresAt" &&
          entry.indexes.length === 0
      )
  ).map(
    (col) => `firestore.indexes.json: missing 90-day TTL fieldOverride on ${col}.expiresAt`
  );

  return [
    ...missingIndexViolations,
    ...ttlViolations,
    ...duplicateTtlViolations,
    ...missingTtlViolations,
  ];
}

function validateGcsLifecycle(gcsLifecycle: unknown): string[] {
  const parsed = GcsLifecycleConfigSchema.safeParse(gcsLifecycle);
  if (!parsed.success) {
    return formatZodIssues("infra/gcs-lifecycle.json", parsed.error.issues);
  }

  const rules = parsed.data.lifecycle.rule;
  const nonDeleteViolations = rules
    .map((rule, index) => ({ rule, index }))
    .filter(({ rule }) => rule.action.type !== "Delete")
    .map(
      ({ rule, index }) =>
        `infra/gcs-lifecycle.json rule[${index}]: action.type must be exact "Delete", got "${rule.action.type}"`
    );

  const deleteLikeRules = rules.filter(
    (rule) => rule.action.type.toLowerCase() === "delete"
  );
  if (deleteLikeRules.length === 0) {
    return [...nonDeleteViolations, "infra/gcs-lifecycle.json: missing Delete lifecycle rule"];
  }

  const permittedSet = new Set<string>(PERMITTED_GCS_DELETE_PREFIXES);
  const ruleViolations = deleteLikeRules.flatMap((rule, index) => {
    const prefixes = rule.condition.matchesPrefix ?? [];
    return [
      ...(rule.condition.age !== RETENTION_TTL_DAYS
        ? [
            `infra/gcs-lifecycle.json rule[${index}]: Delete age must be ${RETENTION_TTL_DAYS} days`,
          ]
        : []),
      ...(prefixes.length === 0
        ? [
            `infra/gcs-lifecycle.json rule[${index}]: Delete rule must specify non-empty matchesPrefix`,
          ]
        : []),
      ...prefixes
        .filter((prefix) => !permittedSet.has(prefix))
        .map(
          (prefix) =>
            `infra/gcs-lifecycle.json rule[${index}]: prohibited Delete prefix "${prefix}"`
        ),
    ];
  });

  const coveredPrefixes = new Set(
    rules
      .filter((rule) => rule.action.type === "Delete")
      .flatMap((rule) => rule.condition.matchesPrefix ?? [])
  );
  const missingPrefixViolations = PERMITTED_GCS_DELETE_PREFIXES.filter(
    (prefix) => !coveredPrefixes.has(prefix)
  ).map(
    (prefix) =>
      `infra/gcs-lifecycle.json: missing Delete lifecycle rule for "${prefix}"`
  );

  return [...nonDeleteViolations, ...ruleViolations, ...missingPrefixViolations];
}

export function validateRetentionSpineConfig(
  input: RetentionSpineConfigInput
): RetentionConfigValidationResult {
  const violations = [
    ...validateFirebaseConfig(input.firebaseConfig),
    ...validateFirestoreRules(input.firestoreRules),
    ...validateFirestoreIndexes(input.firestoreIndexes),
    ...validateGcsLifecycle(input.gcsLifecycle),
  ];
  return {
    ok: violations.length === 0,
    violations,
  };
}

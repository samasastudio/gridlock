import { z } from "zod";
import {
  DEFAULT_MAX_BRANCHES_PER_TIMELINE,
  DEFAULT_TDLR_BASE_URL,
  DEFAULT_TIMELINE_ID,
  GcpProjectIdSchema,
  GcsBucketUriSchema,
  HttpUrlSchema,
  PositiveIntegerStringSchema,
  RuntimeEnvError,
  RuntimeEnvModeSchema,
  type CloudRunRuntimeEnv,
  type RuntimeEnvMode,
} from "../interfaces/index.ts";

const DEFAULT_CLOUD_RUN_PORT = 8080;

const PortEnvSchema = PositiveIntegerStringSchema.pipe(
  z.number().int().min(1, "Must be between 1 and 65535").max(65535, "Must be between 1 and 65535")
);

const PositiveIntEnvSchema = PositiveIntegerStringSchema.pipe(
  z.number().int().positive("Must be a positive integer")
);

function readTrimmedEnv(
  env: Readonly<Record<string, string | undefined>>,
  key: string
): string | undefined {
  const trimmed = env[key]?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function parseOptionalSchema<T>(
  rawValue: string | undefined,
  key: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  defaultValue: T
): { ok: true; value: T } | { ok: false; issue: string } {
  if (rawValue === undefined) {
    return { ok: true, value: defaultValue };
  }
  const parsed = schema.safeParse(rawValue);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, issue: `${key}: ${parsed.error.issues[0]?.message ?? "invalid value"}` };
}

export function parseCloudRunRuntimeEnv(
  env: Readonly<Record<string, string | undefined>>,
  options: { mode?: RuntimeEnvMode } = {}
): CloudRunRuntimeEnv {
  const mode = RuntimeEnvModeSchema.parse(options.mode ?? "service");
  const rawProjectId =
    readTrimmedEnv(env, "GCP_PROJECT_ID") ??
    readTrimmedEnv(env, "GOOGLE_CLOUD_PROJECT");
  const rawBucketUri = readTrimmedEnv(env, "GRIDLOCK_ARTIFACT_BUCKET_URI");
  const rawGeminiApiKey = readTrimmedEnv(env, "GEMINI_API_KEY");
  const firestoreDatabaseId = readTrimmedEnv(env, "FIRESTORE_DATABASE_ID");
  const timelineId =
    readTrimmedEnv(env, "GRIDLOCK_TIMELINE_ID") ?? DEFAULT_TIMELINE_ID;

  const missingKeys = [
    ...(rawProjectId === undefined ? ["GCP_PROJECT_ID"] : []),
    ...(rawBucketUri === undefined ? ["GRIDLOCK_ARTIFACT_BUCKET_URI"] : []),
    ...(rawGeminiApiKey === undefined ? ["GEMINI_API_KEY"] : []),
  ];

  const projectCheck =
    rawProjectId !== undefined ? GcpProjectIdSchema.safeParse(rawProjectId) : null;
  const bucketCheck =
    rawBucketUri !== undefined ? GcsBucketUriSchema.safeParse(rawBucketUri) : null;
  const portCheck = parseOptionalSchema(
    readTrimmedEnv(env, "PORT"),
    "PORT",
    PortEnvSchema,
    DEFAULT_CLOUD_RUN_PORT
  );
  const tdlrUrlCheck = parseOptionalSchema(
    readTrimmedEnv(env, "GRIDLOCK_TDLR_BASE_URL"),
    "GRIDLOCK_TDLR_BASE_URL",
    HttpUrlSchema,
    DEFAULT_TDLR_BASE_URL
  );
  const maxBranchesCheck = parseOptionalSchema(
    readTrimmedEnv(env, "GRIDLOCK_MAX_BRANCHES_PER_TIMELINE"),
    "GRIDLOCK_MAX_BRANCHES_PER_TIMELINE",
    PositiveIntEnvSchema,
    DEFAULT_MAX_BRANCHES_PER_TIMELINE
  );

  const issues = [
    ...(rawProjectId === undefined
      ? ["GCP_PROJECT_ID (or GOOGLE_CLOUD_PROJECT) is required"]
      : projectCheck && !projectCheck.success
        ? [`GCP_PROJECT_ID: ${projectCheck.error.issues[0]?.message ?? "invalid value"}`]
        : []),
    ...(rawBucketUri === undefined
      ? ["GRIDLOCK_ARTIFACT_BUCKET_URI is required"]
      : bucketCheck && !bucketCheck.success
        ? [`GRIDLOCK_ARTIFACT_BUCKET_URI: ${bucketCheck.error.issues[0]?.message ?? "invalid value"}`]
        : []),
    ...(rawGeminiApiKey === undefined ? ["GEMINI_API_KEY is required"] : []),
    ...(!portCheck.ok ? [portCheck.issue] : []),
    ...(!tdlrUrlCheck.ok ? [tdlrUrlCheck.issue] : []),
    ...(!maxBranchesCheck.ok ? [maxBranchesCheck.issue] : []),
  ];

  if (
    issues.length > 0 ||
    !projectCheck?.success ||
    !bucketCheck?.success ||
    rawGeminiApiKey === undefined ||
    !portCheck.ok ||
    !tdlrUrlCheck.ok ||
    !maxBranchesCheck.ok
  ) {
    throw new RuntimeEnvError(
      `Invalid Cloud Run ${mode} environment configuration:\n- ${issues.join("\n- ")}`,
      { missingKeys, issues }
    );
  }

  return {
    gcpProjectId: projectCheck.data,
    artifactBucketUri: bucketCheck.data,
    geminiApiKey: rawGeminiApiKey,
    port: portCheck.value,
    ...(firestoreDatabaseId !== undefined ? { firestoreDatabaseId } : {}),
    timelineId,
    tdlrBaseUrl: tdlrUrlCheck.value,
    maxBranchesPerTimeline: maxBranchesCheck.value,
  };
}

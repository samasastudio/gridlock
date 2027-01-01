import { z } from "zod";
import {
  DEFAULT_TDLR_BASE_URL,
  DEFAULT_TIMELINE_ID,
  GcpProjectIdSchema,
  GcsBucketUriSchema,
  HttpUrlSchema,
  PositiveIntegerStringSchema,
  RuntimeEnvError,
  RuntimeEnvModeSchema,
  type CloudRunJobRuntimeEnv,
  type CloudRunRuntimeEnv,
  type CloudRunServiceRuntimeEnv,
  type RuntimeEnvMode,
} from "../interfaces/index.ts";

const DEFAULT_CLOUD_RUN_PORT = 8080;

const PortEnvSchema = PositiveIntegerStringSchema.pipe(
  z.number().int().min(1, "Must be between 1 and 65535").max(65535, "Must be between 1 and 65535")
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
  options?: { mode?: "service" }
): CloudRunServiceRuntimeEnv;
export function parseCloudRunRuntimeEnv(
  env: Readonly<Record<string, string | undefined>>,
  options: { mode: "job" }
): CloudRunJobRuntimeEnv;
export function parseCloudRunRuntimeEnv(
  env: Readonly<Record<string, string | undefined>>,
  options?: { mode?: RuntimeEnvMode }
): CloudRunRuntimeEnv;
export function parseCloudRunRuntimeEnv(
  env: Readonly<Record<string, string | undefined>>,
  options: { mode?: RuntimeEnvMode } = {}
): CloudRunRuntimeEnv {
  const mode = RuntimeEnvModeSchema.parse(options.mode ?? "service");
  const requiresGeminiApiKey = mode === "job";
  const rawProjectId =
    readTrimmedEnv(env, "GCP_PROJECT_ID") ??
    readTrimmedEnv(env, "GOOGLE_CLOUD_PROJECT");
  const rawBucketUri = readTrimmedEnv(env, "GRIDLOCK_ARTIFACT_BUCKET_URI");
  const rawGeminiApiKey = requiresGeminiApiKey
    ? readTrimmedEnv(env, "GEMINI_API_KEY")
    : undefined;
  const firestoreDatabaseId = readTrimmedEnv(env, "FIRESTORE_DATABASE_ID");
  const timelineId =
    readTrimmedEnv(env, "GRIDLOCK_TIMELINE_ID") ?? DEFAULT_TIMELINE_ID;

  const missingKeys = [
    ...(rawProjectId === undefined ? ["GCP_PROJECT_ID"] : []),
    ...(rawBucketUri === undefined ? ["GRIDLOCK_ARTIFACT_BUCKET_URI"] : []),
    ...(requiresGeminiApiKey && rawGeminiApiKey === undefined
      ? ["GEMINI_API_KEY"]
      : []),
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
    ...(requiresGeminiApiKey && rawGeminiApiKey === undefined
      ? ["GEMINI_API_KEY is required"]
      : []),
    ...(!portCheck.ok ? [portCheck.issue] : []),
    ...(!tdlrUrlCheck.ok ? [tdlrUrlCheck.issue] : []),
  ];

  if (
    issues.length > 0 ||
    !projectCheck?.success ||
    !bucketCheck?.success ||
    (requiresGeminiApiKey && rawGeminiApiKey === undefined) ||
    !portCheck.ok ||
    !tdlrUrlCheck.ok
  ) {
    throw new RuntimeEnvError(
      `Invalid Cloud Run ${mode} environment configuration:\n- ${issues.join("\n- ")}`,
      { missingKeys, issues }
    );
  }

  const baseConfig: CloudRunServiceRuntimeEnv = {
    gcpProjectId: projectCheck.data,
    artifactBucketUri: bucketCheck.data,
    port: portCheck.value,
    ...(firestoreDatabaseId !== undefined ? { firestoreDatabaseId } : {}),
    timelineId,
    tdlrBaseUrl: tdlrUrlCheck.value,
  };

  if (mode === "job") {
    return {
      ...baseConfig,
      geminiApiKey: rawGeminiApiKey as string,
    };
  }

  return baseConfig;
}

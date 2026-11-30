import { z } from "zod";
import { GcpProjectIdSchema, GcsBucketUriSchema, HttpUrlSchema } from "./primitives.ts";

export const RuntimeEnvModeSchema = z.enum(["service", "job"]);

export type RuntimeEnvMode = z.infer<typeof RuntimeEnvModeSchema>;

export const CloudRunRuntimeEnvSchema = z.object({
  gcpProjectId: GcpProjectIdSchema,
  artifactBucketUri: GcsBucketUriSchema,
  geminiApiKey: z.string().trim().min(1),
  port: z.number().int().min(1).max(65535),
  firestoreDatabaseId: z.string().trim().min(1).optional(),
  timelineId: z.string().trim().min(1),
  tdlrBaseUrl: HttpUrlSchema,
  maxBranchesPerTimeline: z.number().int().positive(),
});

export type CloudRunRuntimeEnv = z.infer<typeof CloudRunRuntimeEnvSchema>;

export const HealthzResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.literal("gridlock-core"),
  timestamp: z.string().datetime(),
});

export type HealthzResponse = z.infer<typeof HealthzResponseSchema>;

export class RuntimeEnvError extends Error {
  readonly missingKeys: readonly string[];
  readonly issues: readonly string[];

  constructor(
    message: string,
    details: {
      missingKeys: readonly string[];
      issues: readonly string[];
    }
  ) {
    super(message);
    this.name = "RuntimeEnvError";
    this.missingKeys = details.missingKeys;
    this.issues = details.issues;
  }
}

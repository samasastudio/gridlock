import { z } from "zod";
import type { TdlrDiscoveryMode, TdlrDiscoverySweepResult } from "./filing-models.ts";
import type { StatefulPainterResult } from "./painter-models.ts";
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

export const BACKFILL_ERA_IDS = ["2024", "2025-H1", "2025-H2", "2026"] as const;

export const BackfillEraIdSchema = z.enum(BACKFILL_ERA_IDS);

export type BackfillEraId = z.infer<typeof BackfillEraIdSchema>;

export interface ScheduledSweepPaintStep {
  readonly era?: BackfillEraId;
  readonly observationCount: number;
  readonly result: StatefulPainterResult;
}

export type ScheduledSweepJobResult =
  | {
      readonly status: "blocked_by_waf";
      readonly mode: TdlrDiscoveryMode;
      readonly timelineId: string;
      readonly sweep: Extract<TdlrDiscoverySweepResult, { status: "blocked_by_waf" }>;
      readonly selectorAnomalyCount: 0;
      readonly repairAgentInvoked: false;
      readonly paintSteps: readonly [];
      readonly tokensUsed: 0;
    }
  | {
      readonly status: "completed" | "completed_with_anomalies" | "painter_failed";
      readonly mode: TdlrDiscoveryMode;
      readonly timelineId: string;
      readonly sweep: Extract<TdlrDiscoverySweepResult, { status: "completed" }>;
      readonly selectorAnomalyCount: number;
      readonly repairAgentInvoked: false;
      readonly paintSteps: readonly ScheduledSweepPaintStep[];
      readonly tokensUsed: number;
    };

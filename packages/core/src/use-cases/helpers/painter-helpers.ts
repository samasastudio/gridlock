import type { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import {
  BranchIllustrationResponseSchema,
  CANONICAL_MILESTONE_LABEL,
  FrameTimelineNodeSchema,
  GeneratedIllustrationSchema,
  PAINTER_AGENT_MODEL,
  SCENARIO_BRANCH_WATERMARK,
  type BranchIllustrationResponse,
  type FrameTimelineNode,
  type GeminiInteractionResponse,
  type GeneratedIllustration,
  type Observation,
  type PainterErrorCode,
  type RunStage,
  type StatefulPainterResult,
} from "../../interfaces/index.ts";

export type PainterStage = Extract<RunStage, `painter_${string}`>;

export interface PainterCompletedTurn {
  interaction: GeminiInteractionResponse;
  rebootstrappedFromParentWebp: boolean;
  priorTokensUsed: number;
}

export interface PainterInteractionFailure {
  ok: false;
  kind: "non_completed_status" | "missing_id" | "thrown_error";
  reason: string;
  diagnosticMessage: string;
  tokensUsed: number;
  interactionId?: string;
  interactionStatus?: string;
  httpStatus?: number;
  errorCodes: readonly string[];
}

export type PainterTurnAttemptResult =
  | { ok: true; turn: PainterCompletedTurn }
  | PainterInteractionFailure;

const NON_INTERACTION_FAULT_RE =
  /\b(?:401|403|429|5\d\d)\b|api[\s_-]*key|oauth|credential|unauthenticated|permission[\s_-]*denied|quota|rate[\s_-]*limit|\bmodels\/|\bmodel\b.*\bnot[\s_-]*found\b/i;
const EXPIRED_ERROR_CODE_RE =
  /(?:previous_)?interaction.*(?:expir|not[\s_-]*found|invalid|reject)|^not_found$/i;
const INTERACTION_TARGET_RE = /\bprevious_interaction(?:_id)?\b|\binteraction(?:[\s_-]*id)?\b/i;
const INTERACTION_FAULT_RE = /\b404\b|not[\s_-]*found|expir|invalid|reject|unknown|ttl/i;

export function buildWebpMultimodalInput(
  text: string,
  webpBuffer: Buffer
): Array<Record<string, unknown>> {
  return [
    { type: "text", text },
    { type: "image", mime_type: "image/webp", data: webpBuffer.toString("base64") },
  ];
}

export function classifyNonCompletedInteraction(
  interaction: GeminiInteractionResponse,
  tokensUsed: number,
  trimmedId: string | undefined
): PainterInteractionFailure {
  const status = interaction.status ?? "missing";
  const errorCodes = (interaction.errors ?? []).flatMap((e) => (e.code ? [e.code] : []));
  const messages = (interaction.errors ?? []).flatMap((e) => (e.message ? [e.message] : []));
  const diagnosticMessage = messages.join("; ");
  const suffix = diagnosticMessage.length > 0 ? `: ${diagnosticMessage}` : "";
  return {
    ok: false,
    kind: "non_completed_status",
    reason: `Gemini painter interaction returned non-completed status "${status}"${suffix}`,
    diagnosticMessage,
    tokensUsed,
    interactionStatus: status,
    errorCodes,
    ...(trimmedId ? { interactionId: trimmedId } : {}),
  };
}

export function classifyThrownPainterError(error: unknown): PainterInteractionFailure {
  const errObj = typeof error === "object" && error !== null ? (error as Record<string, unknown>) : null;
  const httpStatus =
    typeof errObj?.status === "number"
      ? errObj.status
      : typeof errObj?.code === "number"
        ? errObj.code
        : undefined;
  const errorCodes = typeof errObj?.code === "string" ? [errObj.code] : [];
  const diagnosticMessage = error instanceof Error ? error.message : "Gemini painter interaction failed";
  return {
    ok: false,
    kind: "thrown_error",
    reason: diagnosticMessage,
    diagnosticMessage,
    tokensUsed: 0,
    errorCodes,
    ...(httpStatus !== undefined ? { httpStatus } : {}),
  };
}

export function isExpiredOrRejectedPreviousInteraction(failure: PainterInteractionFailure): boolean {
  if (failure.kind === "missing_id") return false;
  if (failure.kind === "non_completed_status" && failure.interactionStatus !== "failed") return false;
  if (failure.httpStatus !== undefined && failure.httpStatus !== 400 && failure.httpStatus !== 404) return false;
  if (NON_INTERACTION_FAULT_RE.test(failure.diagnosticMessage)) return false;
  if (failure.errorCodes.some((code) => EXPIRED_ERROR_CODE_RE.test(code))) return true;
  if (failure.httpStatus === 404) return true;
  return INTERACTION_TARGET_RE.test(failure.diagnosticMessage) && INTERACTION_FAULT_RE.test(failure.diagnosticMessage);
}

export function evaluateMilestoneObservations(
  observations: readonly Observation[],
  existingPlates: readonly GeneratedIllustration[]
): Observation[] {
  const alreadyPaintedIds = new Set(
    existingPlates
      .filter((plate) => !plate.isBranch)
      .flatMap((plate) => plate.triggeringObservationIds)
  );

  return observations.filter((obs) => obs.isMilestone && !alreadyPaintedIds.has(obs.id));
}

export function compareIllustrationsChronologically(a: GeneratedIllustration, b: GeneratedIllustration): number {
  return a.turnNumber !== b.turnNumber
    ? a.turnNumber - b.turnNumber
    : a.createdAt.localeCompare(b.createdAt);
}

export function selectActiveCanonicalIllustration(existingPlates: readonly GeneratedIllustration[]): GeneratedIllustration | null {
  return existingPlates
    .filter((plate) => !plate.isBranch)
    .reduce<GeneratedIllustration | null>(
      (latest, candidate) =>
        latest === null || compareIllustrationsChronologically(latest, candidate) <= 0 ? candidate : latest,
      null
    );
}

export function formatObservationsSummary(observations: readonly Observation[]): string {
  return observations
    .map((obs) => `${obs.projectNumber} (${obs.status}, $${obs.estimatedCostUsd.toLocaleString("en-US")}, ${obs.squareFootage.toLocaleString("en-US")} sq ft: ${obs.scopeOfWork})`)
    .join("; ");
}

export function synthesizeBootstrapPrompt(timelineId: string, observations: readonly Observation[]): string {
  return `Bootstrap Atlas Dossier technical topographical illustration for corridor timeline "${timelineId}" incorporating initial milestone observations: ${formatObservationsSummary(observations)}`;
}

export function synthesizeMilestoneDeltaPrompt(
  timelineId: string,
  parentPlate: GeneratedIllustration,
  observations: readonly Observation[]
): string {
  return `Paint incremental milestone delta onto corridor timeline "${timelineId}" from parent illustration ${parentPlate.illustrationId} (turn ${parentPlate.turnNumber}) while strictly preserving exact camera angle, topography, Atlas Dossier typography, and all existing corridor infrastructure: ${formatObservationsSummary(observations)}`;
}

export function isGeneratedIllustrationActiveAt(plate: GeneratedIllustration, now: Date): boolean {
  return plate.expiresAt === null || Date.parse(plate.expiresAt) > now.getTime();
}

export function hasScenarioBranchRightsXmp(webpBuffer: Buffer): boolean {
  return webpBuffer.includes(`<dc:rights>${SCENARIO_BRANCH_WATERMARK}</dc:rights>`, 0, "utf8");
}

export function synthesizeScenarioBranchPrompt(parentPlate: GeneratedIllustration, scenarioPrompt: string): string {
  return `Fork speculative scenario branch from parent illustration ${parentPlate.illustrationId} (interaction ${parentPlate.interactionId}) with watermark "${SCENARIO_BRANCH_WATERMARK}", preserving parent camera angle, topography, and Atlas Dossier typography: ${scenarioPrompt}`;
}

export type GeneratedIllustrationTurnSpec = {
  parentPlate: GeneratedIllustration | null;
  observations: readonly Observation[];
  prompt: string;
} & (
  | { isBranch: false }
  | { isBranch: true; scenarioPrompt: string; expiresAt: string }
);

export function buildGeneratedIllustrationRecord(
  params: GeneratedIllustrationTurnSpec & {
    timelineId: string;
    interactionId: string;
    rebootstrappedFromParentWebp: boolean;
    webpBuffer: Buffer;
    sha256: string;
    createdAt: string;
    artifactBucketUri: string;
  }
): GeneratedIllustration {
  const turnNumber = params.parentPlate ? params.parentPlate.turnNumber + 1 : 1;
  const interactionTag = createHash("sha256").update(params.interactionId).digest("hex").slice(0, 8);
  const variant = params.isBranch
    ? {
        prefix: "branch",
        storageDir: "branches/ephemeral",
        epistemicLabel: SCENARIO_BRANCH_WATERMARK,
        watermarkText: SCENARIO_BRANCH_WATERMARK,
        expiresAt: params.expiresAt,
        extra: { scenarioPrompt: params.scenarioPrompt },
      }
    : {
        prefix: "plate",
        storageDir: "illustrations",
        epistemicLabel: CANONICAL_MILESTONE_LABEL,
        watermarkText: null,
        expiresAt: null,
        extra: {},
      };
  const illustrationId = `${variant.prefix}_${params.timelineId}_t${turnNumber}_${interactionTag}_${params.sha256.slice(0, 8)}`;
  return GeneratedIllustrationSchema.parse({
    illustrationId,
    timelineId: params.timelineId,
    turnNumber,
    model: PAINTER_AGENT_MODEL,
    interactionId: params.interactionId,
    parentInteractionId: params.parentPlate?.interactionId ?? null,
    parentIllustrationId: params.parentPlate?.illustrationId ?? null,
    rebootstrappedFromParentWebp: params.rebootstrappedFromParentWebp,
    projectNumbers: Array.from(new Set(params.observations.map((obs) => obs.projectNumber))),
    triggeringObservationIds: params.observations.map((obs) => obs.id),
    rawCaptureHashes: Array.from(new Set(params.observations.map((obs) => obs.rawCaptureHash))),
    prompt: params.prompt,
    storageUri: `${params.artifactBucketUri}/${variant.storageDir}/${params.timelineId}/${illustrationId}.webp`,
    mimeType: "image/webp",
    byteLength: params.webpBuffer.byteLength,
    sha256: params.sha256,
    isBranch: params.isBranch,
    ...variant.extra,
    epistemicLabel: variant.epistemicLabel,
    watermarkText: variant.watermarkText,
    createdAt: params.createdAt,
    expiresAt: variant.expiresAt,
  });
}

export type BranchIllustrationError =
  | "invalid_request_body"
  | "parent_illustration_not_found"
  | "branch_quota_exceeded"
  | "painter_unavailable"
  | "painter_upstream_error"
  | "illustration_branch_error";

export type BranchIllustrationResult =
  | { ok: true; response: BranchIllustrationResponse }
  | { ok: false; error: BranchIllustrationError; message: string };

export function branchIllustrationError(
  error: BranchIllustrationError,
  message: string
): BranchIllustrationResult {
  return { ok: false, error, message };
}

export function mapBranchPainterFailure(errorCode: PainterErrorCode, reason: string): BranchIllustrationResult {
  if (errorCode === "interaction_failed" || errorCode === "corrupt_or_empty_image") {
    return branchIllustrationError("painter_upstream_error", reason);
  }
  if (errorCode === "parent_not_found") {
    return branchIllustrationError("parent_illustration_not_found", reason);
  }
  if (errorCode === "branch_quota_exceeded") {
    return branchIllustrationError("branch_quota_exceeded", reason);
  }
  if (errorCode === "invalid_scenario_prompt") {
    return branchIllustrationError("invalid_request_body", reason);
  }
  return branchIllustrationError("illustration_branch_error", reason);
}

export function buildBranchIllustrationResult(
  painterResult: StatefulPainterResult,
  parentNode: FrameTimelineNode
): BranchIllustrationResult {
  if (painterResult.status === "painter_failed") {
    return mapBranchPainterFailure(painterResult.errorCode, painterResult.reason);
  }
  if (painterResult.status !== "illustration_painted") {
    return branchIllustrationError("illustration_branch_error", "Unexpected Stateful Painter Agent branch state");
  }
  const branchedNode = FrameTimelineNodeSchema.safeParse({
    plate: painterResult.illustration,
    assetPath: `/api/illustrations/assets/${encodeURIComponent(painterResult.illustration.illustrationId)}.webp`,
    triggeringObservations: parentNode.triggeringObservations.filter((obs) =>
      painterResult.illustration.triggeringObservationIds.includes(obs.id)
    ),
    rawCaptures: parentNode.rawCaptures.filter((art) =>
      painterResult.illustration.rawCaptureHashes.includes(art.sha256)
    ),
  });
  if (!branchedNode.success) {
    return branchIllustrationError("illustration_branch_error", "Failed to hydrate branched FrameTimelineNode");
  }
  const validated = BranchIllustrationResponseSchema.safeParse({
    plate: painterResult.illustration,
    node: branchedNode.data,
    timelineId: painterResult.timelineId,
    tokensUsed: painterResult.tokensUsed,
    rebootstrappedFromParentWebp: painterResult.rebootstrappedFromParentWebp,
  });
  if (!validated.success) {
    return branchIllustrationError("illustration_branch_error", "Branched GeneratedIllustration response failed runtime schema validation");
  }
  return { ok: true, response: validated.data };
}

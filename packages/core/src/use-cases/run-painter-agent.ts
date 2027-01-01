import type { Buffer } from "node:buffer";
import {
  PAINTER_AGENT_MODEL,
  type GeminiInteractionsClient,
  type Observation,
  type StatefulPainterResult,
} from "../interfaces/index.ts";
import { buildWebpMultimodalInput } from "./helpers/painter-helpers.ts";
import {
  synthesizeBootstrapPrompt,
  synthesizeMilestoneDeltaPrompt,
} from "./helpers/painter-prompts.ts";
import { createCorridorBaseCanvasWebp, isWebpBuffer } from "./helpers/webp-codec.ts";
import {
  evaluatePainterMilestoneGate,
  failClosedInteraction,
  failClosedPainter,
  finalizePaintedIllustrationTurn,
  requestChainedOrFallbackPainterInteraction,
  tryCreatePainterInteraction,
  type PainterTurnDeps,
} from "./painter-turn-runner.ts";

export interface PainterUseCaseDeps extends PainterTurnDeps {
  geminiClient: GeminiInteractionsClient;
}

export interface BootstrapCanvasInput {
  timelineId?: string;
  observations: readonly Observation[];
  baseCanvasWebp?: Buffer;
  prompt?: string;
  now?: Date;
}

export interface PaintMilestoneDeltaInput {
  timelineId?: string;
  observations: readonly Observation[];
  prompt?: string;
  now?: Date;
}

export async function bootstrapCanvas(input: BootstrapCanvasInput, deps: PainterUseCaseDeps): Promise<StatefulPainterResult> {
  const gate = await evaluatePainterMilestoneGate(input, deps);
  if (!gate.shouldPaint) return gate.result;

  const { ctx, milestoneObservations } = gate;
  if (ctx.activeIllustration !== null) {
    return failClosedPainter(ctx, {
      stage: "painter_bootstrap",
      reason: `Timeline "${ctx.timelineId}" is already bootstrapped (${ctx.activeIllustration.illustrationId})`,
      errorCode: "timeline_already_bootstrapped",
      tokensUsed: 0,
      observations: milestoneObservations,
    });
  }

  const baseCanvas = input.baseCanvasWebp ?? createCorridorBaseCanvasWebp(ctx.timelineId);
  if (!isWebpBuffer(baseCanvas)) {
    return failClosedPainter(ctx, {
      stage: "painter_bootstrap",
      reason: "Invalid baseCanvasWebp: expected a valid RIFF/WEBP image bitstream",
      errorCode: "invalid_base_canvas",
      tokensUsed: 0,
      observations: milestoneObservations,
    });
  }

  const prompt = input.prompt ?? synthesizeBootstrapPrompt(ctx.timelineId, milestoneObservations);
  const outcome = await tryCreatePainterInteraction(deps.geminiClient, {
    model: PAINTER_AGENT_MODEL,
    store: true,
    input: buildWebpMultimodalInput(prompt, baseCanvas),
  });
  if (!outcome.ok) return failClosedInteraction(ctx, "painter_bootstrap", outcome, milestoneObservations);

  return finalizePaintedIllustrationTurn(ctx, {
    operation: "bootstrapCanvas",
    stage: "painter_bootstrap",
    turn: outcome.turn,
    parentPlate: null,
    observations: milestoneObservations,
    prompt,
  });
}

export async function paintMilestoneDelta(
  input: PaintMilestoneDeltaInput,
  deps: PainterUseCaseDeps
): Promise<StatefulPainterResult> {
  const gate = await evaluatePainterMilestoneGate(input, deps);
  if (!gate.shouldPaint) return gate.result;

  const { ctx, milestoneObservations } = gate;
  const parentPlate = ctx.activeIllustration;
  if (!parentPlate) {
    return failClosedPainter(ctx, {
      stage: "painter_milestone_delta",
      reason: `Canonical parent GeneratedIllustration not found for timeline "${ctx.timelineId}"`,
      errorCode: "parent_not_found",
      tokensUsed: 0,
      observations: milestoneObservations,
    });
  }

  const prompt = input.prompt ?? synthesizeMilestoneDeltaPrompt(ctx.timelineId, parentPlate, milestoneObservations);
  const outcome = await requestChainedOrFallbackPainterInteraction({
    geminiClient: deps.geminiClient,
    repository: deps.repository,
    parentPlate,
    prompt,
  });
  if (!outcome.ok) return failClosedInteraction(ctx, "painter_milestone_delta", outcome, milestoneObservations);

  return finalizePaintedIllustrationTurn(ctx, {
    operation: "paintMilestoneDelta",
    stage: "painter_milestone_delta",
    turn: outcome.turn,
    parentPlate,
    observations: milestoneObservations,
    prompt,
  });
}

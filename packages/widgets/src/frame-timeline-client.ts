import {
  FrameTimelineResponseSchema,
  type FrameTimelineResponse,
} from "@samasastudio/gridlock-core/schemas";
import { buildApiEndpointUrl, fetchValidatedJson, type DossierHttpError } from "./dossier-http-client.ts";

export interface FrameTimelineQuery {
  apiBaseUrl: string;
  timelineId?: string;
}

export type FrameTimelineSnapshotResult =
  | { ok: true; timeline: FrameTimelineResponse }
  | DossierHttpError;

export function buildFrameTimelineUrl(options: FrameTimelineQuery): string {
  return buildApiEndpointUrl(options.apiBaseUrl, "/api/illustrations/timeline", {
    timeline_id: options.timelineId,
  });
}

export function buildIllustrationAssetUrl(apiBaseUrl: string, assetPath: string): string {
  return buildApiEndpointUrl(apiBaseUrl, assetPath);
}

export async function fetchFrameTimelineSnapshot(
  options: FrameTimelineQuery & { signal?: AbortSignal }
): Promise<FrameTimelineSnapshotResult> {
  const result = await fetchValidatedJson({
    url: buildFrameTimelineUrl(options),
    schema: FrameTimelineResponseSchema,
    resourceLabel: "Frame Timeline",
    init: { signal: options.signal },
  });
  return result.ok ? { ok: true, timeline: result.data } : result;
}

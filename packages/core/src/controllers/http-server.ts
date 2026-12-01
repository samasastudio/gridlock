import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import {
  ArtifactBucketUriSchema,
  HealthzResponseSchema,
  type GeminiInteractionsClient,
  type GridlockRepository,
  type PainterImageEncoder,
  type RunSpanSink,
} from "../interfaces/index.ts";
import type { TimelineBranchSlotTracker } from "../use-cases/timeline-branch-slots.ts";
import { CORS_HEADERS, sendJson, sendMethodNotAllowed } from "./http-utils.ts";
import { handlePostInvestigatePlan } from "./investigate-controller.ts";
import {
  handleGetFrameTimeline,
  handleGetIllustrationAsset,
  handlePostIllustrationBranch,
  matchIllustrationAssetId,
} from "./illustrations-controller.ts";
import { handleGetRepairChangelog } from "./repairs-controller.ts";
import { handleGetEfficiencyScorecard } from "./efficiency-controller.ts";

export type GridlockHttpDeps = {
  repository: GridlockRepository;
  geminiClient?: GeminiInteractionsClient;
  imageEncoder: PainterImageEncoder;
  spanSink?: RunSpanSink;
  branchSlotTracker?: TimelineBranchSlotTracker;
  maxBranchesPerTimeline?: number;
  artifactBucketUri?: string;
  now?: () => Date;
};

function tryParseRequestUrl(rawUrl: string | undefined): URL | null {
  try {
    return new URL(rawUrl ?? "/", "http://localhost");
  } catch {
    return null;
  }
}

export async function handleGridlockHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  deps: GridlockHttpDeps
): Promise<void> {
  const parsedBucket =
    deps.artifactBucketUri !== undefined
      ? ArtifactBucketUriSchema.safeParse(deps.artifactBucketUri)
      : null;
  if (parsedBucket && !parsedBucket.success) {
    sendJson(res, 500, {
      error: "invalid_server_config",
      message: "Invalid artifactBucketUri configuration",
    });
    return;
  }
  const resolvedDeps =
    parsedBucket?.success
      ? { ...deps, artifactBucketUri: parsedBucket.data }
      : deps;

  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  const parsedUrl = tryParseRequestUrl(req.url);
  if (!parsedUrl) {
    sendJson(res, 400, {
      error: "invalid_request_url",
      message: "Malformed request URL",
    });
    return;
  }

  const { pathname } = parsedUrl;

  if (pathname === "/healthz" || pathname === "/api/health") {
    if (req.method !== "GET") {
      sendMethodNotAllowed(res, "GET", `Only GET is supported on ${pathname}`);
      return;
    }
    const timestamp = (resolvedDeps.now ? resolvedDeps.now() : new Date()).toISOString();
    sendJson(
      res,
      200,
      HealthzResponseSchema.parse({
        status: "ok",
        service: "gridlock-core",
        timestamp,
      })
    );
    return;
  }

  if (pathname === "/api/efficiency/scorecard") {
    await handleGetEfficiencyScorecard(req, res, parsedUrl, resolvedDeps);
    return;
  }

  if (pathname === "/api/repairs/changelog") {
    await handleGetRepairChangelog(req, res, parsedUrl, resolvedDeps);
    return;
  }

  if (pathname === "/api/illustrations/timeline") {
    await handleGetFrameTimeline(req, res, parsedUrl, resolvedDeps);
    return;
  }

  if (pathname === "/api/illustrations/branch") {
    await handlePostIllustrationBranch(req, res, parsedUrl, resolvedDeps);
    return;
  }

  if (pathname === "/api/investigate/plan") {
    await handlePostInvestigatePlan(req, res, parsedUrl, resolvedDeps);
    return;
  }

  const assetPlateId = matchIllustrationAssetId(pathname);
  if (assetPlateId !== null) {
    await handleGetIllustrationAsset(req, res, parsedUrl, assetPlateId, resolvedDeps);
    return;
  }

  sendJson(res, 404, {
    error: "not_found",
    message: `No route matching ${req.method ?? "GET"} ${pathname}`,
  });
}

export function createGridlockHttpServer(deps: GridlockHttpDeps): Server {
  const resolvedDeps =
    deps.artifactBucketUri !== undefined
      ? { ...deps, artifactBucketUri: ArtifactBucketUriSchema.parse(deps.artifactBucketUri) }
      : deps;
  return createServer((req, res) => {
    void handleGridlockHttpRequest(req, res, resolvedDeps).catch((error: unknown) => {
      if (!res.headersSent) {
        sendJson(res, 500, {
          error: "internal_server_error",
          message:
            error instanceof Error ? error.message : "Unexpected server error",
        });
      } else {
        res.end();
      }
    });
  });
}

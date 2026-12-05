import {
  InvestigatePlanRequestSchema,
  InvestigatePlanResponseSchema,
  type InvestigatePlanRequest,
  type InvestigatePlanResponse,
} from "@samasastudio/gridlock-core/schemas";
import {
  buildApiEndpointUrl,
  fetchValidatedJson,
  type DossierHttpError,
} from "./dossier-http-client.ts";

export interface SubmitInvestigationPlanOptions extends InvestigatePlanRequest {
  apiBaseUrl: string;
  signal?: AbortSignal;
}

export type SubmitInvestigationPlanResult =
  | { ok: true; plan: InvestigatePlanResponse }
  | DossierHttpError;

export function buildInvestigatePlanUrl(apiBaseUrl: string): string {
  return buildApiEndpointUrl(apiBaseUrl, "/api/investigate/plan");
}

export async function submitInvestigationPlan(
  options: SubmitInvestigationPlanOptions
): Promise<SubmitInvestigationPlanResult> {
  const candidatePayload: InvestigatePlanRequest = {
    query: options.query,
    ...(options.currentLayout !== undefined
      ? { currentLayout: options.currentLayout }
      : {}),
  };

  const parsedRequest = InvestigatePlanRequestSchema.safeParse(candidatePayload);
  if (!parsedRequest.success) {
    const detail = parsedRequest.error.issues
      .map((issue) => `${issue.path.join(".") || "request"}: ${issue.message}`)
      .join("; ");
    return {
      ok: false,
      statusCode: 400,
      errorCode: "invalid_request_body",
      message: detail || "Invalid investigation plan request",
    };
  }

  const result = await fetchValidatedJson({
    url: buildInvestigatePlanUrl(options.apiBaseUrl),
    schema: InvestigatePlanResponseSchema,
    resourceLabel: "Investigation Plan",
    networkErrorVerb: "submitting",
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(parsedRequest.data),
      signal: options.signal,
    },
  });

  return result.ok ? { ok: true, plan: result.data } : result;
}

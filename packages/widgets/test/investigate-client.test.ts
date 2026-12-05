import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  InvestigatePlanResponseSchema,
  MAX_INVESTIGATE_QUERY_LENGTH,
  type WorkspaceLayout,
} from "@samasastudio/gridlock-core";
import {
  buildInvestigatePlanUrl,
  submitInvestigationPlan,
} from "../src/index.ts";

const EMPTY_LAYOUT: WorkspaceLayout = {
  version: 1,
  generatedAt: "2026-11-20T12:00:00.000Z",
  isEmpty: true,
  nodes: [],
};

const VALID_PLAN_RESPONSE = InvestigatePlanResponseSchema.parse({
  workspace: EMPTY_LAYOUT,
  interactionId: "inter_plan_1",
  tokensUsed: 185,
});

describe("Investigate Plan HTTP Client (Ticket #40)", () => {
  test("buildInvestigatePlanUrl normalizes same-origin and trailing slashes", () => {
    assert.equal(buildInvestigatePlanUrl(""), "/api/investigate/plan");
    assert.equal(
      buildInvestigatePlanUrl("https://api.example.com///"),
      "https://api.example.com/api/investigate/plan"
    );
  });

  test("submitInvestigationPlan fails fast at 0 network calls on empty or oversized queries", async () => {
    const origFetch = globalThis.fetch;
    const state = { calls: 0 };
    globalThis.fetch = async () => {
      state.calls += 1;
      return Response.json(VALID_PLAN_RESPONSE);
    };

    try {
      const emptyResult = await submitInvestigationPlan({
        apiBaseUrl: "",
        query: "   ",
      });
      assert.equal(emptyResult.ok, false);
      assert.equal(state.calls, 0);
      if (!emptyResult.ok) {
        assert.equal(emptyResult.statusCode, 400);
        assert.equal(emptyResult.errorCode, "invalid_request_body");
      }

      const oversizedResult = await submitInvestigationPlan({
        apiBaseUrl: "",
        query: "x".repeat(MAX_INVESTIGATE_QUERY_LENGTH + 1),
      });
      assert.equal(oversizedResult.ok, false);
      assert.equal(state.calls, 0);
      if (!oversizedResult.ok) {
        assert.equal(oversizedResult.statusCode, 400);
        assert.equal(oversizedResult.errorCode, "invalid_request_body");
      }
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test("submitInvestigationPlan posts trimmed query + currentLayout, forwards AbortSignal, and handles 429/500/malformed/network errors", async () => {
    const origFetch = globalThis.fetch;
    const captured: {
      url?: string;
      method?: string;
      body?: string;
      signal?: AbortSignal | null;
    } = {};

    try {
      globalThis.fetch = async (input, init) => {
        captured.url = String(input);
        captured.method = init?.method;
        captured.body = String(init?.body ?? "");
        captured.signal = init?.signal;
        return Response.json(VALID_PLAN_RESPONSE, { status: 200 });
      };

      const controller = new AbortController();
      const okResult = await submitInvestigationPlan({
        apiBaseUrl: "https://api.example.com/",
        query: "  Refine Ellis County filings  ",
        currentLayout: EMPTY_LAYOUT,
        signal: controller.signal,
      });

      assert.equal(okResult.ok, true);
      if (okResult.ok) {
        assert.equal(okResult.plan.interactionId, "inter_plan_1");
        assert.equal(okResult.plan.tokensUsed, 185);
      }
      assert.equal(captured.url, "https://api.example.com/api/investigate/plan");
      assert.equal(captured.method, "POST");
      assert.equal(captured.signal, controller.signal);
      assert.deepEqual(JSON.parse(captured.body ?? "{}"), {
        query: "Refine Ellis County filings",
        currentLayout: EMPTY_LAYOUT,
      });

      globalThis.fetch = async () =>
        Response.json(
          { error: "rate_limited", message: "Too many investigation queries" },
          { status: 429 }
        );
      const err429 = await submitInvestigationPlan({
        apiBaseUrl: "",
        query: "Trigger 429",
      });
      assert.deepEqual(err429, {
        ok: false,
        statusCode: 429,
        errorCode: "rate_limited",
        message: "Too many investigation queries",
      });

      globalThis.fetch = async () =>
        new Response("Internal Error", {
          status: 500,
          headers: { "content-type": "text/plain" },
        });
      const err500 = await submitInvestigationPlan({
        apiBaseUrl: "",
        query: "Trigger 500",
      });
      assert.deepEqual(err500, {
        ok: false,
        statusCode: 500,
        message: "Investigation Plan HTTP 500",
      });

      globalThis.fetch = async () => Response.json({ invalid: true }, { status: 200 });
      const malformed = await submitInvestigationPlan({
        apiBaseUrl: "",
        query: "Malformed payload",
      });
      assert.deepEqual(malformed, {
        ok: false,
        message: "Malformed Investigation Plan payload",
      });

      globalThis.fetch = async () => {
        throw new TypeError("Failed to fetch");
      };
      const networkErr = await submitInvestigationPlan({
        apiBaseUrl: "",
        query: "Network failure",
      });
      assert.deepEqual(networkErr, {
        ok: false,
        message: "Failed to fetch",
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, test } from "node:test";
import { act } from "react";
import type { GridlockRepository } from "@samasastudio/gridlock-core";
import { GridlockTimelineWidget } from "../src/index.ts";
import { setTextareaValue, waitForDom, withWidgetDom } from "./helpers/dom-harness.ts";
import { seedTestFrameTimeline, withTestTimelineServer } from "./helpers/timeline-fixtures.ts";

describe("<GridlockTimelineWidget /> Scenario Branch Mineral Error Alerts (Ticket #35 & #139)", () => {
  test("Guards over-limit submission, exposes polite live counter, surfaces 400/429/404/500/network alert copy, preserves selection, and clears stale alerts", async () => {
    const seeded = await seedTestFrameTimeline();
    const sim = {
      fail400: false,
      missingParent: false,
      fail500: false,
      branchRequests: 0,
    };

    const repository: GridlockRepository = {
      ...seeded.repository,
      async getGeneratedIllustrationByInteractionId(interactionId) {
        return sim.missingParent
          ? null
          : seeded.repository.getGeneratedIllustrationByInteractionId(interactionId);
      },
      async listGeneratedIllustrationsByTimeline(timelineId) {
        return sim.fail500
          ? ([{ broken: true }] as never)
          : seeded.repository.listGeneratedIllustrationsByTimeline(timelineId);
      },
    };

    await withTestTimelineServer(
      { repository, maxBranchesPerTimeline: 2 },
      async (upstreamUrl) => {
        const proxy = createServer(async (req, res) => {
          if (req.method === "POST" && req.url === "/api/illustrations/branch") {
            sim.branchRequests += 1;
            if (sim.fail400) {
              res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
              res.end(
                JSON.stringify({
                  error: "invalid_request_body",
                  message: "scenarioPrompt: Rejected upstream corridor prompt",
                })
              );
              return;
            }
          }
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const upstreamRes = await fetch(`${upstreamUrl}${req.url ?? "/"}`, {
            method: req.method,
            headers: { "content-type": req.headers["content-type"] ?? "application/json" },
            body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks),
          });
          const bodyBuf = Buffer.from(await upstreamRes.arrayBuffer());
          res.writeHead(upstreamRes.status, {
            "content-type": upstreamRes.headers.get("content-type") ?? "application/json",
          });
          res.end(bodyBuf);
        });
        await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
        const apiBaseUrl = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;

        try {
          await withWidgetDom(async ({ window: win, container, root }) => {
          await act(async () => {
            root.render(<GridlockTimelineWidget timeline={seeded.timeline} apiBaseUrl={apiBaseUrl} />);
          });

          const getForm = () => container.querySelector("form")!;
          const getTextarea = () => container.querySelector("textarea")!;
          const getCounter = () => container.querySelector(".gridlock-timeline-branch-counter")!;
          const getSubmit = () =>
            Array.from(container.querySelectorAll("button")).find((btn) => btn.type === "submit")!;
          const getTabs = () =>
            Array.from(container.querySelectorAll("button")).filter(
              (btn) => btn.getAttribute("role") === "tab"
            );

          const typePrompt = async (value: string) => {
            await act(async () => {
              setTextareaValue(win, getTextarea(), value);
            });
          };
          const submitBranch = async () => {
            await act(async () => {
              getForm().dispatchEvent(new win.Event("submit", { bubbles: true, cancelable: true }));
            });
          };

          const assertFailureState = (expected: {
            status: string;
            prefix: string;
            detail: RegExp;
            draft: string;
            ariaInvalid: "true" | "false";
          }) => {
            const alertEl = container.querySelector('[role="alert"]')!;
            const textarea = getTextarea();
            const counterId = getCounter().id;

            assert.equal(alertEl.getAttribute("data-error-status"), expected.status);
            assert.ok(alertEl.id.endsWith("-branch-alert"));
            assert.ok((alertEl.textContent ?? "").includes(expected.prefix));
            assert.match(alertEl.textContent ?? "", expected.detail);
            assert.equal(
              container.querySelector(".gridlock-timeline-viewport")?.getAttribute("data-illustration-id"),
              seeded.t2.illustrationId
            );
            assert.equal(textarea.value, expected.draft);
            assert.equal(textarea.getAttribute("aria-invalid"), expected.ariaInvalid);
            assert.equal(textarea.getAttribute("aria-describedby"), `${counterId} ${alertEl.id}`);
          };

          const overLimit = "x".repeat(1005);
          await typePrompt(overLimit);
          assert.equal(getCounter().getAttribute("aria-live"), "polite");
          assert.equal(getCounter().getAttribute("data-over-limit"), "true");
          assert.equal(getCounter().textContent, "1,005 / 1,000 chars");
          assert.equal(getSubmit().disabled, true);
          assert.equal(getTextarea().getAttribute("aria-invalid"), "true");

          await submitBranch();
          await act(async () => {
            getTextarea().dispatchEvent(
              new win.KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true })
            );
          });
          assert.equal(sim.branchRequests, 0);

          const validDraft = "Reroute 345kV double-circuit corridor";
          await typePrompt(validDraft);
          assert.equal(getSubmit().disabled, false);

          sim.fail400 = true;
          await submitBranch();
          await waitForDom(() => container.querySelector('[data-error-status="400"]') !== null);
          assertFailureState({
            status: "400",
            prefix: "Invalid scenario prompt (HTTP 400):",
            detail: /scenarioPrompt:/,
            draft: validDraft,
            ariaInvalid: "true",
          });
          sim.fail400 = false;

          await typePrompt("Reroute 345kV double-circuit corridor east");
          assert.equal(container.querySelector('[role="alert"]'), null);
          assert.equal(getTextarea().getAttribute("aria-describedby"), getCounter().id);
          await typePrompt(validDraft);

          await submitBranch();
          await waitForDom(() => container.querySelector('[data-error-status="429"]') !== null);
          assertFailureState({
            status: "429",
            prefix: "What-if preview quota reached (HTTP 429):",
            detail: /Branch quota exceeded for timeline/,
            draft: validDraft,
            ariaInvalid: "false",
          });

          sim.missingParent = true;
          await submitBranch();
          await waitForDom(() => container.querySelector('[data-error-status="404"]') !== null);
          assertFailureState({
            status: "404",
            prefix: "Parent illustration unavailable (HTTP 404):",
            detail: /Unknown or expired parent interactionId/,
            draft: validDraft,
            ariaInvalid: "false",
          });
          sim.missingParent = false;

          sim.fail500 = true;
          await submitBranch();
          await waitForDom(() => container.querySelector('[data-error-status="500"]') !== null);
          assertFailureState({
            status: "500",
            prefix: "Illustration service unavailable (HTTP 500):",
            detail: /Stored GeneratedIllustration timeline record failed runtime schema validation/,
            draft: validDraft,
            ariaInvalid: "false",
          });
          sim.fail500 = false;

          await act(async () => {
            root.render(
              <GridlockTimelineWidget timeline={seeded.timeline} apiBaseUrl="http://127.0.0.1:1" />
            );
          });
          assert.equal(container.querySelector('[role="alert"]'), null);
          assert.equal(getTextarea().getAttribute("aria-describedby"), getCounter().id);

          await submitBranch();
          await waitForDom(() => container.querySelector('[data-error-status="network"]') !== null);
          assertFailureState({
            status: "network",
            prefix: "What-if preview request failed:",
            detail: /fetch failed|ECONNREFUSED/i,
            draft: validDraft,
            ariaInvalid: "false",
          });

          await act(async () => {
            getTabs()[0]!.click();
          });
          assert.equal(container.querySelector('[role="alert"]'), null);
        });
        } finally {
          await new Promise<void>((resolve, reject) => proxy.close((err) => (err ? reject(err) : resolve())));
        }
      }
    );
  });
});

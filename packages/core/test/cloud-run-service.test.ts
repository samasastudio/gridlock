import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  ArtifactBucketUriSchema,
  DEFAULT_GCP_PROJECT_ID,
  DEFAULT_TDLR_BASE_URL,
  DEFAULT_TIMELINE_ID,
  HealthzResponseSchema,
  RuntimeEnvError,
  createGridlockHttpServer,
  createInMemoryGridlockRepository,
  parseCloudRunRuntimeEnv,
} from "../src/index.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const LIVE_CLOUD_RUN_TEST_ENABLED = process.env.LIVE_CLOUD_RUN_TEST === "1";

async function allocateFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createNetServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address() as AddressInfo;
      const port = addr.port;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHealthz(baseUrl: string, timeoutMs: number): Promise<Response> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/healthz`);
      if (res.status === 200) return res;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/healthz after ${timeoutMs}ms`);
}

describe("Cloud Run Service /healthz, Runtime Env & Container (Issue #11 Slice 4)", () => {
  test("Happy & Sad Path: GET /healthz returns validated ok payload and rejects non-GET methods", async () => {
    const fixedNow = new Date("2026-11-30T14:00:00.000Z");
    const repository = createInMemoryGridlockRepository();
    const server = createGridlockHttpServer({
      repository,
      now: () => fixedNow,
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const getRes = await fetch(`${baseUrl}/healthz`);
      assert.equal(getRes.status, 200);
      assert.equal(getRes.headers.get("cache-control"), "no-store");
      const body = HealthzResponseSchema.parse((await getRes.json()) as unknown);
      assert.deepEqual(body, {
        status: "ok",
        service: "gridlock-core",
        timestamp: "2026-11-30T14:00:00.000Z",
      });

      const postRes = await fetch(`${baseUrl}/healthz`, { method: "POST" });
      assert.equal(postRes.status, 405);
      assert.equal(postRes.headers.get("allow"), "GET");

      const apiHealthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(apiHealthRes.status, 200);
      const apiHealthBody = HealthzResponseSchema.parse(
        (await apiHealthRes.json()) as unknown
      );
      assert.deepEqual(apiHealthBody, body);

      const postApiHealthRes = await fetch(`${baseUrl}/api/health`, {
        method: "POST",
      });
      assert.equal(postApiHealthRes.status, 405);
      assert.equal(postApiHealthRes.headers.get("allow"), "GET");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("Happy Path: parseCloudRunRuntimeEnv validates mode-specific env vars, GOOGLE_CLOUD_PROJECT fallback, and defaults without maxBranchesPerTimeline", () => {
    const parsed = parseCloudRunRuntimeEnv(
      {
        GOOGLE_CLOUD_PROJECT: "gen-lang-client-0450454349",
        GRIDLOCK_ARTIFACT_BUCKET_URI: "gs://gridlock-artifacts/",
      },
      { mode: "service" }
    );

    assert.equal(parsed.gcpProjectId, "gen-lang-client-0450454349");
    assert.equal(parsed.artifactBucketUri, "gs://gridlock-artifacts");
    assert.equal("geminiApiKey" in parsed, false);
    assert.equal("maxBranchesPerTimeline" in parsed, false);
    assert.equal(parsed.port, 8080);
    assert.equal(parsed.firestoreDatabaseId, undefined);
    assert.equal(parsed.timelineId, DEFAULT_TIMELINE_ID);
    assert.equal(parsed.tdlrBaseUrl, DEFAULT_TDLR_BASE_URL);

    const custom = parseCloudRunRuntimeEnv(
      {
        GCP_PROJECT_ID: "gridlock-prod-01",
        GRIDLOCK_ARTIFACT_BUCKET_URI: "gs://gridlock-custom-bucket",
        GEMINI_API_KEY: "  another-secret  ",
        PORT: "9090",
        FIRESTORE_DATABASE_ID: "gridlock-db",
        GRIDLOCK_TIMELINE_ID: "west-texas-corridor",
        GRIDLOCK_TDLR_BASE_URL: "https://example.test/tdlr",
      },
      { mode: "job" }
    );

    assert.equal(custom.gcpProjectId, "gridlock-prod-01");
    assert.equal(custom.geminiApiKey, "another-secret");
    assert.equal("maxBranchesPerTimeline" in custom, false);
    assert.equal(custom.port, 9090);
    assert.equal(custom.firestoreDatabaseId, "gridlock-db");
    assert.equal(custom.timelineId, "west-texas-corridor");
    assert.equal(custom.tdlrBaseUrl, "https://example.test/tdlr");
  });

  test("Sad Path: parseCloudRunRuntimeEnv requires GEMINI_API_KEY only in job mode and never leaks secret values", () => {
    assert.throws(
      () => parseCloudRunRuntimeEnv({}, { mode: "service" }),
      (error: unknown) => {
        assert.ok(error instanceof RuntimeEnvError);
        assert.ok(error.missingKeys.includes("GCP_PROJECT_ID"));
        assert.ok(error.missingKeys.includes("GRIDLOCK_ARTIFACT_BUCKET_URI"));
        assert.equal(error.missingKeys.includes("GEMINI_API_KEY"), false);
        assert.match(error.message, /GCP_PROJECT_ID/);
        assert.match(error.message, /GRIDLOCK_ARTIFACT_BUCKET_URI/);
        assert.equal(/GEMINI_API_KEY/.test(error.message), false);
        return true;
      }
    );

    assert.throws(
      () => parseCloudRunRuntimeEnv({}, { mode: "job" }),
      (error: unknown) => {
        assert.ok(error instanceof RuntimeEnvError);
        assert.ok(error.missingKeys.includes("GCP_PROJECT_ID"));
        assert.ok(error.missingKeys.includes("GRIDLOCK_ARTIFACT_BUCKET_URI"));
        assert.ok(error.missingKeys.includes("GEMINI_API_KEY"));
        assert.match(error.message, /GCP_PROJECT_ID/);
        assert.match(error.message, /GRIDLOCK_ARTIFACT_BUCKET_URI/);
        assert.match(error.message, /GEMINI_API_KEY/);
        return true;
      }
    );

    const secretSentinel = "super-secret-gemini-token-999";
    assert.throws(
      () =>
        parseCloudRunRuntimeEnv(
          {
            GCP_PROJECT_ID: "BAD_PROJECT!",
            GRIDLOCK_ARTIFACT_BUCKET_URI: "https://not-gcs.example/bucket",
            GEMINI_API_KEY: secretSentinel,
            PORT: "99999",
          },
          { mode: "job" }
        ),
      (error: unknown) => {
        assert.ok(error instanceof RuntimeEnvError);
        assert.match(error.message, /GCP_PROJECT_ID/);
        assert.match(error.message, /GRIDLOCK_ARTIFACT_BUCKET_URI/);
        assert.match(error.message, /PORT/);
        assert.equal(error.message.includes(secretSentinel), false);
        return true;
      }
    );
  });

  test("Sad Path: scripts/start-cloud-run-service.mjs exits non-zero without requiring GEMINI_API_KEY", () => {
    const result = spawnSync(
      process.execPath,
      [join(REPO_ROOT, "scripts", "start-cloud-run-service.mjs")],
      {
        cwd: REPO_ROOT,
        env: { PATH: process.env.PATH ?? "" },
        encoding: "utf-8",
        timeout: 10_000,
      }
    );

    assert.equal(result.status, 1);
    assert.match(result.stderr, /GCP_PROJECT_ID/);
    assert.match(result.stderr, /GRIDLOCK_ARTIFACT_BUCKET_URI/);
    assert.equal(/GEMINI_API_KEY/.test(result.stderr), false);
  });

  test("Container Invariants: Dockerfile and .dockerignore target lean node:24-slim without Playwright or root Motion+ registry", () => {
    const dockerfile = readFileSync(join(REPO_ROOT, "Dockerfile"), "utf-8");
    const dockerignore = readFileSync(join(REPO_ROOT, ".dockerignore"), "utf-8");

    assert.match(dockerfile, /^FROM node:24-slim AS builder/m);
    assert.match(dockerfile, /^FROM node:24-slim AS runtime/m);
    assert.match(dockerfile, /packages\/core\/package\.json/);
    assert.match(dockerfile, /scripts\/cloud-run-bootstrap\.mjs/);
    assert.match(dockerfile, /scripts\/start-cloud-run-service\.mjs/);
    assert.match(dockerfile, /chmod -R a\+rX \/app/);
    assert.match(dockerfile, /^USER node$/m);
    assert.equal(/playwright|chromium/i.test(dockerfile), false);
    assert.equal(/\.npmrc/.test(dockerfile), false);
    assert.equal(/COPY package\.json/.test(dockerfile), false);

    assert.match(dockerignore, /^node_modules$/m);
    assert.match(dockerignore, /^\.env\.\*$/m);
    assert.match(dockerignore, /^packages\/widgets$/m);
  });

  test(
    "Live Smoke Step 4 (opt-in LIVE_CLOUD_RUN_TEST=1): probes LIVE_CLOUD_RUN_URL or boots read-only start-cloud-run-service.mjs without GEMINI_API_KEY",
    { skip: !LIVE_CLOUD_RUN_TEST_ENABLED },
    async () => {
      const liveBaseUrl = process.env.LIVE_CLOUD_RUN_URL?.trim().replace(/\/+$/, "");

      const assertReadOnlyRoutes = async (baseUrl: string, diag: () => string) => {
        const [
          apiHealthRes,
          scorecardRes,
          changelogRes,
          timelineRes,
          optionsRes,
          investigateRes,
          branchRes,
        ] = await Promise.all([
          fetch(`${baseUrl}/api/health`),
          fetch(`${baseUrl}/api/efficiency/scorecard`),
          fetch(`${baseUrl}/api/repairs/changelog`),
          fetch(`${baseUrl}/api/illustrations/timeline`),
          fetch(`${baseUrl}/api/illustrations/timeline`, { method: "OPTIONS" }),
          fetch(`${baseUrl}/api/investigate/plan`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ query: "retired endpoint" }),
          }),
          fetch(`${baseUrl}/api/illustrations/branch`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ interactionId: "retired", scenarioPrompt: "retired" }),
          }),
        ]);
        assert.equal(apiHealthRes.status, 200, `api health failed: ${diag()}`);
        const healthBody = HealthzResponseSchema.parse((await apiHealthRes.json()) as unknown);
        assert.equal(healthBody.status, "ok");
        assert.equal(scorecardRes.status, 200, `scorecard failed: ${diag()}`);
        assert.equal(changelogRes.status, 200, `changelog failed: ${diag()}`);
        assert.equal(timelineRes.status, 200, `timeline failed: ${diag()}`);
        assert.equal(
          optionsRes.headers.get("access-control-allow-methods"),
          "GET, OPTIONS",
          `unexpected CORS methods: ${diag()}`
        );
        assert.equal(investigateRes.status, 404, `investigate should be 404: ${diag()}`);
        assert.equal(branchRes.status, 404, `branch should be 404: ${diag()}`);

        const timelineJson: unknown = await timelineRes.json();
        const firstNode =
          typeof timelineJson === "object" &&
          timelineJson !== null &&
          "nodes" in timelineJson &&
          Array.isArray(timelineJson.nodes)
            ? timelineJson.nodes[0]
            : undefined;
        const assetPath =
          typeof firstNode === "object" &&
          firstNode !== null &&
          "assetPath" in firstNode &&
          typeof firstNode.assetPath === "string"
            ? firstNode.assetPath
            : "";
        if (assetPath.length > 0) {
          const assetRes = await fetch(`${baseUrl}${assetPath}`);
          assert.equal(assetRes.status, 200, `asset ${assetPath} failed: ${diag()}`);
          assert.match(assetRes.headers.get("content-type") ?? "", /image\/webp/);
        }
      };

      if (liveBaseUrl) {
        await assertReadOnlyRoutes(liveBaseUrl, () => `target=${liveBaseUrl}`);
        return;
      }

      const port = await allocateFreePort();
      const projectId = process.env.GCP_PROJECT_ID?.trim() || DEFAULT_GCP_PROJECT_ID;
      const bucketUri = ArtifactBucketUriSchema.parse(
        process.env.GRIDLOCK_ARTIFACT_BUCKET_URI?.trim() || undefined
      );
      const baseUrl = `http://127.0.0.1:${port}`;
      const childEnv: NodeJS.ProcessEnv = {
        ...process.env,
        PORT: String(port),
        GCP_PROJECT_ID: projectId,
        GRIDLOCK_ARTIFACT_BUCKET_URI: bucketUri,
      };
      delete childEnv.GEMINI_API_KEY;

      const child = spawn(
        process.execPath,
        [join(REPO_ROOT, "scripts", "start-cloud-run-service.mjs")],
        {
          cwd: REPO_ROOT,
          env: childEnv,
          stdio: ["ignore", "pipe", "pipe"],
        }
      );

      let stderr = "";
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf-8");
      });

      try {
        const healthRes = await waitForHealthz(baseUrl, 10_000);
        const healthBody = HealthzResponseSchema.parse((await healthRes.json()) as unknown);
        assert.equal(healthBody.status, "ok");

        try {
          await assertReadOnlyRoutes(baseUrl, () => `exitCode=${String(child.exitCode)} stderr=${stderr}`);
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          throw new Error(
            `Live smoke request failed (${detail}) [exitCode=${String(child.exitCode)}, stderr=${stderr || "<empty>"}]`,
            { cause: error }
          );
        }

        const exitPromise = new Promise<number | null>((resolve) => {
          child.once("exit", (code) => resolve(code));
        });
        child.kill("SIGTERM");
        const exitCode = await exitPromise;
        assert.equal(exitCode, 0, `expected clean SIGTERM exit 0, stderr: ${stderr}`);
      } finally {
        if (child.exitCode === null) {
          child.kill("SIGKILL");
        }
      }
    }
  );
});

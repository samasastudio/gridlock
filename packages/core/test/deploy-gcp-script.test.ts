import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import assert from "node:assert/strict";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

describe("Cloud Run Job Entrypoint & Idempotent GCP Deploy Script (Issue #11 Slice 5b)", () => {
  test("Sad Path: scripts/run-cloud-run-job.mjs fails fast on missing env vars and is copied into Dockerfile", () => {
    const proc = spawnSync(
      process.execPath,
      [join(REPO_ROOT, "scripts", "run-cloud-run-job.mjs")],
      {
        cwd: REPO_ROOT,
        env: { PATH: process.env.PATH ?? "" },
        encoding: "utf-8",
        timeout: 10_000,
      }
    );

    assert.equal(proc.status, 1);
    assert.match(proc.stderr, /GCP_PROJECT_ID/);
    assert.match(proc.stderr, /GRIDLOCK_ARTIFACT_BUCKET_URI/);
    assert.match(proc.stderr, /GEMINI_API_KEY/);

    const dockerfile = readFileSync(join(REPO_ROOT, "Dockerfile"), "utf-8");
    assert.match(dockerfile, /COPY scripts\/run-cloud-run-job\.mjs/);
  });

  test("Happy Path: infra/deploy-gcp.sh passes bash -n syntax check and emits expected Cloud Run/Scheduler/Backfill plan in --dry-run", () => {
    const scriptPath = join(REPO_ROOT, "infra", "deploy-gcp.sh");
    const syntaxCheck = spawnSync("bash", ["-n", scriptPath], {
      cwd: REPO_ROOT,
      encoding: "utf-8",
    });
    assert.equal(syntaxCheck.status, 0, `bash -n failed: ${syntaxCheck.stderr}`);

    const dryRun = spawnSync("bash", [scriptPath, "--dry-run", "--run-backfill"], {
      cwd: REPO_ROOT,
      encoding: "utf-8",
      timeout: 10_000,
    });
    assert.equal(dryRun.status, 0, `dry-run failed: ${dryRun.stderr}`);

    const out = dryRun.stdout;
    assert.match(out, /gen-lang-client-0450454349/);
    assert.match(out, /us-central1/);
    assert.match(out, /gs:\/\/gridlock-artifacts/);
    assert.match(out, /infra\/gcs-lifecycle\.json/);
    assert.match(out, /firebase deploy --only firestore/);
    assert.match(out, /GEMINI_API_KEY/);
    assert.match(out, /--command=node,scripts\/run-cloud-run-job\.mjs/);
    assert.match(out, /--args=--backfill/);
    assert.match(out, /--max-retries=0/);
    assert.match(out, /0 14 \* \* 1-5/);
    assert.match(out, /Etc\/UTC/);
    assert.match(out, /--backfill/);

    const lines = out.split("\n");
    const serviceDeployLine = lines.find((line) =>
      line.includes("gcloud run deploy gridlock-api")
    );
    assert.ok(serviceDeployLine, "Expected gcloud run deploy gridlock-api line");
    assert.match(serviceDeployLine, /--clear-secrets/);
    assert.equal(serviceDeployLine.includes("--set-secrets"), false);
    assert.equal(serviceDeployLine.includes("GEMINI_API_KEY"), false);

    const jobDeployLine = lines.find((line) =>
      line.includes("gcloud run jobs deploy gridlock-tdlr-sweep")
    );
    assert.ok(jobDeployLine, "Expected gcloud run jobs deploy gridlock-tdlr-sweep line");
    assert.match(
      jobDeployLine,
      /--set-secrets=GEMINI_API_KEY=GEMINI_API_KEY:latest/
    );

    const skippedFirestore = spawnSync(
      "bash",
      [scriptPath, "--dry-run", "--skip-firestore-deploy"],
      { cwd: REPO_ROOT, encoding: "utf-8", timeout: 10_000 }
    );
    assert.equal(skippedFirestore.status, 0);
    assert.equal(/firebase deploy --only firestore/.test(skippedFirestore.stdout), false);
  });

  test("Safety Invariants: infra/deploy-gcp.sh enforces strict bash mode, non-interactive gcloud, fail-closed firebase/npx check, and never echoes GEMINI_API_KEY", () => {
    const script = readFileSync(join(REPO_ROOT, "infra", "deploy-gcp.sh"), "utf-8");

    assert.match(script, /^set -euo pipefail$/m);
    assert.match(script, /^export CLOUDSDK_CORE_DISABLE_PROMPTS=1$/m);
    assert.match(script, /serviceusage\.googleapis\.com/);
    assert.match(script, /firebaserules\.googleapis\.com/);
    assert.match(
      script,
      /env npm_config_bin_links=true npx --yes firebase-tools deploy --only firestore/
    );
    assert.match(script, /ERROR: firebase CLI \(or npx\) is required/);
    assert.equal(/echo[^\n]*\$GEMINI_API_KEY/.test(script), false);
    assert.equal(/echo[^\n]*\$\{GEMINI_API_KEY\}/.test(script), false);
    assert.match(script, /gcloud secrets versions add/);
  });
});

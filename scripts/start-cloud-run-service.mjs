import { createGridlockHttpServer } from "../packages/core/dist/index.js";
import { bootstrapCloudRunRuntime } from "./cloud-run-bootstrap.mjs";

function main() {
  const { config, repository, geminiClient, spanSink } =
    bootstrapCloudRunRuntime("service");

  const server = createGridlockHttpServer({
    repository,
    geminiClient,
    spanSink,
    artifactBucketUri: config.artifactBucketUri,
    maxBranchesPerTimeline: config.maxBranchesPerTimeline,
  });

  server.on("error", (error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(
      `Gridlock Cloud Run service failed to bind port ${config.port}: ${message}\n`
    );
    process.exit(1);
  });

  server.listen(config.port, "0.0.0.0", () => {
    process.stdout.write(
      `${JSON.stringify({
        severity: "INFO",
        service: "gridlock-core",
        message: "Gridlock Cloud Run service listening",
        port: config.port,
        gcpProjectId: config.gcpProjectId,
        artifactBucketUri: config.artifactBucketUri,
      })}\n`
    );
  });

  const shutdown = (signal) => {
    process.stdout.write(
      `${JSON.stringify({
        severity: "INFO",
        service: "gridlock-core",
        message: `Received ${signal}; shutting down gracefully`,
      })}\n`
    );
    server.close(() => {
      process.exit(0);
    });
    server.closeIdleConnections?.();
  };

  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}

main();

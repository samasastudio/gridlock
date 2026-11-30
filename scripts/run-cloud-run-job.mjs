import {
  parseTdlrCliArgs,
  runScheduledSweepJob,
} from "../packages/core/dist/index.js";
import { bootstrapCloudRunRuntime } from "./cloud-run-bootstrap.mjs";

async function main() {
  const { config, repository, geminiClient, spanSink } =
    bootstrapCloudRunRuntime("job");
  const { mode } = parseTdlrCliArgs(process.argv.slice(2));

  try {
    const result = await runScheduledSweepJob(
      {
        mode,
        timelineId: config.timelineId,
        baseUrl: config.tdlrBaseUrl,
        artifactBucketUri: config.artifactBucketUri,
      },
      {
        repository,
        geminiClient,
        spanSink,
      }
    );

    const severity =
      result.status === "painter_failed"
        ? "ERROR"
        : result.status === "blocked_by_waf" ||
            result.status === "completed_with_anomalies"
          ? "WARNING"
          : "INFO";

    process.stdout.write(
      `${JSON.stringify({
        severity,
        service: "gridlock-tdlr-sweep",
        message: `Gridlock scheduled sweep job finished with status=${result.status}`,
        mode: result.mode,
        status: result.status,
        timelineId: result.timelineId,
        discoveredCount:
          result.status !== "blocked_by_waf" ? result.sweep.discoveredCount : 0,
        ingestedCount:
          result.status !== "blocked_by_waf"
            ? result.sweep.ingestedProjectNumbers.length
            : 0,
        selectorAnomalyCount: result.selectorAnomalyCount,
        paintStepsCount: result.paintSteps.length,
        tokensUsed: result.tokensUsed,
        repairAgentInvoked: result.repairAgentInvoked,
      })}\n`
    );

    process.exit(result.status === "painter_failed" ? 1 : 0);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(
      `${JSON.stringify({
        severity: "ERROR",
        service: "gridlock-tdlr-sweep",
        message: `Gridlock scheduled sweep job crashed: ${message}`,
        mode,
      })}\n`
    );
    process.exit(1);
  }
}

void main();

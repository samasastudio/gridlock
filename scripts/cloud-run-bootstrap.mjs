import {
  createCloudLoggingSpanSink,
  createFirestoreGcsGridlockRepository,
  createGeminiInteractionsClient,
  parseCloudRunRuntimeEnv,
} from "../packages/core/dist/index.js";

function loadRuntimeEnv(mode) {
  try {
    return parseCloudRunRuntimeEnv(process.env, { mode });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : `Failed to parse Cloud Run ${mode} environment`;
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }
}

export function bootstrapCloudRunRuntime(mode) {
  const config = loadRuntimeEnv(mode);
  const repository = createFirestoreGcsGridlockRepository({
    projectId: config.gcpProjectId,
    artifactBucketUri: config.artifactBucketUri,
    ...(config.firestoreDatabaseId !== undefined
      ? { databaseId: config.firestoreDatabaseId }
      : {}),
  });
  const spanSink = createCloudLoggingSpanSink(undefined, config.gcpProjectId);

  if (mode === "job") {
    const geminiClient = createGeminiInteractionsClient({
      apiKey: config.geminiApiKey,
    });
    return { config, repository, geminiClient, spanSink };
  }

  return { config, repository, spanSink };
}

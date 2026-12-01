#!/usr/bin/env bash
set -euo pipefail

export CLOUDSDK_CORE_DISABLE_PROMPTS=1

GCP_PROJECT_ID="${GCP_PROJECT_ID:-gen-lang-client-0450454349}"
GCP_REGION="${GCP_REGION:-us-central1}"
ARTIFACT_BUCKET_NAME="${ARTIFACT_BUCKET_NAME:-gridlock-artifacts}"
GRIDLOCK_ARTIFACT_BUCKET_URI="${GRIDLOCK_ARTIFACT_BUCKET_URI:-gs://${ARTIFACT_BUCKET_NAME}}"
AR_REPO="${AR_REPO:-gridlock}"
IMAGE_URI="${IMAGE_URI:-${GCP_REGION}-docker.pkg.dev/${GCP_PROJECT_ID}/${AR_REPO}/gridlock-core:latest}"
SERVICE_NAME="${SERVICE_NAME:-gridlock-api}"
JOB_NAME="${JOB_NAME:-gridlock-tdlr-sweep}"
SCHEDULER_JOB_NAME="${SCHEDULER_JOB_NAME:-gridlock-tdlr-daily-weekday}"
SCHEDULER_CRON="${SCHEDULER_CRON:-0 14 * * 1-5}"
SCHEDULER_TIMEZONE="${SCHEDULER_TIMEZONE:-Etc/UTC}"
SECRET_NAME="${SECRET_NAME:-GEMINI_API_KEY}"
RUNTIME_SA_NAME="${RUNTIME_SA_NAME:-gridlock-runtime}"
SCHEDULER_SA_NAME="${SCHEDULER_SA_NAME:-gridlock-scheduler}"
RUNTIME_SA_EMAIL="${RUNTIME_SA_NAME}@${GCP_PROJECT_ID}.iam.gserviceaccount.com"
SCHEDULER_SA_EMAIL="${SCHEDULER_SA_NAME}@${GCP_PROJECT_ID}.iam.gserviceaccount.com"

DRY_RUN=0
RUN_BACKFILL=0
SKIP_FIRESTORE_DEPLOY=0

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --run-backfill) RUN_BACKFILL=1 ;;
    --skip-firestore-deploy) SKIP_FIRESTORE_DEPLOY=1 ;;
    *)
      echo "Unknown option: $arg (supported: --dry-run, --run-backfill, --skip-firestore-deploy)" >&2
      exit 2
      ;;
  esac
done

run_cmd() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    printf '[dry-run]'
    for token in "$@"; do
      if [[ "$token" =~ [[:space:]\*] ]]; then
        printf " '%s'" "$token"
      else
        printf ' %s' "$token"
      fi
    done
    printf '\n'
  else
    "$@"
  fi
}

echo "Deploying Gridlock spine to project=${GCP_PROJECT_ID} region=${GCP_REGION} bucket=${GRIDLOCK_ARTIFACT_BUCKET_URI}"

# 1. Enable required Google Cloud APIs
run_cmd gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  cloudscheduler.googleapis.com \
  secretmanager.googleapis.com \
  firestore.googleapis.com \
  firebaserules.googleapis.com \
  serviceusage.googleapis.com \
  storage.googleapis.com \
  logging.googleapis.com \
  --project="$GCP_PROJECT_ID" \
  --quiet

# 2. Ensure dedicated least-privilege service accounts
ensure_sa() {
  local sa_name="$1"
  local sa_email="$2"
  local display_name="$3"
  if [[ "$DRY_RUN" -eq 1 ]] || ! gcloud iam service-accounts describe "$sa_email" --project="$GCP_PROJECT_ID" --quiet >/dev/null 2>&1; then
    run_cmd gcloud iam service-accounts create "$sa_name" \
      --display-name="$display_name" \
      --project="$GCP_PROJECT_ID" \
      --quiet
    if [[ "$DRY_RUN" -eq 0 ]]; then
      sleep 10
    fi
  fi
}

ensure_sa "$RUNTIME_SA_NAME" "$RUNTIME_SA_EMAIL" "Gridlock Cloud Run Runtime"
ensure_sa "$SCHEDULER_SA_NAME" "$SCHEDULER_SA_EMAIL" "Gridlock Cloud Scheduler Invoker"

for role in roles/datastore.user roles/logging.logWriter; do
  run_cmd gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" \
    --member="serviceAccount:${RUNTIME_SA_EMAIL}" \
    --role="$role" \
    --quiet
done

# 3. Ensure GCS bucket and apply 90-day lifecycle rules (quarantine/ + branches/ephemeral/)
if [[ "$DRY_RUN" -eq 1 ]] || ! gcloud storage buckets describe "$GRIDLOCK_ARTIFACT_BUCKET_URI" --project="$GCP_PROJECT_ID" --quiet >/dev/null 2>&1; then
  run_cmd gcloud storage buckets create "$GRIDLOCK_ARTIFACT_BUCKET_URI" \
    --project="$GCP_PROJECT_ID" \
    --location="$GCP_REGION" \
    --uniform-bucket-level-access \
    --quiet
fi

run_cmd gcloud storage buckets update "$GRIDLOCK_ARTIFACT_BUCKET_URI" \
  --lifecycle-file=infra/gcs-lifecycle.json \
  --project="$GCP_PROJECT_ID" \
  --quiet

run_cmd gcloud storage buckets add-iam-policy-binding "$GRIDLOCK_ARTIFACT_BUCKET_URI" \
  --member="serviceAccount:${RUNTIME_SA_EMAIL}" \
  --role="roles/storage.objectAdmin" \
  --project="$GCP_PROJECT_ID" \
  --quiet

# 4. Ensure Firestore (default) database and declarative rules/indexes/TTL
if [[ "$DRY_RUN" -eq 1 ]] || ! gcloud firestore databases describe --database="(default)" --project="$GCP_PROJECT_ID" --quiet >/dev/null 2>&1; then
  run_cmd gcloud firestore databases create \
    --database="(default)" \
    --location="$GCP_REGION" \
    --type=firestore-native \
    --project="$GCP_PROJECT_ID" \
    --quiet
fi

if [[ "$SKIP_FIRESTORE_DEPLOY" -eq 1 ]]; then
  echo "Skipping firestore.rules and firestore.indexes.json deployment (--skip-firestore-deploy)."
elif [[ "$DRY_RUN" -eq 1 ]] || command -v firebase >/dev/null 2>&1; then
  run_cmd firebase deploy --only firestore --project "$GCP_PROJECT_ID" --non-interactive
elif command -v npx >/dev/null 2>&1; then
  run_cmd env npm_config_bin_links=true npx --yes firebase-tools deploy --only firestore --project "$GCP_PROJECT_ID" --non-interactive
else
  echo "ERROR: firebase CLI (or npx) is required to deploy firestore.rules and firestore.indexes.json (install firebase-tools or pass --skip-firestore-deploy if already applied)." >&2
  exit 1
fi

# 5. Ensure Secret Manager secret GEMINI_API_KEY (never echo secret material)
if [[ "$DRY_RUN" -eq 1 ]] || ! gcloud secrets describe "$SECRET_NAME" --project="$GCP_PROJECT_ID" --quiet >/dev/null 2>&1; then
  run_cmd gcloud secrets create "$SECRET_NAME" \
    --replication-policy=automatic \
    --project="$GCP_PROJECT_ID" \
    --quiet
fi

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "[dry-run] Secret Manager version check/add for ${SECRET_NAME}"
elif gcloud secrets versions list "$SECRET_NAME" --filter="state=ENABLED" --limit=1 --format="value(name)" --project="$GCP_PROJECT_ID" --quiet | grep -q .; then
  echo "Secret ${SECRET_NAME} already has an enabled version; skipping version creation."
elif [[ -n "${GEMINI_API_KEY:-}" ]]; then
  printf '%s' "$GEMINI_API_KEY" | gcloud secrets versions add "$SECRET_NAME" \
    --data-file=- \
    --project="$GCP_PROJECT_ID" \
    --quiet
else
  echo "ERROR: Secret ${SECRET_NAME} has no enabled version and GEMINI_API_KEY is unset." >&2
  exit 1
fi

run_cmd gcloud secrets add-iam-policy-binding "$SECRET_NAME" \
  --member="serviceAccount:${RUNTIME_SA_EMAIL}" \
  --role="roles/secretmanager.secretAccessor" \
  --project="$GCP_PROJECT_ID" \
  --quiet

# 6. Ensure Artifact Registry repository and build container via Cloud Build
if [[ "$DRY_RUN" -eq 1 ]] || ! gcloud artifacts repositories describe "$AR_REPO" --location="$GCP_REGION" --project="$GCP_PROJECT_ID" --quiet >/dev/null 2>&1; then
  run_cmd gcloud artifacts repositories create "$AR_REPO" \
    --repository-format=docker \
    --location="$GCP_REGION" \
    --project="$GCP_PROJECT_ID" \
    --quiet
fi

run_cmd gcloud builds submit \
  --tag="$IMAGE_URI" \
  --project="$GCP_PROJECT_ID" \
  --quiet \
  .

# 7. Deploy Cloud Run Service (gridlock-api)
run_cmd gcloud run deploy "$SERVICE_NAME" \
  --image="$IMAGE_URI" \
  --region="$GCP_REGION" \
  --service-account="$RUNTIME_SA_EMAIL" \
  --allow-unauthenticated \
  --min-instances=0 \
  --max-instances=2 \
  --cpu=1 \
  --memory=512Mi \
  --concurrency=20 \
  --set-env-vars="GCP_PROJECT_ID=${GCP_PROJECT_ID},GRIDLOCK_ARTIFACT_BUCKET_URI=${GRIDLOCK_ARTIFACT_BUCKET_URI}" \
  --set-secrets="GEMINI_API_KEY=${SECRET_NAME}:latest" \
  --project="$GCP_PROJECT_ID" \
  --quiet

# 8. Deploy Cloud Run Job (gridlock-tdlr-sweep)
run_cmd gcloud run jobs deploy "$JOB_NAME" \
  --image="$IMAGE_URI" \
  --region="$GCP_REGION" \
  --service-account="$RUNTIME_SA_EMAIL" \
  --command=node \
  --args="scripts/run-cloud-run-job.mjs" \
  --tasks=1 \
  --max-retries=0 \
  --task-timeout=1800s \
  --cpu=1 \
  --memory=1Gi \
  --set-env-vars="GCP_PROJECT_ID=${GCP_PROJECT_ID},GRIDLOCK_ARTIFACT_BUCKET_URI=${GRIDLOCK_ARTIFACT_BUCKET_URI}" \
  --set-secrets="GEMINI_API_KEY=${SECRET_NAME}:latest" \
  --project="$GCP_PROJECT_ID" \
  --quiet

run_cmd gcloud run jobs add-iam-policy-binding "$JOB_NAME" \
  --region="$GCP_REGION" \
  --member="serviceAccount:${SCHEDULER_SA_EMAIL}" \
  --role="roles/run.invoker" \
  --project="$GCP_PROJECT_ID" \
  --quiet

# 9. Configure polite weekday Cloud Scheduler trigger (0 14 * * 1-5 UTC)
SCHEDULER_URI="https://${GCP_REGION}-run.googleapis.com/apis/run.googleapis.com/v1/namespaces/${GCP_PROJECT_ID}/jobs/${JOB_NAME}:run"
SCHEDULER_ACTION="create"

if [[ "$DRY_RUN" -eq 0 ]] && gcloud scheduler jobs describe "$SCHEDULER_JOB_NAME" --location="$GCP_REGION" --project="$GCP_PROJECT_ID" --quiet >/dev/null 2>&1; then
  SCHEDULER_ACTION="update"
fi

run_cmd gcloud scheduler jobs "$SCHEDULER_ACTION" http "$SCHEDULER_JOB_NAME" \
  --location="$GCP_REGION" \
  --schedule="$SCHEDULER_CRON" \
  --time-zone="$SCHEDULER_TIMEZONE" \
  --uri="$SCHEDULER_URI" \
  --http-method=POST \
  --oauth-service-account-email="$SCHEDULER_SA_EMAIL" \
  --project="$GCP_PROJECT_ID" \
  --quiet

# 10. Optional initial --backfill job execution (3-4 chronological era illustrations)
if [[ "$RUN_BACKFILL" -eq 1 ]]; then
  run_cmd gcloud run jobs execute "$JOB_NAME" \
    --region="$GCP_REGION" \
    --args="scripts/run-cloud-run-job.mjs,--backfill" \
    --wait \
    --project="$GCP_PROJECT_ID" \
    --quiet
else
  echo "To run initial historical backfill (2024..2026 eras):"
  echo "  gcloud run jobs execute ${JOB_NAME} --region=${GCP_REGION} --args=scripts/run-cloud-run-job.mjs,--backfill --wait --project=${GCP_PROJECT_ID}"
fi

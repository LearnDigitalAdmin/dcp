#!/usr/bin/env bash
# Run AFTER `firebase deploy --only functions`. Creates Cloud Scheduler jobs in a supported region that ping the
# private africa-south1 functions with an OIDC token. Idempotent (create or update).
set -euo pipefail
PROJECT="${PROJECT:-dcpyouthke}"
FN_REGION="${FN_REGION:-africa-south1}"
SCHED_REGION="${SCHED_REGION:-us-central1}"
SA="${SA:-296111850266-compute@developer.gserviceaccount.com}"
TZ_NAME="Africa/Nairobi"

gcloud services enable cloudscheduler.googleapis.com --project "$PROJECT"

upsert() { # name schedule function-id(lowercase cloud run service)
  local name=$1 sched=$2 svc=$3
  local url
  url=$(gcloud run services describe "$svc" --region "$FN_REGION" --project "$PROJECT" --format='value(status.url)')
  gcloud run services add-iam-policy-binding "$svc" --region "$FN_REGION" --project "$PROJECT" \
    --member "serviceAccount:$SA" --role roles/run.invoker >/dev/null
  local args=(--project "$PROJECT" --location "$SCHED_REGION" --schedule "$sched" --time-zone "$TZ_NAME"
    --uri "$url" --http-method POST --oidc-service-account-email "$SA" --oidc-token-audience "$url"
    --attempt-deadline 540s)
  if gcloud scheduler jobs describe "$name" --project "$PROJECT" --location "$SCHED_REGION" >/dev/null 2>&1; then
    gcloud scheduler jobs update http "$name" "${args[@]}"
  else
    gcloud scheduler jobs create http "$name" "${args[@]}"
  fi
}

upsert dcp-publish-live       "* * * * *"  publishlive
upsert dcp-release-holds      "0 * * * *"  releaseholds
upsert dcp-nightly-reconcile  "30 2 * * *" nightlyreconcile
echo "done"

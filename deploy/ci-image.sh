#!/usr/bin/env bash
# A hosted runner builds once. The release job publishes the same image that passed health checks.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]] || {
  echo "Run only on a disposable GitHub-hosted runner." >&2
  exit 1
}
umask 077
work=$(mktemp -d "$RUNNER_TEMP/askbase.XXXXXXXX")
export COMPOSE_PROJECT_NAME="askbaseci${GITHUB_RUN_ID}x${GITHUB_RUN_ATTEMPT}"
export ASKBASE_UID ASKBASE_GID
ASKBASE_UID=$(id -u)
ASKBASE_GID=$(id -g)
image="${COMPOSE_PROJECT_NAME}-app"
docker build --file backend/Dockerfile --tag "$image" \
  --label "org.opencontainers.image.source=$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" \
  --label "org.opencontainers.image.revision=$GITHUB_SHA" \
  --label "org.opencontainers.image.version=$(cat VERSION)" .

# Keep temporary credentials, bind mounts and the Compose project outside the checkout.
mkdir "$work/data" "$work/deploy"
cp compose.yaml "$work/"
# The PostgreSQL container runs its read-only bootstrap as a different user.
cp -p deploy/postgres-init.sql "$work/deploy/"
cp .env.example "$work/.env"
# shellcheck source=deploy/database.sh
source deploy/database.sh
cd "$work"
ensure_database_password docker
cleanup() {
  docker compose down --volumes --timeout 30
}
trap cleanup EXIT
docker compose up -d --no-build --wait --wait-timeout 240
curl -fsS http://127.0.0.1:8000/api/v1/auth/status | jq -e '.setup_required == true'
curl -fsS http://127.0.0.1:8000/askbase-widget.js -o /dev/null
docker compose stop worker backend
docker compose up -d --no-build --wait --wait-timeout 240
echo "TESTED_IMAGE=$image" >> "$GITHUB_ENV"

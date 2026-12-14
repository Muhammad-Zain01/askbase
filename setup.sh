#!/usr/bin/env bash
# The same Compose application runs on developer laptops and self-hosted servers.
set -Eeuo pipefail
cd "$(dirname "$0")"
umask 077
stage="Preparing AskBase"
die() { printf '\nAskBase error: %s\n' "$*" >&2; exit 1; }
trap 'die "$stage failed (line $LINENO). Check the error above, then retry."' ERR

usage() {
  cat <<'HELP'
Usage: ./setup.sh [command]

  install        Build and start AskBase (default). Existing data is kept.
  start          Start the installed version
  stop           Stop services without removing data
  restart        Stop and start services using the current configuration
  status         Show containers and health
  logs           Follow recent service logs (Ctrl+C to exit)
  backup         Briefly stop the running stack and save a private snapshot
  update         Back up, fast-forward a clean Git checkout and rebuild
  help           Show this guide
HELP
}

action=${1:-install}
case "$action" in
  help|--help|-h) usage; exit 0 ;;
  install|start|stop|restart|status|logs|backup|update) [[ $# -le 1 ]] || die "Unexpected arguments. Run ./setup.sh help." ;;
  *) usage >&2; die "Unknown command. Run ./setup.sh help." ;;
esac

# shellcheck source=deploy/docker.sh
source ./deploy/docker.sh
source ./deploy/database.sh
stage="Checking Docker"
ensure_docker
ASKBASE_UID=$(id -u)
ASKBASE_GID=$(id -g)
export ASKBASE_UID ASKBASE_GID
compose() {
  if [[ "${docker_cli[0]}" == sudo ]]; then
    sudo ASKBASE_UID="$ASKBASE_UID" ASKBASE_GID="$ASKBASE_GID" docker compose -f compose.yaml "$@"
  else
    docker compose -f compose.yaml "$@"
  fi
}

stage="Preparing local files. Check directory permissions and free space."
if [[ "$action" == install ]]; then
  if [[ ! -e .env ]]; then
    (set -C; cat .env.example >.env) || die "Cannot create .env. Check write access."
    echo "Created a private .env from .env.example."
  fi
  ensure_database_password "${docker_cli[@]}"
  mkdir -p data
fi
[[ -f .env && -r .env ]] || die "Missing or unreadable .env. Run ./setup.sh to initialize a new installation."
[[ -d data ]] || die "Missing data directory. Restore your data or run ./setup.sh for a new installation."
compose config --quiet || die "Invalid Compose configuration. Check .env and compose.yaml."

# Never evaluate .env as shell code. Read only the simple installation settings.
setting() { awk -F= -v key="$1" '$1==key {value=$2} END {print value}' .env; }
port=${ASKBASE_PORT:-$(setting ASKBASE_PORT)}
port=${port:-8000}

check_installation() {
  [[ -w data ]] || die "The current user needs write access to ./data. Run as the installation owner."
  local service value number used_ports=" "
  for value in SESSION_DAYS LOGIN_RATE_LIMIT SIGN_IN_AUDIT_DAYS RELEASE_RETENTION VISITOR_RATE_LIMIT HISTORY_RETENTION_DAYS; do
    number=$(setting "$value")
    [[ -z "$number" || "$number" =~ ^[1-9][0-9]*$ ]] || die "$value must be a positive integer in .env."
    if [[ "$value" == HISTORY_RETENTION_DAYS && -n "$number" && "$number" -gt 3650 ]]; then
      die "HISTORY_RETENTION_DAYS must be between 1 and 3650."
    fi
  done
  for service in backend postgres redis qdrant; do
    case "$service" in
      backend) value=$port ;;
      postgres) value=${ASKBASE_POSTGRES_PORT:-$(setting ASKBASE_POSTGRES_PORT)}; value=${value:-5433} ;;
      redis) value=${ASKBASE_REDIS_PORT:-$(setting ASKBASE_REDIS_PORT)}; value=${value:-6380} ;;
      qdrant) value=${ASKBASE_QDRANT_PORT:-$(setting ASKBASE_QDRANT_PORT)}; value=${value:-6333} ;;
    esac
    [[ "$value" =~ ^[1-9][0-9]{0,4}$ && "$value" -le 65535 ]] || die "Invalid port for $service in .env."
    [[ "$used_ports" != *" $value "* ]] || die "Port $value is assigned to more than one service in .env."
    used_ports+="$value "
    if [[ -z "$(compose ps --status running -q "$service")" ]] && (: >/dev/tcp/127.0.0.1/"$value") 2>/dev/null; then
      die "Port $value for $service is already in use. Stop ./run.sh or the conflicting service first, or change the port in .env."
    fi
  done
}

start_stack() {
  stage="Starting AskBase"
  if ! compose up -d --no-build --wait --wait-timeout 180; then
    compose ps -a >&2 || true
    die "Services did not become ready. Check ./setup.sh logs for the failing service. Check port conflicts, Docker storage and ./data permissions. Run ./setup.sh to rebuild missing images."
  fi
  echo "AskBase is running at http://127.0.0.1:$port"
}

backup() {
  local archive service
  stage="Preparing backup"
  for service in backend worker postgres qdrant redis; do
    [[ -n "$(compose ps --status running -q "$service")" ]] ||
      die "Backup requires the running Docker installation. Check ./setup.sh status ($service is missing)."
  done
  if [[ -n "${DATABASE_URL:-}" ]] || grep -q '^DATABASE_URL=.' .env; then
    die "The Compose snapshot only covers bundled PostgreSQL. Back up the configured database separately before updating."
  fi
  mkdir -p backups
  archive="backups/askbase-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
  [[ ! -e "$archive" ]] || die "A backup with this timestamp already exists."
  stage="Stopping services for a consistent backup"
  trap 'compose start postgres redis qdrant backend worker >&2 || echo "Could not restart services. Run ./setup.sh start." >&2' EXIT
  compose stop
  stage="Writing backup. Check disk space and permissions."
  if ! compose run --rm --no-deps -T snapshot >"$archive.partial" ||
     ! tar -tzf "$archive.partial" >/dev/null; then
    rm -f "$archive.partial"
    die "Snapshot failed validation. Check Docker output and free space. No upgrade was applied."
  fi
  mv "$archive.partial" "$archive"
  echo "Private backup saved to $archive. It includes encrypted credentials, their key and .env."
  trap - EXIT
  start_stack
}

case "$action" in
  status) compose ps -a ;;
  logs) compose logs --tail 100 --follow ;;
  stop) compose stop ;;
  start) check_installation; start_stack ;;
  restart) check_installation; compose stop; start_stack ;;
  backup) backup ;;
  update)
    stage="Checking for updates"
    git rev-parse --verify '@{upstream}' >/dev/null 2>&1 || die "Update requires a Git branch with a configured upstream."
    [[ -z "$(git status --porcelain)" ]] || die "Local changes found. Save your changes before updating."
    git fetch || die "Git fetch failed. Check the remote and network connection."
    git merge-base --is-ancestor HEAD '@{upstream}' || die "Local commits diverge from the upstream branch. Resolve them manually."
    if [[ "$(git rev-parse HEAD)" == "$(git rev-parse '@{upstream}')" ]]; then
      echo "Already up to date."
      exit 0
    fi
    backup
    git merge --ff-only '@{upstream}' || die "Could not fast-forward. Your backup is in backups/."
    exec ./setup.sh install
    ;;
  install)
    check_installation
    stage="Building AskBase"
    echo "Building the web app and worker in Docker. The first build downloads Node and Python dependencies."
    compose build backend || die "Image build failed. Check the build step above, registry access, disk space and Docker memory. Retry ./setup.sh after resolving the error."
    start_stack
    ;;
esac

#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PYTHON="$PROJECT_DIR/backend/.venv/bin/python"
VITE="$PROJECT_DIR/frontend/node_modules/vite/bin/vite.js"
backend_pid=""
frontend_pid=""
worker_pid=""

cleanup() {
  trap - EXIT INT TERM
  for pid in "$backend_pid" "$frontend_pid" "$worker_pid"; do
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      kill -TERM "$pid" 2>/dev/null || true
    fi
  done
  for pid in "$backend_pid" "$frontend_pid" "$worker_pid"; do
    if [[ -n "$pid" ]]; then
      wait "$pid" 2>/dev/null || true
    fi
  done
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

cd "$PROJECT_DIR"

for command in docker node; do
  if ! command -v "$command" >/dev/null 2>&1; then
    printf 'Missing required command: %s\n' "$command" >&2
    exit 1
  fi
done

if [[ ! -x "$PYTHON" ]]; then
  printf '%s\n' 'Create backend/.venv and install backend/requirements.txt first. See docs/GUIDE.md for setup instructions.' >&2
  exit 1
fi
if ! "$PYTHON" -c 'import celery, psycopg' >/dev/null 2>&1; then
  printf '%s\n' 'Install the updated backend dependencies with backend/.venv/bin/python -m pip install -r backend/requirements.txt.' >&2
  exit 1
fi
if [[ ! -f "$VITE" ]]; then
  printf '%s\n' 'Install frontend dependencies with: cd frontend && npm ci' >&2
  exit 1
fi
if [[ ! -f .env ]]; then
  cp .env.example .env
  printf '%s\n' 'Created .env from the development defaults.'
fi
if ! docker info >/dev/null 2>&1; then
  printf '%s\n' 'Start Docker Desktop, then run this script again.' >&2
  exit 1
fi

source ./deploy/database.sh
if [[ ! -f .env ]]; then
  (umask 077; set -C; cat .env.example >.env)
fi
ensure_database_password docker
printf '%s\n' 'Starting PostgreSQL, Qdrant and Redis for local development…'
if [[ -n "$(docker compose ps --status running -q backend worker)" ]]; then
  echo 'A Docker installation is running. Stop it with ./setup.sh stop before starting development.' >&2
  exit 1
fi
docker compose up -d --wait postgres redis qdrant

"$PYTHON" - <<'PY'
import socket
import time
import urllib.request

for port in (8000, 5173):
    for attempt in range(30):
        try:
            with socket.socket() as listener:
                listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                listener.bind(("127.0.0.1", port))
            break
        except OSError:
            if attempt == 29:
                raise SystemExit(f"Port {port} is busy. Stop the existing server and run ./run.sh again.")
            time.sleep(0.1)

for attempt in range(30):
    try:
        with urllib.request.urlopen("http://127.0.0.1:6333/readyz", timeout=2):
            break
    except OSError:
        if attempt == 29:
            raise SystemExit("Qdrant did not become ready. Check docker compose logs qdrant.")
        time.sleep(1)
PY

export QDRANT_URL="http://127.0.0.1:6333"
export REDIS_URL="redis://127.0.0.1:6380/0"
export DATA_DIR="$PROJECT_DIR/data"

printf '%s\n' 'Applying PostgreSQL migrations…'
(cd "$PROJECT_DIR/backend" && "$PYTHON" -m alembic upgrade head)

(
  cd "$PROJECT_DIR/backend"
  exec "$PYTHON" -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
) &
backend_pid=$!

(
  cd "$PROJECT_DIR/backend"
  exec "$PYTHON" -m app.workers.worker
) &
worker_pid=$!

(
  cd "$PROJECT_DIR/frontend"
  exec node "$VITE" --host 127.0.0.1 --port 5173 --strictPort --clearScreen false
) &
frontend_pid=$!

printf '\n%s\n' \
  'Frontend: http://127.0.0.1:5173' \
  'API docs: http://127.0.0.1:8000/docs' \
  'Qdrant: http://127.0.0.1:6333/dashboard' \
  'Press Ctrl+C to stop the frontend, API and worker. PostgreSQL, Redis and Qdrant stay running.'

# Bash 3.2 on macOS does not support wait -n.
while kill -0 "$backend_pid" 2>/dev/null && kill -0 "$frontend_pid" 2>/dev/null && kill -0 "$worker_pid" 2>/dev/null; do
  sleep 1
done
printf '%s\n' 'A development process stopped. Shutting down the others.' >&2
exit 1

#!/usr/bin/env bash
# The runner refuses non-loopback/default ports and nonempty brokers or Qdrant collections.
set -euo pipefail
cd backend
export PYTHONPATH=.
broker=${TEST_WORKER_REDIS_URL%/*}
# Redis has 16 databases. The backend tests used number 2 of this broker.
free=(0 1 3 4 5 6 7 8 9 10 11 12 13 14)
run=0
for journey in E0-A E4-D E3-D E3-G E3-H E3-I E3-N; do
  for width in 360 1440; do
    echo "Running $journey at $width"
    TEST_WORKER_REDIS_URL="$broker/${free[run]}" python tests/workspace.py "$journey" "$width"
    run=$((run + 1))
  done
done

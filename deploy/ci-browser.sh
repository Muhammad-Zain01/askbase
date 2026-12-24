#!/usr/bin/env bash
# The runner refuses non-loopback/default ports and nonempty brokers or Qdrant collections.
set -euo pipefail
cd backend
export PYTHONPATH=.
broker=${TEST_WORKER_REDIS_URL%/*}
db=3
for journey in E0-A E4-D E3-D E3-G E3-H E3-I; do
  for width in 360 1440; do
    echo "Running $journey at $width"
    TEST_WORKER_REDIS_URL="$broker/$db" python tests/workspace.py "$journey" "$width"
    db=$((db + 1))
  done
done

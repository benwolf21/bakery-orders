#!/bin/bash
# Keeps the practice server on port 3077 running, restarts it if it stops, and keeps the Mac awake while it runs.
cd "$(dirname "$0")/.."
export BAKERY_DEMO=1 PORT=3077
while true; do
  caffeinate -i node --no-warnings server/index.js >> data/server.log 2>&1
  sleep 2
done

#!/usr/bin/env bash
# Stops the stack. --purge also removes the n8n data volume and the network.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f out/pdf.pid ]; then kill "$(cat out/pdf.pid)" 2>/dev/null || true; fi
docker rm -f invoice-run-n8n invoice-run-mailpit >/dev/null 2>&1 || true
if [ "${1:-}" = "--purge" ]; then
  docker volume rm invoice-run-n8n-data >/dev/null 2>&1 || true
  docker network rm invoice-run >/dev/null 2>&1 || true
fi
echo stopped

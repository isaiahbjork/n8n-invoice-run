#!/usr/bin/env bash
# Starts the local stack: n8n 3.4.4 and Mailpit in Docker, the PDF service on
# the host. Same services as docker-compose.yml, with plain `docker run` for
# machines without the compose plugin.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a && . ./.env.example && { [ -f .env ] && . ./.env || true; } && set +a
N8N_PORT=${N8N_URL##*:}
MAILPIT_PORT=${MAILPIT_URL##*:}

docker network create invoice-run >/dev/null 2>&1 || true
docker rm -f invoice-run-n8n invoice-run-mailpit >/dev/null 2>&1 || true
docker run -d --name invoice-run-mailpit --network invoice-run -p "$MAILPIT_PORT":8025 \
  axllent/mailpit:v1.34.1 >/dev/null
docker run -d --name invoice-run-n8n --network invoice-run -p "$N8N_PORT":5678 \
  --add-host host.docker.internal:host-gateway \
  -v invoice-run-n8n-data:/home/node/.n8n \
  -e GENERIC_TIMEZONE=Europe/London -e TZ=Europe/London \
  -e WEBHOOK_URL="http://localhost:$N8N_PORT/" \
  -e N8N_BLOCK_ENV_ACCESS_IN_NODE=false -e NODE_FUNCTION_ALLOW_BUILTIN=crypto \
  -e N8N_DIAGNOSTICS_ENABLED=false -e N8N_PERSONALIZATION_ENABLED=false -e N8N_SECURE_COOKIE=false \
  -e PDF_SERVICE_URL="http://host.docker.internal:$PDF_PORT" -e PDF_TOKEN="$PDF_TOKEN" \
  -e STRIPE_WEBHOOK_SECRET="$STRIPE_WEBHOOK_SECRET" \
  -e FINANCE_EMAIL="$FINANCE_EMAIL" \
  -e INVOICE_FROM="Marlow Finch accounts <accounts@marlowfinch.test>" \
  n8nio/n8n:3.4.4 >/dev/null

mkdir -p out
if [ -f out/pdf.pid ] && kill -0 "$(cat out/pdf.pid)" 2>/dev/null; then kill "$(cat out/pdf.pid)"; sleep 0.5; fi
PDF_PORT=$PDF_PORT PDF_TOKEN=$PDF_TOKEN nohup node pdf/server.mjs > out/pdf.log 2>&1 &
echo $! > out/pdf.pid

printf 'waiting for n8n'
for _ in $(seq 1 90); do
  curl -sf "http://localhost:$N8N_PORT/healthz" >/dev/null 2>&1 && curl -sf "http://localhost:$PDF_PORT/health" >/dev/null 2>&1 && break
  printf '.'; sleep 1
done
echo
echo "n8n      $N8N_URL"
echo "Mailpit  $MAILPIT_URL"
echo "PDFs     http://localhost:$PDF_PORT"

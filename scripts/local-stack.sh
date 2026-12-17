#!/usr/bin/env bash
# Starts the local Azure stack without needing docker-compose.
#
#   ./scripts/local-stack.sh up|down|status|logs|reset
#
# Works with either docker or podman — whichever is on PATH. If you do have
# compose available, `docker compose up -d` using the repo's docker-compose.yml
# is equivalent.
set -euo pipefail

COSMOS_IMAGE='mcr.microsoft.com/cosmosdb/linux/azure-cosmos-emulator:vnext-preview'
AZURITE_IMAGE='mcr.microsoft.com/azure-storage/azurite:latest'
COSMOS_NAME='minton-cosmos'
AZURITE_NAME='minton-azurite'

if command -v docker >/dev/null 2>&1; then
  RUNTIME=docker
elif command -v podman >/dev/null 2>&1; then
  RUNTIME=podman
else
  echo "Neither docker nor podman found on PATH." >&2
  exit 1
fi

running() { "$RUNTIME" ps --format '{{.Names}}' 2>/dev/null | grep -qx "$1"; }
exists()  { "$RUNTIME" ps -a --format '{{.Names}}' 2>/dev/null | grep -qx "$1"; }

start_cosmos() {
  if running "$COSMOS_NAME"; then echo "   cosmos    already running"; return; fi
  exists "$COSMOS_NAME" && "$RUNTIME" rm -f "$COSMOS_NAME" >/dev/null
  "$RUNTIME" run -d --name "$COSMOS_NAME" \
    -p 8081:8081 -p 1234:1234 \
    -e PROTOCOL=http \
    "$COSMOS_IMAGE" >/dev/null
  echo "   cosmos    starting on http://localhost:8081"
}

start_azurite() {
  if running "$AZURITE_NAME"; then echo "   azurite   already running"; return; fi
  exists "$AZURITE_NAME" && "$RUNTIME" rm -f "$AZURITE_NAME" >/dev/null
  "$RUNTIME" run -d --name "$AZURITE_NAME" \
    -p 10000:10000 -p 10001:10001 -p 10002:10002 \
    "$AZURITE_IMAGE" \
    azurite --blobHost 0.0.0.0 --queueHost 0.0.0.0 --tableHost 0.0.0.0 --skipApiVersionCheck >/dev/null
  echo "   azurite   starting on http://localhost:10000"
}

wait_for_cosmos() {
  printf '   waiting for the Cosmos gateway'
  for _ in $(seq 1 60); do
    if curl -fsS -m 2 http://localhost:8081/ >/dev/null 2>&1; then
      echo " — ready"
      return 0
    fi
    printf '.'
    sleep 1
  done
  echo
  echo "Cosmos emulator did not come up. Logs:" >&2
  "$RUNTIME" logs --tail 30 "$COSMOS_NAME" >&2
  return 1
}

case "${1:-up}" in
  up)
    echo "==> Starting the local Azure stack with $RUNTIME"
    start_cosmos
    start_azurite
    wait_for_cosmos
    echo
    echo "Cosmos data explorer: http://localhost:1234"
    echo "Next: npm run seed --prefix api && npm run dev"
    ;;
  down)
    echo "==> Stopping"
    "$RUNTIME" rm -f "$COSMOS_NAME" "$AZURITE_NAME" >/dev/null 2>&1 || true
    echo "   stopped (data is discarded — these containers are ephemeral)"
    ;;
  reset)
    "$0" down
    "$0" up
    ;;
  status)
    for name in "$COSMOS_NAME" "$AZURITE_NAME"; do
      if running "$name"; then echo "   $name: running"; else echo "   $name: stopped"; fi
    done
    ;;
  logs)
    "$RUNTIME" logs -f "${2:-$COSMOS_NAME}"
    ;;
  *)
    echo "Usage: $0 up|down|status|logs [container]|reset" >&2
    exit 1
    ;;
esac

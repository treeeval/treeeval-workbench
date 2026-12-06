#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

RESET=false
if [ "${1:-}" = "--reset" ]; then
  RESET=true
elif [ "$#" -ne 0 ]; then
  echo "用法: ./scripts/up.sh [--reset]" >&2
  exit 2
fi

if [ ! -f deploy/.env ]; then
  cp deploy/.env.example deploy/.env
fi

compose() {
  docker compose -p zhiwei -f deploy/docker-compose.yml "$@"
}

if [ "$RESET" = true ]; then
  compose down -v --remove-orphans
fi

compose up -d --build

if [ "$RESET" = true ]; then
  node scripts/seed-demo.mjs
fi

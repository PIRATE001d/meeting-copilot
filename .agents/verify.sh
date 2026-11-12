#!/usr/bin/env bash
# Verification gates for Meeting Copilot.
# Full (CI):          bash .agents/verify.sh   (pytest needs Postgres: make infra)
# Fast (pre-commit):  bash .agents/verify.sh --fast
set -euo pipefail
cd "$(dirname "$0")/.."
fast=0
[ "${1:-}" = "--fast" ] && fast=1

echo "== frontend lint =="
(cd frontend && npm run lint)

echo "== frontend types =="
(cd frontend && npx tsc -b)

if (( ! fast )); then
  echo "== backend tests =="
  (cd backend && uv run pytest -q)

  echo "== frontend tests =="
  (cd frontend && npm test)

  echo "== frontend build =="
  (cd frontend && npm run build)
fi

echo "verify: OK"

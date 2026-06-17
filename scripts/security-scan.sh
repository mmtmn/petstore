#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STRICT=0
SKIP_TRIVY=0
SKIP_BUN=0

usage() {
  cat <<'EOF'
Usage: ./scripts/security-scan.sh [--strict] [--skip-trivy] [--skip-bun]

Runs the project security checks:
  - Bun Security Scanner API with OSV for root dependencies.
  - Bun Security Scanner API with OSV for apps/sim-web dependencies.
  - Trivy filesystem scan for vulnerabilities, secrets, and Dockerfile/config issues.

Options:
  --strict      Make Trivy fail on HIGH/CRITICAL findings.
  --skip-trivy  Do not run Trivy.
  --skip-bun    Do not run Bun OSV scans.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --strict)
      STRICT=1
      ;;
    --skip-trivy)
      SKIP_TRIVY=1
      ;;
    --skip-bun)
      SKIP_BUN=1
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

require_cmd() {
  local cmd="$1"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Missing required command: $cmd" >&2
    exit 127
  fi
}

run_bun_scan() {
  require_cmd bun
  echo "==> Bun OSV scan: root"
  (cd "$ROOT_DIR" && bun pm scan)
  echo
  echo "==> Bun OSV scan: apps/sim-web"
  (cd "$ROOT_DIR/apps/sim-web" && bun pm scan)
}

run_trivy_scan() {
  require_cmd trivy
  local exit_code=0
  if [[ "$STRICT" -eq 1 ]]; then
    exit_code=1
  fi

  echo
  echo "==> Trivy filesystem scan"
  trivy fs "$ROOT_DIR" \
    --scanners vuln,secret,misconfig \
    --severity HIGH,CRITICAL \
    --exit-code "$exit_code" \
    --skip-dirs "$ROOT_DIR/node_modules" \
    --skip-dirs "$ROOT_DIR/apps/sim-web/node_modules" \
    --skip-dirs "$ROOT_DIR/apps/sim-web/.next" \
    --skip-dirs "$ROOT_DIR/.git" \
    --skip-dirs "$ROOT_DIR/data" \
    --skip-files "$ROOT_DIR/.env" \
    --skip-files "$ROOT_DIR/.env.*" \
    --skip-files "$ROOT_DIR/tmux-*.log" \
    --skip-files "$ROOT_DIR/*.log" \
    --no-progress
}

if [[ "$SKIP_BUN" -eq 0 ]]; then
  run_bun_scan
fi

if [[ "$SKIP_TRIVY" -eq 0 ]]; then
  run_trivy_scan
fi

echo
echo "Security scan completed."

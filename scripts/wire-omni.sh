#!/usr/bin/env bash
set -euo pipefail

INSTANCE_ID="${1:-}"
if [[ -z "$INSTANCE_ID" ]]; then
  echo "Usage: ./scripts/wire-omni.sh <omni-instance-id>" >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AGENT_NAME="${PETCARE_AGENT_NAME:-petcare-concierge}"
MODE="${OMNI_CONNECT_MODE:-turn-based}"
REPLY_FILTER="${OMNI_REPLY_FILTER:-filtered}"
NATS_URL="${GENIE_NATS_URL:-localhost:4222}"

if ! command -v omni >/dev/null 2>&1; then
  echo "omni is not installed. Run ./scripts/bootstrap-upstreams.sh first." >&2
  exit 1
fi

"$ROOT_DIR/scripts/register-agent.sh"

omni connect "$INSTANCE_ID" "$AGENT_NAME" \
  --mode "$MODE" \
  --reply-filter "$REPLY_FILTER" \
  --nats-url "$NATS_URL"

echo
echo "Start Genie bridge/server if it is not already running:"
echo "  genie serve start"
echo
echo "For WhatsApp QR pairing:"
echo "  omni instances qr $INSTANCE_ID --no-watch"
echo
echo "If QR scans but does not connect, use a pairing code:"
echo "  omni instances pair $INSTANCE_ID --phone +5511999999999"

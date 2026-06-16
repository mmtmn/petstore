#!/usr/bin/env bash
set -euo pipefail

if ! command -v bun >/dev/null 2>&1; then
  echo "Bun is required. Install from https://bun.sh and re-run." >&2
  exit 1
fi

export PATH="$HOME/.bun/bin:$PATH"

if ! command -v pm2 >/dev/null 2>&1; then
  echo "Installing PM2 for Omni process management..."
  bun add -g pm2
else
  echo "PM2 already installed: $(command -v pm2)"
fi

if ! command -v tmux >/dev/null 2>&1; then
  echo "tmux is required by Genie. On Ubuntu, run: sudo apt install -y tmux" >&2
  echo "Continuing for now; Genie Omni bridge will not run until tmux is available." >&2
else
  echo "tmux already installed: $(command -v tmux)"
fi

if ! command -v genie >/dev/null 2>&1; then
  echo "Installing Genie..."
  curl -fsSL https://raw.githubusercontent.com/automagik-dev/genie/main/install.sh | bash
else
  echo "Genie already installed: $(command -v genie)"
fi

if ! command -v omni >/dev/null 2>&1; then
  echo "Installing Omni CLI..."
  curl -fsSL https://raw.githubusercontent.com/automagik-dev/omni/main/install-client.sh | bash
else
  echo "Omni already installed: $(command -v omni)"
fi

bun install
bun run seed

echo
echo "Next:"
echo "  1. Start or authenticate Omni: omni install  OR  omni auth status"
echo "  2. Create/connect WhatsApp:  omni instances create --name petcare-wa --channel whatsapp-baileys"
echo "  3. Scan QR:                 omni instances qr <instance-id> --no-watch"
echo "  4. Register agent:          ./scripts/register-agent.sh"
echo "  5. Wire instance:           ./scripts/wire-omni.sh <instance-id>"

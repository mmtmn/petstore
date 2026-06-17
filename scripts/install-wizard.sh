#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
START_STACK=1
WITH_WHATSAPP=0
INSTANCE_NAME="petcare-wa"

usage() {
  cat <<'EOF'
Usage: ./scripts/install-wizard.sh [--with-whatsapp] [--instance-name name] [--no-start]

Installs and starts the Pet Store demo as far as the host OS allows.

What it does automatically:
  - Detects Linux, WSL, or macOS.
  - Installs Bun in the current user when missing.
  - Installs PM2, Genie, Omni, project dependencies, and sim-web dependencies.
  - Creates .env from .env.example and sets PETSTORE_REPO_ROOT.
  - Starts Postgres with Docker Compose.
  - Runs ops migrations.
  - Starts ops daemon, sim API, and sim web in tmux sessions.

What it does not do silently:
  - It does not run sudo. If system packages are missing, it prints the exact command.
  - It cannot scan the WhatsApp QR for you.

Options:
  --with-whatsapp       Also run Omni install/start, register Genie agent, create/connect a WhatsApp instance, and print QR/pairing steps.
  --instance-name name  Omni instance name to create/use with --with-whatsapp. Default: petcare-wa.
  --no-start            Install dependencies and migrate, but do not start tmux services.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --with-whatsapp)
      WITH_WHATSAPP=1
      ;;
    --instance-name)
      INSTANCE_NAME="${2:-}"
      if [[ -z "$INSTANCE_NAME" ]]; then
        echo "--instance-name requires a value" >&2
        exit 2
      fi
      shift
      ;;
    --no-start)
      START_STACK=0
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

command_exists() {
  command -v "$1" >/dev/null 2>&1
}

detect_os() {
  local kernel
  kernel="$(uname -s)"
  if [[ "$kernel" == "Darwin" ]]; then
    echo "macos"
    return
  fi
  if [[ "$kernel" == "Linux" ]]; then
    if grep -qi microsoft /proc/version 2>/dev/null || [[ -n "${WSL_DISTRO_NAME:-}" ]]; then
      echo "wsl"
    else
      echo "linux"
    fi
    return
  fi
  echo "unknown"
}

print_system_package_guidance() {
  local os="$1"
  local missing=()

  for cmd in git curl unzip tmux docker go; do
    command_exists "$cmd" || missing+=("$cmd")
  done

  if [[ "${#missing[@]}" -eq 0 ]]; then
    echo "System packages look available."
    return
  fi

  echo
  echo "Missing system commands: ${missing[*]}"
  case "$os" in
    linux|wsl)
      echo "Run this sudo command, then re-run the wizard:"
      echo "  sudo apt update && sudo apt install -y git curl unzip tmux docker.io docker-compose-plugin golang"
      echo "  sudo usermod -aG docker \"\$USER\""
      echo "After adding the docker group, close and reopen the terminal."
      ;;
    macos)
      if command_exists brew; then
        echo "Run:"
        echo "  brew install git tmux go"
        echo "Install Docker Desktop from https://www.docker.com/products/docker-desktop/ and start it."
      else
        echo "Install Homebrew and Docker Desktop, then re-run:"
        echo "  /bin/bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\""
        echo "  brew install git tmux go"
      fi
      ;;
    *)
      echo "Unsupported OS. Use Linux, macOS, or Windows via WSL2."
      ;;
  esac
  echo
}

ensure_bun() {
  export PATH="$HOME/.bun/bin:$HOME/.local/bin:$HOME/.npm-global/bin:$PATH"
  if command_exists bun; then
    echo "Bun: $(command -v bun)"
    return
  fi
  echo "Installing Bun for current user..."
  curl -fsSL https://bun.sh/install | bash
  export PATH="$HOME/.bun/bin:$PATH"
  command_exists bun || {
    echo "Bun install did not put bun on PATH. Open a new terminal and re-run." >&2
    exit 1
  }
}

ensure_env_file() {
  if [[ ! -f "$ROOT_DIR/.env" ]]; then
    cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
    echo "Created .env from .env.example"
  fi

  local tmp
  tmp="$(mktemp)"
  awk -v root="$ROOT_DIR" '
    BEGIN { done = 0 }
    /^PETSTORE_REPO_ROOT=/ { print "PETSTORE_REPO_ROOT=" root; done = 1; next }
    { print }
    END { if (!done) print "PETSTORE_REPO_ROOT=" root }
  ' "$ROOT_DIR/.env" > "$tmp"
  mv "$tmp" "$ROOT_DIR/.env"
}

install_project_dependencies() {
  echo
  echo "Installing root dependencies..."
  (cd "$ROOT_DIR" && bun install)

  echo
  echo "Installing sim-web dependencies..."
  (cd "$ROOT_DIR/apps/sim-web" && bun install)
}

seed_domain_database() {
  echo
  echo "Seeding domain database..."
  (cd "$ROOT_DIR" && bun run seed)
}

install_upstreams() {
  echo
  echo "Installing/checking PM2, Genie, and Omni..."
  (cd "$ROOT_DIR" && ./scripts/bootstrap-upstreams.sh --skip-project-setup)
}

start_tmux_session() {
  local name="$1"
  local command="$2"

  if ! command_exists tmux; then
    echo "tmux missing; cannot start $name automatically."
    return 1
  fi

  if tmux has-session -t "$name" 2>/dev/null; then
    echo "tmux session already running: $name"
    return 0
  fi

  tmux new-session -d -s "$name" "$command"
  echo "Started tmux session: $name"
}

wait_for_postgres() {
  echo
  echo "Waiting for Postgres to accept connections..."
  for attempt in $(seq 1 30); do
    if (cd "$ROOT_DIR" && docker compose exec -T postgres pg_isready -U petstore -d petstore >/dev/null 2>&1); then
      echo "Postgres is ready."
      return 0
    fi
    sleep 1
    if [[ "$attempt" -eq 30 ]]; then
      echo "Postgres did not become ready after 30 seconds." >&2
      (cd "$ROOT_DIR" && docker compose ps postgres) >&2 || true
      return 1
    fi
  done
}

start_local_stack() {
  if ! command_exists docker; then
    echo "Docker missing; skipping Postgres and local service startup."
    return
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "Docker is installed but not reachable. Start Docker or fix group permissions, then run:"
    echo "  docker compose up -d postgres"
    echo "  bun run ops:migrate"
    return
  fi
  if ! docker compose version >/dev/null 2>&1; then
    echo "Docker Compose plugin is missing. Install docker-compose-plugin, then re-run the wizard."
    return
  fi

  echo
  echo "Starting Postgres..."
  (cd "$ROOT_DIR" && docker compose up -d postgres)
  wait_for_postgres

  echo
  echo "Running ops migration..."
  (cd "$ROOT_DIR" && set -a && source .env && set +a && bun run ops:migrate)

  if [[ "$START_STACK" -eq 0 ]]; then
    return
  fi

  local root_q
  root_q="$(printf '%q' "$ROOT_DIR")"
  local common="cd $root_q && export PATH=\"\$HOME/.bun/bin:\$HOME/.local/bin:\$HOME/.npm-global/bin:\$PATH\" && set -a && source .env && set +a"

  start_tmux_session "petstore-ops" "$common && bun run ops:daemon" || true
  start_tmux_session "petstore-sim-api" "$common && bun run sim:api" || true
  start_tmux_session "petstore-sim-web" "$common && bun run sim:web" || true

  echo
  echo "Local URLs:"
  echo "  Simulation dashboard: http://localhost:3000"
  echo "  Simulation API:       http://localhost:8790/health"
  echo "  Pet Store API:          http://localhost:8787/health  (run 'bun run dev' if needed)"
}

setup_whatsapp() {
  if [[ "$WITH_WHATSAPP" -eq 0 ]]; then
    return
  fi

  echo
  echo "Configuring Omni/Genie WhatsApp path..."
  omni install || true
  omni start || true

  local create_output instance_id
  create_output="$(omni instances create --name "$INSTANCE_NAME" --channel whatsapp-baileys 2>&1 || true)"
  echo "$create_output"
  instance_id="$(printf '%s\n' "$create_output" | grep -Eo '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}' | head -1 || true)"

  if [[ -z "$instance_id" ]]; then
    (cd "$ROOT_DIR" && PETSTORE_REGISTER_PROJECT_SETUP=0 ./scripts/register-agent.sh)
    echo
    echo "Could not infer the Omni instance id automatically. Run:"
    echo "  omni instances list"
    echo "  ./scripts/wire-omni.sh <instance-id>"
    echo "  genie serve start"
    echo "  omni instances connect <instance-id> --force-new-qr"
    echo "  omni instances qr <instance-id> --no-watch"
    return
  fi

  (cd "$ROOT_DIR" && PETSTORE_REGISTER_PROJECT_SETUP=0 ./scripts/wire-omni.sh "$instance_id")
  genie serve start || true
  omni instances connect "$instance_id" --force-new-qr || true

  echo
  echo "Scan this QR from WhatsApp > Aparelhos conectados:"
  omni instances qr "$instance_id" --no-watch || true
  echo
  echo "If QR fails, use pairing code:"
  echo "  omni instances pair $instance_id --phone +55SEU_NUMERO"
}

main() {
  local os
  os="$(detect_os)"
  echo "Detected OS: $os"
  print_system_package_guidance "$os"
  ensure_bun
  ensure_env_file
  install_upstreams
  install_project_dependencies
  seed_domain_database
  start_local_stack
  setup_whatsapp

  echo
  echo "Wizard finished."
  echo "Useful checks:"
  echo "  bun run validate"
  echo "  bun run security:scan"
  echo "  tmux ls"
}

main

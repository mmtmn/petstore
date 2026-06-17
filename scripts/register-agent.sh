#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AGENT_NAME="${PETCARE_AGENT_NAME:-petcare-concierge}"
AGENT_DIR="$ROOT_DIR/agents/petcare-concierge"
GENIE_SCOPE="${GENIE_AGENT_SCOPE:-global}"
CODEX_MODEL="${PETCARE_CODEX_MODEL:-gpt-5.4}"
DESCRIPTION="WhatsApp Pet Store Concierge backed by SQLite, MCP, HTTP API, and CLI tools"
RUN_PROJECT_SETUP="${PETSTORE_REGISTER_PROJECT_SETUP:-1}"

case "$GENIE_SCOPE" in
  global)
    SCOPE_ARGS=(--global)
    ;;
  project)
    SCOPE_ARGS=()
    ;;
  *)
    echo "GENIE_AGENT_SCOPE must be either 'global' or 'project'." >&2
    exit 1
    ;;
esac

if [[ ! "$AGENT_NAME" =~ ^[a-zA-Z0-9._/-]+$ ]]; then
  echo "PETCARE_AGENT_NAME contains unsupported characters for Genie registration: $AGENT_NAME" >&2
  exit 1
fi

if ! command -v genie >/dev/null 2>&1; then
  echo "genie is not installed. Run ./scripts/bootstrap-upstreams.sh first." >&2
  exit 1
fi

if [[ "$RUN_PROJECT_SETUP" -eq 1 ]]; then
  bun install
  bun run seed
else
  echo "Skipping project dependency install/seed before Genie registration."
fi

if genie dir ls "$AGENT_NAME" --json >/dev/null 2>&1; then
  echo "Genie agent already registered: $AGENT_NAME"
else
  genie agent register "$AGENT_NAME" \
    --dir "$AGENT_DIR" \
    --prompt-mode append \
    --skip-omni \
    "${SCOPE_ARGS[@]}"
fi

sql_escape() {
  printf "%s" "$1" | sed "s/'/''/g"
}

AGENT_NAME_SQL="$(sql_escape "$AGENT_NAME")"
AGENT_DIR_SQL="$(sql_escape "$AGENT_DIR")"
DESCRIPTION_SQL="$(sql_escape "$DESCRIPTION")"
CODEX_MODEL_SQL="$(sql_escape "$CODEX_MODEL")"

genie db query "
UPDATE agents
SET
  repo_path = '${AGENT_DIR_SQL}',
  metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
    'dir', '${AGENT_DIR_SQL}',
    'provider', 'codex',
    'model', '${CODEX_MODEL_SQL}',
    'color', 'green',
    'description', '${DESCRIPTION_SQL}',
    'permissions', jsonb_build_object(
      'preset', 'full',
      'allow', jsonb_build_array('Bash', 'Read')
    )
  )
WHERE id = 'dir:${AGENT_NAME_SQL}' OR role = '${AGENT_NAME_SQL}';
" >/dev/null

if ! genie dir ls "$AGENT_NAME" --json >/dev/null 2>&1; then
  echo "Genie registered the agent but cannot resolve it with 'genie dir ls $AGENT_NAME'." >&2
  echo "Try GENIE_AGENT_SCOPE=global ./scripts/register-agent.sh or run from the Genie workspace that owns this repo." >&2
  exit 1
fi

echo "Registered Genie agent:"
genie dir ls "$AGENT_NAME"

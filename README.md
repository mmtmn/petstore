# Agente Conversacional no WhatsApp - PetCare Concierge

Agente para WhatsApp que atende uma operacao de pet shop, adocao e clinica veterinaria. O canal e o WhatsApp via Omni/Baileys; a orquestracao do agente e o Genie; a capacidade real vem de uma camada local de ferramentas com SQLite, HTTP API, CLI e MCP.

## O Que Ele Faz

- Consulta estoque de produtos pet.
- Lista animais disponiveis para adocao.
- Cria leads de adocao e marca o animal como `pending`.
- Faz triagem veterinaria por regras de seguranca e cria solicitacao de consulta.
- Reserva produtos e reduz estoque.
- Cria notificacoes internas para equipe de veterinaria, adocao e estoque.

## Arquitetura

```text
WhatsApp
  |
  v
Omni instance (whatsapp-baileys)
  |
  v
Omni agent dispatcher -> nats-genie provider
  |
  v
NATS: omni.message.<instance>.<chat>
  |
  v
Genie omni bridge -> petcare-concierge agent (provider: codex)
  |
  v
./petcare-tool -> Bun/TypeScript service -> SQLite
  |
  v
omni.reply.<instance>.<chat> -> WhatsApp
```

The same domain layer is also exposed as:

- HTTP API: `bun run dev`
- MCP server: `bun run mcp`
- Codex/Claude-friendly CLI: `bun run petcare -- ...`

## Why This Design

The literature review pushed the design away from a prompt wrapper:

- RAG surveys emphasize grounding generated answers in dynamic external data to reduce stale or hallucinated answers, especially in knowledge-heavy domains.
- Agentic RAG literature highlights tool use, planning, explicit constraints, and evaluation beyond final text.
- Tool-learning surveys frame useful agents as systems that select and call external tools, then integrate results into the response.
- A 2025 WhatsApp/domain chatbot paper for animal certification reinforces the same pattern: domain-specific retrieval/tooling is the differentiator, not the chat channel alone.

Sources are listed in [docs/literature-review.md](docs/literature-review.md).

## Requirements

- Bun 1.3+
- Node 22+ only for ecosystem compatibility
- PM2 for Omni process management (`bun add -g pm2`)
- tmux for Genie Omni sessions (`sudo apt install -y tmux` on Ubuntu)
- A working Codex or Claude Code setup for Genie
- Omni installed and authenticated
- Genie installed
- A WhatsApp account/number available for Baileys QR pairing

## Local Domain Validation

```bash
bun install
bun run validate
bun run smoke:domain
```

Run the HTTP API:

```bash
bun run dev
curl http://localhost:8787/health
curl "http://localhost:8787/inventory/search?query=racao&species=dog"
```

Run the MCP server:

```bash
bun run mcp
```

Run the CLI tool directly:

```bash
bun run petcare -- inventory-search --query "racao sensivel" --species dog --limit 3
bun run petcare -- adoptions --species cat --limit 5
bun run petcare -- triage --description "vomitando e sem comer"
```

## Genie + Omni + WhatsApp Setup

First install or verify upstream tools:

```bash
./scripts/bootstrap-upstreams.sh
```

If Omni is not already configured, run its setup wizard:

```bash
omni install
omni start
omni status
```

Create and pair a WhatsApp Baileys instance:

```bash
omni instances create --name petcare-wa --channel whatsapp-baileys
omni instances list
omni instances qr <instance-id> --watch
```

If QR codes expire too many times, Omni pauses QR generation until you manually reconnect:

```bash
omni instances connect <instance-id> --force-new-qr
omni instances qr <instance-id> --no-watch
```

Scan immediately; Baileys QR codes expire quickly.

Register this repo's Genie agent:

```bash
./scripts/register-agent.sh
```

The script defaults to `GENIE_AGENT_SCOPE=global` because `omni connect` resolves agents through Genie's active directory, which may not be the same project workspace as the current shell. Use `GENIE_AGENT_SCOPE=project ./scripts/register-agent.sh` only when this repo is already the active Genie workspace.

The script uses `genie agent register --skip-omni` and then ensures the Genie directory metadata contains `provider: codex`. This avoids the current `genie dir add` scaffold behavior, which can overwrite `agent.yaml` before the agent is wired.

Wire the Omni instance to the Genie agent:

```bash
./scripts/wire-omni.sh <instance-id>
```

Start Genie. The current upstream Omni/Genie flow starts the NATS bridge inside `genie serve`; if `omni connect` prints an older `genie omni start` hint, use this instead:

```bash
genie serve start
genie serve status
```

Now send a WhatsApp message to the paired number.

### Troubleshooting Preflight

```bash
genie doctor
omni status
genie dir ls petcare-concierge --json
```

Expected before the final WhatsApp test:

- `genie doctor` has `tmux` available and the Omni bridge can be started with `genie serve start`.
- `omni status` shows the API reachable.
- `genie dir ls petcare-concierge --json` includes `"provider": "codex"`.

## Useful WhatsApp Test Messages

```text
Oi, voces tem racao para cachorro adulto sensivel?
Quais gatos pequenos estao para adocao?
Quero adotar a Luna. Moro em apartamento e ja tive cachorro.
Meu cachorro esta vomitando e nao come desde ontem.
Reserva duas areias biodegradaveis para Carla, telefone +5511777777777.
```

## Agent Tool Contract

The Genie agent lives in [agents/petcare-concierge](agents/petcare-concierge). It uses `provider: codex` and calls [agents/petcare-concierge/petcare-tool](agents/petcare-concierge/petcare-tool), which jumps to the repo root and executes the JSON CLI.

Examples the agent can run inside a turn:

```bash
./petcare-tool inventory-search --query "antipulgas" --species all
./petcare-tool book-appointment --guardian-name "Ana" --phone "+5511999999999" --pet-name "Nina" --species dog --reason "vomitando" --preferred-window "hoje a tarde"
./petcare-tool adoption-lead --pet-id pet-luna --guardian-name "Ana" --phone "+5511999999999" --housing "apartamento" --experience "ja teve cachorro"
./petcare-tool reserve --customer-name "Ana" --phone "+5511999999999" --item prod-cat-litter:2
```

In an Omni turn, the agent must reply with `omni say "..."` and close with `omni done "..."`.

## Adaptation Notes

- Change seed data in [src/db/database.ts](src/db/database.ts).
- Change business behavior in [src/domain/service.ts](src/domain/service.ts).
- Change triage rules in [src/domain/triage.ts](src/domain/triage.ts).
- Change the WhatsApp persona in [agents/petcare-concierge/AGENTS.md](agents/petcare-concierge/AGENTS.md).
- Change the upstream agent provider in [agents/petcare-concierge/agent.yaml](agents/petcare-concierge/agent.yaml).

## Public GitHub Delivery

```bash
git init
git add .
git commit -m "Build WhatsApp PetCare Concierge with Genie and Omni"
git branch -M main
git remote add origin git@github.com:mmtmn/petstore.git
git push -u origin main
```

Do not commit `.env`, API keys, WhatsApp sessions, or the local SQLite database.

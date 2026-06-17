# Agente Conversacional no WhatsApp - PetCare Concierge

Agente para WhatsApp que atende uma operacao de pet shop, adocao e clinica veterinaria. O canal e o WhatsApp via Omni/Baileys; a orquestracao do agente e o Genie; a capacidade real vem de uma camada local de ferramentas com SQLite, Postgres, HTTP API, CLI e MCP.

## O Que Ele Faz

- Consulta estoque de produtos pet.
- Lista animais disponiveis para adocao.
- Cria leads de adocao e marca o animal como `pending`.
- Faz triagem veterinaria por regras de seguranca e cria solicitacao de consulta.
- Reserva produtos e reduz estoque.
- Cria notificacoes internas para equipe de veterinaria, adocao e estoque.
- Roda uma simulacao operacional automatica da loja persistida em Postgres.
- Permite que usuarios de WhatsApp assumam papeis: `owner`, `vet`, `clerk`, `delivery`, `pet_owner` ou `pet_adopter`.
- Usa codigos de ativacao por WhatsApp para rotear mensagens do papel correto para o chat correto.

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
./petcare-tool -> Bun/TypeScript service -> SQLite + Postgres ops
  |
  v
omni.reply.<instance>.<chat> -> WhatsApp
```

The same domain layer is also exposed as:

- HTTP API: `bun run dev`
- MCP server: `bun run mcp`
- Codex/Claude-friendly CLI: `bun run petcare -- ...`
- Operations daemon: `bun run ops:daemon`
- Go simulation API: `bun run sim:api`
- Next.js pixel dashboard: `bun run sim:web`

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
- Postgres 15+ for the operations simulator
- Go 1.22+ for the browser simulation API
- A working Codex or Claude Code setup for Genie
- Omni installed and authenticated
- Genie installed
- A WhatsApp account/number available for Baileys QR pairing

## Environment

```bash
cp .env.example .env
```

Set provider credentials, such as `OPENAI_API_KEY`, only in `.env`. Keep `.env.example` as a placeholder-only template for reproducible setup.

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

## Postgres Operations Simulator

Start Postgres and run migrations:

```bash
docker compose up -d postgres
export PETCARE_POSTGRES_URL=postgres://petstore:petstore@localhost:5432/petstore
bun run ops:migrate
```

Create or claim WhatsApp role subscriptions:

```bash
bun run petcare -- role-code --role owner --display-name Thiago --phone +5511999999999
bun run petcare -- role-claim --code OWN-ABC123 --chat-id 5511999999999@s.whatsapp.net --instance-id <instance-id>
bun run petcare -- role-start --role vet --chat-id 5511999999999@s.whatsapp.net --instance-id <instance-id>
bun run petcare -- role-change --role clerk --chat-id 5511999999999@s.whatsapp.net
bun run petcare -- role-stop --chat-id 5511999999999@s.whatsapp.net
```

Run one automatic simulation tick:

```bash
bun run ops:tick
bun run petcare -- role-inbox --chat-id 5511999999999@s.whatsapp.net --mark-read true
bun run petcare -- owner-report
```

Seed local demo role subscribers when you want to watch every role without connecting six WhatsApp accounts:

```bash
bun run petcare -- ops-demo-roles
bun run ops:tick
```

Run continuous automatic simulation:

```bash
PETCARE_SIM_SEED=petcare-demo-seed PETCARE_OPS_TICK_MS=300000 bun run ops:daemon
```

Watch the simulation from another terminal:

```bash
bun run ops:watch
```

For scripts or a single terminal snapshot:

```bash
bun run ops:watch -- --once --limit 12
bun run petcare -- ops-snapshot --limit 12
```

Watch it from another terminal without connecting WhatsApp:

```bash
bun run petcare -- ops-events --limit 10
bun run petcare -- ops-messages --limit 10
bun run petcare -- ops-subscriptions
bun run petcare -- owner-report
```

If you have an old simulation ledger with unrealistic losses, add an auditable owner adjustment instead of deleting history:

```bash
bun run petcare -- ops-adjustment --amount-cents 9500000 --summary "Aporte inicial do owner"
bun run petcare -- owner-report
```

You can start with no subscribers at all. The simulator still writes `ops_events` to Postgres. When you want to join later from the terminal, create or bind a role:

```bash
bun run petcare -- role-start --role owner --display-name Thiago
```

That returns a paused subscription with an activation code. After WhatsApp is paired, claim the code from WhatsApp or bind it explicitly from the terminal:

```bash
bun run petcare -- role-claim --code OWN-ABC123 --chat-id 5511999999999@s.whatsapp.net --instance-id <instance-id>
```

The simulator persists to Postgres:

- `ops_role_subscriptions`: active WhatsApp role bindings and activation codes.
- `ops_events`: sales, expenses, late staff, delivery negotiation, vet work, adoption checks.
- `ops_role_messages`: role-targeted messages routed by activation code and WhatsApp chat id.

The simulator advances an internal store clock one deterministic hour per tick. The owner arrives first, staff arrive before opening, the store closes at night, staff leave, and the owner leaves last. Open-hour ticks generate schedule, retail, clinic and adoption activity; delivery/restock events are generated only when product sales or clinical medication use push inventory below a reorder point and the owner authorizes replenishment.

Ticks are deterministic. Given the same `PETCARE_SIM_SEED` and database state, the next tick selects the same clock phase, client/pet profiles, product movements, and stores a deterministic `tickId` such as `tick-00000407-22b48f46`. NPC movement and background operations do not call Codex.

Human/player actions are explicit controls:

```bash
bun run petcare -- ops-action --role owner --action "aprovar entrega de medicamentos" --target-role delivery --message "prioridade alta"
bun run petcare -- ops-whatsapp-interaction --message "tem ração para cachorro?" --chat-id 5511999999999@s.whatsapp.net --display-name Marina
bun run petcare -- ops-whatsapp-interaction --message "passo aí às 15h" --chat-id 5511999999999@s.whatsapp.net --display-name Marina
```

Those actions are saved as `player_action` events and can route messages to the involved roles.

Natural WhatsApp turns also affect the simulation. When `./whatsapp-turn` cannot fully handle a message as a deterministic role command, it records the inbound text as a `player_action` with `source: whatsapp`, inferred actor/target roles, Omni chat metadata, a stable `customerKey`/`spriteSeed`, and journey metadata such as `retail_order`, `vet_visit`, or `adoption`. Product orders can ask for pickup time; the next WhatsApp message with a business-hours time schedules the pickup, decrements inventory, and animates that same customer walking into the store. After-hours times, such as `2am`, stay pending with `outsideBusinessHours` and do not open the store or move stock. Vet requests and adoption screening use the same pattern.

## Browser Simulation

Start the Go read/control API:

```bash
export PETSTORE_REPO_ROOT=$(pwd)
export PETCARE_POSTGRES_URL=postgres://petstore:petstore@localhost:5432/petstore
bun run sim:api
```

Start the Next.js pixel dashboard:

```bash
cd apps/sim-web
bun install
cd ../..
NEXT_PUBLIC_SIM_API_URL=http://localhost:8790 bun run sim:web
```

Open:

```text
http://localhost:3000
```

The dashboard renders a 2D pixel-art cutaway of a single pet store building with outside road/dock, inside office, retail, clinic, adoption and stock areas, animated pets, a delivery truck, packages, and role-specific characters. It reads the same Postgres simulation state through the Go API, shows the internal day/time clock, closes the store at night, advances deterministic ticks automatically after the visible action chain finishes, and lets a user act as `owner`, `vet`, `clerk`, `delivery`, `pet_owner`, or `pet_adopter`. Open-for-adoption animals stay visible in the adoption area day and night until an approved adoption event removes them.

The simulation logic remains deterministic and server-side; the canvas animation is the live visualization layer. WhatsApp or dashboard player actions are persisted as `player_action` events and become part of the next visible action chain.

Role behavior covered:

- `owner`: receives reports, finances, accounting signals, hiring/firing and delivery negotiation alerts.
- `vet`: handles pets under care, medication, surgery, client meetings, schedules, lateness and firing risk.
- `clerk`: schedule, lateness, cash register and inventory updates.
- `delivery`: performs restock trips only after owner-approved low-stock alerts, carries packages from truck to stock, and can still be contacted from WhatsApp.
- `pet_owner`: represents rotating store clients with named pets, budget pressure, vet scheduling when sick, and retail purchases when out of items.
- `pet_adopter`: adoption screening, vet clearance, pet-count checks and previous-care checks.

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
omni instances qr <instance-id> --no-watch
```

If QR codes expire too many times, Omni pauses QR generation until you manually reconnect:

```bash
omni instances connect <instance-id> --force-new-qr
omni instances qr <instance-id> --no-watch
```

Scan immediately; Baileys QR codes expire quickly. If WhatsApp reads the QR but Omni never reaches `connected`, use the pairing-code flow instead:

```bash
omni instances pair <instance-id> --phone +5511999999999
omni instances status <instance-id>
```

Enter the pairing code in WhatsApp from the account that will own the bot number.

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
genie serve status
tmux -L genie list-sessions
```

Expected before the final WhatsApp test:

- `genie doctor` has `tmux` available and the Omni bridge can be started with `genie serve start`.
- `omni status` shows the API reachable.
- `genie dir ls petcare-concierge --json` includes `"provider": "codex"`.
- `genie serve status` shows `omni-bridge: running`.
- `tmux -L genie list-sessions` includes `petcare-concierge` after the first WhatsApp turn.

To verify that Genie is configured to use Codex, run:

```bash
genie dir ls petcare-concierge --json
cat agents/petcare-concierge/agent.yaml
```

Both should show `provider: codex`. During a live Omni turn, Genie launches the registered `petcare-concierge` directory through that provider and the agent instructions require the local `./whatsapp-turn` and `./petcare-tool` commands before replying.

## Useful WhatsApp Test Messages

```text
Oi, voces tem racao para cachorro adulto sensivel?
Quais gatos pequenos estao para adocao?
Quero adotar a Luna. Moro em apartamento e ja tive cachorro.
Meu cachorro esta vomitando e nao come desde ontem.
Reserva duas areias biodegradaveis para Carla, telefone +5511777777777.
quero ser owner
status do meu papel
inbox
relatorio financeiro
simular agora
sair
ajuda
pode falar com o owner sobre agenda?
```

The new WhatsApp number is the main interaction path once paired in Omni. Users can message the number directly, choose a simulation role, receive the activation code, ask for pending work, switch roles, or stop the subscription. The agent routes these simulation commands through `./whatsapp-turn`; if the message is not a simulation command, it falls back to normal pet shop, adoption, reservation, and veterinary tools so the user can talk naturally.

Simulation command replies are labeled. Normal router replies start with `[Assistente]`. When the user explicitly asks for an available role, such as the owner, the deterministic router can answer from that role perspective, for example `[Owner]`, and record a `player_action`. Codex is reserved for natural user-facing conversation when deterministic routing does not handle the message.

## Agent Tool Contract

The Genie agent lives in [agents/petcare-concierge](agents/petcare-concierge). It uses `provider: codex` and calls [agents/petcare-concierge/petcare-tool](agents/petcare-concierge/petcare-tool), which jumps to the repo root and executes the JSON CLI.

Examples the agent can run inside a turn:

```bash
./petcare-tool inventory-search --query "antipulgas" --species all
./petcare-tool book-appointment --guardian-name "Ana" --phone "+5511999999999" --pet-name "Nina" --species dog --reason "vomitando" --preferred-window "hoje à tarde"
./petcare-tool adoption-lead --pet-id pet-luna --guardian-name "Ana" --phone "+5511999999999" --housing "apartamento" --experience "já teve cachorro"
./petcare-tool reserve --customer-name "Ana" --phone "+5511999999999" --item prod-cat-litter:2
./petcare-tool role-start --role owner
./petcare-tool role-claim --code OWN-ABC123
./petcare-tool role-inbox --mark-read true
./petcare-tool role-handle-message --message "quero ser owner"
./petcare-tool owner-report
./petcare-tool ops-adjustment --amount-cents 9500000 --summary "Aporte inicial do owner"
```

In an Omni turn, the agent first runs `./whatsapp-turn`. If that helper returns `handled: true`, the turn is already closed. If it returns `handled: false`, the helper has already inserted the WhatsApp input into the simulation when it returns `simulationEvent`; the agent then reads `simulationEvent.metadata.pendingQuestion`, `scheduledTime`, `productId`, `quantity`, and `customerKey`, uses the domain tools, and sends one final answer with `omni done "..."`.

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

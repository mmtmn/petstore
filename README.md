# Agente Conversacional no WhatsApp - PetCare Concierge

Agente para WhatsApp que atende uma loja para animais de estimação, adoção e clínica veterinária. O canal é o WhatsApp via Omni/Baileys; a orquestração do agente é o Genie; a capacidade real vem de uma camada local de ferramentas com SQLite, Postgres, HTTP API, CLI e MCP.

## O Que Ele Faz

- Consulta estoque de produtos para animais de estimação.
- Lista animais disponíveis para adoção.
- Cria leads de adoção e marca o animal como `pending`.
- Faz triagem veterinária por regras de segurança e cria solicitação de consulta.
- Reserva produtos e reduz estoque.
- Cria notificações internas para equipe de veterinária, adoção e estoque.
- Roda uma simulação operacional automática da loja persistida em Postgres.
- Permite que usuários de WhatsApp assumam papéis: proprietário, veterinário, atendente, entregador, responsável pelo animal de estimação ou adotante.
- Usa códigos de ativação por WhatsApp para rotear mensagens do papel correto para o chat correto.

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

O simulador avança o relógio interno da loja uma hora determinística por tick. O proprietário chega primeiro, a equipe chega antes da abertura, a loja fecha à noite, a equipe vai embora e o proprietário sai por último. Ticks em horário aberto geram agenda, varejo, clínica e adoção; eventos de entrega/reposição só aparecem quando vendas ou uso de medicação clínica deixam o estoque abaixo do ponto de reposição e o proprietário autoriza a compra.

Os ticks são determinísticos. Com o mesmo `PETCARE_SIM_SEED` e o mesmo estado de banco, o próximo tick seleciona a mesma fase do relógio, perfis de cliente/animal, movimentos de produto e grava um `tickId` determinístico como `tick-00000407-22b48f46`. Movimentação de NPCs e operações de fundo não chamam Codex.

Ações humanas/de jogador são controles explícitos:

```bash
bun run petcare -- ops-action --role owner --action "aprovar entrega de medicamentos" --target-role delivery --message "prioridade alta"
bun run petcare -- ops-whatsapp-interaction --message "tem ração para cachorro?" --chat-id 5511999999999@s.whatsapp.net --display-name Marina
bun run petcare -- ops-whatsapp-interaction --message "passo aí às 15h" --chat-id 5511999999999@s.whatsapp.net --display-name Marina
```

Essas ações são salvas como eventos `player_action` e podem rotear mensagens para os papéis envolvidos.

Turnos naturais de WhatsApp também afetam a simulação. Quando `./whatsapp-turn` não consegue resolver completamente uma mensagem como comando determinístico de papel, ele grava o texto recebido como `player_action` com `source: whatsapp`, papéis inferidos de ator/alvo, metadados do chat Omni, `customerKey`/`spriteSeed` estáveis e metadados de jornada como `retail_order`, `vet_visit` ou `adoption`. Pedidos de produto podem perguntar horário de retirada; a próxima mensagem com horário comercial agenda a retirada, baixa o estoque e anima o mesmo cliente entrando na loja. Horários fora de expediente, como `2am`, ficam pendentes com `outsideBusinessHours` e não abrem a loja nem movem estoque. Pedidos veterinários e triagem de adoção seguem o mesmo padrão.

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

O dashboard renderiza uma cena 2D em pixel art de um único prédio de loja para animais de estimação, com área externa, doca, escritório, varejo, clínica, adoção, estoque, animais animados, caminhão de entrega, pacotes e personagens por papel. Ele lê o mesmo estado da simulação em Postgres pela API Go, mostra o relógio interno de dia/hora, fecha a loja à noite, avança ticks determinísticos automaticamente depois que a cadeia de ações visível termina e permite atuar como proprietário, veterinário, atendente, entregador, responsável pelo animal de estimação ou adotante. Animais abertos para adoção ficam visíveis na área de adoção de dia e de noite até que um evento de adoção aprovada os remova.

A lógica da simulação permanece determinística e no servidor; a animação em canvas é a camada de visualização ao vivo. Ações de jogador pelo WhatsApp ou dashboard são persistidas como eventos `player_action` e entram na próxima cadeia de ações visível.

Comportamentos cobertos:

- `owner`: proprietário recebe relatórios, finanças, sinais contábeis, contratação/demissão e alertas de negociação de entrega.
- `vet`: veterinário cuida dos animais em atendimento, medicação, cirurgia, reuniões com clientes, agenda, atrasos e risco de demissão.
- `clerk`: atendente lida com escala, atrasos, caixa e atualizações de inventário.
- `delivery`: entregador faz viagens de reposição apenas após alerta de estoque baixo aprovado pelo proprietário, carrega pacotes do caminhão ao estoque e ainda pode ser acionado pelo WhatsApp.
- `pet_owner`: representa clientes responsáveis por animais de estimação, com orçamento, agenda veterinária quando o animal fica doente e compras quando faltam itens.
- `pet_adopter`: adotante passa por triagem de adoção, liberação veterinária, checagem de quantidade de animais de estimação e histórico de cuidado.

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
Oi, vocês têm ração para cachorro adulto sensível?
Quais gatos pequenos estão para adoção?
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
pode falar com o proprietário sobre agenda?
```

O novo número de WhatsApp é o caminho principal de interação depois de pareado no Omni. Usuários podem mandar mensagem diretamente para o número, escolher um papel na simulação, receber o código de ativação, consultar pendências, trocar de papel ou encerrar a assinatura. O agente roteia esses comandos de simulação por `./whatsapp-turn`; se a mensagem não for um comando da simulação, ele volta para o atendimento normal da loja, adoção, reserva e ferramentas veterinárias para o usuário conversar naturalmente.

Respostas de comandos da simulação são rotuladas. Respostas normais do roteador começam com `[Assistente]`. Quando o usuário pede explicitamente um papel disponível, como o proprietário, o roteador determinístico pode responder dessa perspectiva, por exemplo `[Proprietário]`, e gravar um `player_action`. Codex fica reservado para conversa natural com o usuário quando o roteamento determinístico não resolve a mensagem.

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

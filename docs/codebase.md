# Mapa Do Código

## Visão Geral

O código é dividido por responsabilidade para manter o agente testável sem depender de um WhatsApp conectado.

- `agents/petcare-concierge/`: persona e wrappers usados pelo Genie.
- `scripts/`: setup de Genie/Omni e conexão da instância WhatsApp.
- `bunfig.toml`: scanner OSV para o Bun Security Scanner API.
- `src/domain/`: regras de negócio da loja, adoção, clínica, reservas e triagem.
- `src/db/`: schema SQLite e seed do domínio.
- `src/http/`: API HTTP local para integrações e testes.
- `src/mcp/`: servidor MCP com as mesmas capacidades de domínio.
- `src/ops/`: simulação operacional, Postgres, roteador de WhatsApp e daemon determinístico.
- `apps/sim-api/`: backend Go que lê Postgres e expõe estado para o dashboard.
- `apps/sim-web/`: dashboard Next.js com canvas 2D da simulação.
- `tests/`: testes unitários e de integração em Bun.
- `docs/`: arquitetura, deep dive Genie/Omni, auditoria, literatura, estratégia de teste e histórico de desenvolvimento.

## Agente Genie

- `AGENTS.md` define escopo, segurança e ordem obrigatória de ferramentas.
- `whatsapp-turn` chama `src/ops/whatsapp-turn.ts`.
- `petcare-tool` chama `src/cli.ts`.
- `scripts/register-agent.sh` registra o diretório `agents/petcare-concierge` no Genie.
- `scripts/wire-omni.sh` usa `omni connect` para ligar a instância WhatsApp ao provider `nats-genie`.

Regra principal: em todo turno vindo do Omni, o agente chama `./whatsapp-turn` primeiro. Isso evita que o modelo responda comandos internos, prompt injection ou mensagens fora de escopo antes do roteador determinístico.

Para entender o fluxo completo entre WhatsApp, Omni, NATS, Genie e Codex, leia [genie-omni-deep-dive.md](genie-omni-deep-dive.md).

## Domínio Pet Store

- `PetcareService` concentra casos de uso: busca de estoque, adoção, triagem, consulta e reserva.
- `PetcareRepository` concentra SQLite e usa queries parametrizadas.
- `schemas.ts` concentra validação com Zod.
- `triage.ts` contém regras determinísticas para sintomas e disclaimer veterinário.

Essa divisão segue uma abordagem simples de SOLID:

- O serviço não conhece WhatsApp, Omni ou Genie.
- O repositório não decide regra de negócio.
- HTTP, MCP e CLI reutilizam o mesmo serviço.
- Testes usam banco em memória para isolar estado.

## Simulação Operacional

- `OpsService` roda ticks determinísticos e registra ações humanas.
- `PostgresOpsStore` persiste eventos, mensagens por papel e assinaturas internas.
- `whatsapp-turn.ts` adapta o contexto Omni para `OpsService`.
- `daemon.ts` roda a simulação continuamente.
- `dispatch.ts` envia mensagens pendentes para chats internos quando usado localmente.

Papéis internos ainda existem para visualização e simulação, mas WhatsApp não é mais usado para o usuário virar um papel.

Fluxos relevantes em `OpsService`:

- `handleInboundMessage`: aplica bloqueios de escopo/segurança antes de registrar qualquer ação.
- `recordWhatsAppInteraction`: deduplica por `whatsappMessageId` e grava `player_action`.
- `pendingWhatsAppEvent`: encontra pendências do mesmo chat e ignora pendências já resolvidas por `continuedFromEventId`.
- `inferWhatsAppSimulationRoute`: classifica produto, consulta, adoção, horário e retirada imediata.
- `runTick`: avança a simulação determinística, estoque, clínica, adoção, entrega e agenda.

## Dashboard

- `apps/sim-api` lê Postgres, executa CLI quando necessário e expõe snapshots.
- `apps/sim-web/app/page.tsx` monta painéis, histórico e modal de personagem.
- `apps/sim-web/lib/actionChain.ts` escolhe qual tick ou jornada WhatsApp deve animar a cena.
- `SimulationCanvas.tsx` desenha loja, rua, personagens, clientes, animais e ações encadeadas.

Mensagens genéricas do WhatsApp aparecem nos painéis, mas só jornadas acionáveis (`retail_order`, `vet_visit`, `adoption`) assumem o canvas. Isso evita que um “oi” ou conversa livre congele a cena determinística.

## Pontos De Adaptação

- Novo produto ou animal: `src/db/database.ts`.
- Nova regra de triagem: `src/domain/triage.ts`.
- Nova ferramenta para o agente: `src/cli.ts` e/ou `src/mcp/server.ts`.
- Nova ação determinística: `src/ops/service.ts`.
- Novo dado no dashboard: `apps/sim-api/cmd/sim-api/main.go` e `apps/sim-web/app/page.tsx`.
- Nova regra de conversa: `agents/petcare-concierge/AGENTS.md` e testes em `tests/ops.test.ts`.
- Novo passo de instalação: `scripts/install-wizard.sh`.
- Nova verificação de segurança: `scripts/security-scan.sh`.

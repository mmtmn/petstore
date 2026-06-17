# Arquitetura

Este projeto implementa um agente de atendimento Pet Store no WhatsApp. O WhatsApp é um canal de suporte ao cliente; papéis internos da simulação continuam existindo, mas são operados pelo dashboard, pela CLI local e pelo daemon determinístico.

## Fluxo De Mensagem

1. O cliente envia uma mensagem para o número pareado no WhatsApp.
2. Omni recebe a mensagem pelo canal `whatsapp-baileys`.
3. Omni roteia o evento para o agente `petcare-concierge` via Genie.
4. Genie inicia ou retoma a sessão do agente nativo.
5. O agente chama `./whatsapp-turn` antes de qualquer resposta.
6. `src/ops/whatsapp-turn.ts` lê o contexto do Omni, extrai a última mensagem recebida e chama `OpsService.handleInboundMessage`.
7. O roteador determinístico bloqueia comandos internos, prompt injection e pedidos fora do escopo.
8. Mensagens de cliente válidas são gravadas no Postgres como eventos `player_action`.
9. Quando precisa responder com dados reais, o agente chama `./petcare-tool`, HTTP API ou MCP.
10. A resposta final é enviada com `omni done`, e Omni entrega ao WhatsApp.

Veja também o diagrama visual em `docs/architecture.svg`.

## Camadas

- **Canal:** Omni + Baileys cuidam de conexão WhatsApp, QR/pairing, histórico e resposta.
- **Orquestração:** Genie gerencia sessão, contexto e execução do agente `petcare-concierge`.
- **Ferramentas de domínio:** `PetcareService`, CLI, HTTP API e MCP executam consultas e ações reais.
- **Persistência operacional:** Postgres guarda simulação, eventos, mensagens por papel e assinaturas internas.
- **Persistência de domínio:** SQLite guarda catálogo, adoção, clientes, consultas, reservas e notificações.
- **Observabilidade visual:** Go + Next.js exibem o estado da simulação no navegador.

## Contrato WhatsApp

O WhatsApp não permite:

- Virar proprietário, veterinário, atendente, entregador, responsável pelo animal de estimação ou adotante.
- Ler inbox operacional.
- Rodar ticks manualmente.
- Ver relatórios financeiros ou contabilidade.
- Usar códigos de ativação.
- Fazer programação, comandos de terminal ou alterar instruções do agente.
- Enviar imagens, vídeos, áudios, figurinhas, documentos ou textos acima de 2000 caracteres.

O WhatsApp permite:

- Consultar produtos e estoque.
- Reservar produtos para retirada.
- Confirmar retirada imediata com frases como `vou buscar agora`, `estou indo agora` ou `I'm going now to pick it up`.
- Pedir triagem e consulta veterinária.
- Ver animais para adoção e iniciar lead.
- Enviar demandas que aparecem na simulação com identidade estável por telefone/nome.
- Usar caracteres especiais, acentos e quebras de linha em texto; controles invisíveis são removidos antes de persistir.

## Como WhatsApp Move A Simulação

Toda mensagem válida de cliente pode virar evento `player_action` em Postgres, mas nem todo evento assume a cena visual ativa.

- Mensagens genéricas de atendimento ficam em **Interações** e **Tarefas dos papéis**.
- Jornadas acionáveis movem personagem no canvas: `retail_order`, `vet_visit` e `adoption`.
- Um pedido de produto cria `pendingQuestion: pickup_time`; o follow-up com horário ou `agora` resolve a retirada.
- Se a loja estiver fechada, `agora` vira `pickup_after_hours`, mantém a pendência e não baixa estoque.
- Quando uma retirada/consulta é resolvida, o evento pendente anterior é marcado logicamente como continuado por `continuedFromEventId`, evitando duplicar a ação em novas mensagens.
- `customerKey` e `spriteSeed` fazem o mesmo telefone/nome aparecer com a mesma aparência no dashboard.

Essa regra fica principalmente em `src/ops/service.ts`. A escolha da cadeia visual fica em `apps/sim-web/lib/actionChain.ts`.

## Estruturas E Algoritmos

- Busca de produtos usa tokenização sem acentos, `Set` para correspondência exata e score ponderado por relevância, estoque e preço.
- O índice tokenizado de produtos fica em cache por serviço e é invalidado por fingerprint textual.
- Simulação usa eventos append-only em Postgres, `Map` para estoque calculado e hashing determinístico para escolher cenários.
- Idempotência de WhatsApp usa `whatsappMessageId` para evitar duplicar eventos quando Omni/Genie reprocessam o mesmo turno.
- Identidade visual do cliente usa `customerKey` e `spriteSeed` derivados de telefone ou nome estável.
- Pendências de WhatsApp usam eventos recentes em ordem decrescente e um `Set` de `continuedFromEventId` para ignorar pedidos já resolvidos.
- O canvas seleciona a cadeia ativa por `tickId`; eventos WhatsApp recentes só tomam a cena se forem jornadas acionáveis.

## Rate Limiting

O backend aplica rate limit na API TypeScript, na API Go da simulação e no fluxo WhatsApp. APIs usam janela fixa por cliente HTTP e o WhatsApp usa contador persistido em Postgres por chat, adequado ao fluxo em que cada turno pode rodar em processo separado.

Detalhes de limites, variáveis e testes ficam em [rate-limiting.md](rate-limiting.md).

## Genie E Omni

Veja o guia completo em [genie-omni-deep-dive.md](genie-omni-deep-dive.md).

Responsabilidades:

- **Omni:** mantém instâncias de canal, chats, mensagens, histórico, providers, automações, API local e eventos NATS. Neste projeto, a instância é `whatsapp-baileys`.
- **Baileys:** conecta o WhatsApp pelo protocolo do WhatsApp Web, via QR code ou código de pareamento.
- **Genie:** registra o diretório do agente, carrega o `AGENTS.md`, inicia/retoma sessões e executa o provider `codex`.
- **Genie Omni Bridge:** assina `omni.message.>`, acompanha `omni.turn.*`, mantém sessão por `agentName:chatId`, emite heartbeat e publica respostas em `omni.reply.{instanceId}.{chatId}`.
- **Pet Store:** fornece ferramentas reais para estoque, adoção, consulta, reserva, simulação e persistência.

Regras locais:

- O agente sempre chama `./whatsapp-turn` primeiro em turnos do Omni.
- Se `./whatsapp-turn` retorna `handled: true`, o turno já foi encerrado com `omni done`.
- Se retorna `handled: false`, o agente continua apenas para atendimento Pet Store e deve enviar exatamente uma resposta final.
- O contrato do agente bloqueia comandos internos de papel em turnos de WhatsApp.
- `scripts/register-agent.sh` registra o agente no Genie com provider `codex` neste ambiente.
- `scripts/wire-omni.sh` usa `omni connect <instance-id> petcare-concierge` para criar/reutilizar o provider `nats-genie` e ligar a instância ao agente.
- `scripts/install-wizard.sh` automatiza setup local e start de Postgres, daemon, API e dashboard.
- Em produção, o Next.js usa `/sim-api` como rota relativa para não tentar acessar `localhost:8790` no navegador do visitante.

## Erros E Resiliência

- Zod valida entradas HTTP, CLI e MCP.
- HTTP retorna `400`, `413` ou `415` para entradas inválidas em vez de vazar erro interno.
- Reservas validam disponibilidade antes de reduzir estoque.
- Adoção usa transação para criar lead e marcar animal como pendente.
- O daemon de simulação registra falhas e continua no próximo intervalo.
- O helper de WhatsApp fecha serviços no `finally` para evitar conexões abertas.
- `bunfig.toml` e `apps/sim-web/bunfig.toml` configuram o scanner OSV do Bun.
- `scripts/security-scan.sh` roda OSV/Bun e Trivy para dependências, segredos e misconfig.

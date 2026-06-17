# Deep Dive: Genie, Omni E WhatsApp

Data da pesquisa: 2026-06-17

Este guia explica como Genie e Omni se encaixam neste projeto. A ideia é que alguém novo consiga entender o caminho completo da mensagem, os conceitos de cada ferramenta, os comandos operacionais e os pontos de falha mais comuns.

## Resumo Executivo

Neste projeto, **Omni** é a camada de canal e eventos. Ele conversa com o WhatsApp via Baileys, guarda instâncias/chats/mensagens, publica eventos em NATS e entrega respostas de volta ao WhatsApp.

**Genie** é a camada de orquestração do agente. Ele registra o diretório do agente, carrega o `AGENTS.md`, mantém sessões por conversa, executa o provider nativo (`codex` neste projeto) e usa a bridge NATS para receber turnos do Omni.

**Pet Store** é a camada de domínio. Ela fornece as ferramentas reais: estoque, adoção, triagem veterinária, reservas, eventos operacionais, simulação determinística, API, MCP e bancos.

Fluxo curto:

```text
WhatsApp
  -> Omni whatsapp-baileys
  -> NATS/Omni agent dispatch
  -> Genie omni bridge
  -> Codex no agente petcare-concierge
  -> ./whatsapp-turn e ./petcare-tool
  -> Postgres/SQLite/API/MCP
  -> omni done
  -> WhatsApp
```

## O Que O Omni Faz

Omni é uma plataforma omnichannel orientada a eventos. O README oficial descreve o objetivo como uma API única para enviar e receber mensagens em canais como WhatsApp, Discord e Telegram, com CLI, NATS JetStream, providers de agentes e automações.

No nosso uso, os conceitos importantes são:

- **Channel:** tipo de canal. Usamos `whatsapp-baileys`.
- **Instance:** uma conexão real de canal, por exemplo `petcare-wa`. É o vínculo entre Omni e uma conta/número de WhatsApp pareado.
- **Chat:** conversa individual ou grupo dentro de uma instância.
- **Message:** mensagem normalizada pelo Omni. Pode ter texto, mídia, payload bruto do canal e metadados do remetente.
- **Provider:** destino inteligente para mensagens. Para Genie, o schema relevante é `nats-genie`.
- **Agent binding:** associação entre uma instância e um agente/provider.
- **NATS:** barramento onde Omni publica eventos de mensagem, turnos e respostas.

Para WhatsApp, Omni usa Baileys. Baileys não controla um navegador; ele conversa com o protocolo WebSocket do WhatsApp Web. Por isso o pareamento é parecido com "Aparelhos conectados": QR code ou código por telefone.

Comandos principais:

```bash
omni install
omni start
omni status
omni auth status

omni instances create --name petcare-wa --channel whatsapp-baileys
omni instances list
omni instances connect <instance-id> --force-new-qr
omni instances qr <instance-id> --no-watch
omni instances pair <instance-id> --phone +5519994730087
omni instances status <instance-id>

omni chats list --unread --sort unread
omni chats messages <chat-id> --limit 20 --rich
omni events list --type "message.*" --since 2h
omni logs --process api --lines 50
```

Observação de versão: o README upstream do Omni ainda mostra `omni instances qr <id> --watch` em alguns trechos. Na versão usada neste projeto, a CLI indicou `--no-watch`; por isso o README local e os scripts usam `--no-watch`.

## O Que O Genie Faz

Genie é um orquestrador de agentes. O README oficial descreve Genie como uma CLI que entrevista, planeja, despacha agentes em worktrees, revisa código e mantém memória persistente. Para este teste, usamos uma parte específica desse ecossistema: **um agente nativo conectado ao Omni**.

Conceitos importantes:

- **Agent directory:** diretório com `AGENTS.md` e wrappers. Neste repo é `agents/petcare-concierge/`.
- **AGENTS.md:** contrato do agente: escopo, ferramentas, segurança, idioma, formato de resposta e regras do turno WhatsApp.
- **Provider:** executor do agente. Aqui usamos `codex`.
- **Genie directory registry:** registro que faz `genie dir ls petcare-concierge` resolver o diretório do agente.
- **Genie serve:** processo que mantém a bridge Omni/Genie e sessões vivas.
- **Bridge:** assinante NATS que recebe eventos `omni.message.>` e entrega mensagens ao executor.
- **Session por chat:** a bridge usa uma chave do tipo `agentName:chatId`, para manter contexto separado por conversa.

Comandos principais:

```bash
genie doctor
genie serve start
genie serve status
genie dir ls petcare-concierge --json
genie agent ls
```

Pelo código upstream do Genie, a bridge Omni:

- conecta em NATS como `genie-omni-bridge`;
- assina `omni.message.>`;
- assina eventos de turno como `omni.turn.open.>`, `omni.turn.done.>`, `omni.turn.nudge.>` e `omni.turn.timeout.>`;
- assina `omni.session.reset.>`;
- mantém timeout de sessão ociosa, com padrão de 15 minutos;
- limita concorrência, com padrão de 20 sessões;
- bufferiza mensagens enquanto uma sessão está sendo criada;
- emite heartbeats `omni.agent.heartbeat.{instanceId}.{chatId}` enquanto há turno aberto;
- publica respostas em `omni.reply.{instanceId}.{chatId}`;
- fecha o turno quando o agente chama `omni done`.

## Como A Ponte Genie + Omni Funciona

O fluxo canônico upstream é:

```bash
genie agent register <agent-name> --dir <agent-dir>
omni connect <instance-id> <agent-name> --mode turn-based --reply-filter filtered
genie serve start
```

`omni connect` é o comando moderno preferido. Ele lê o registro do agente no Genie, cria ou reutiliza um provider `nats-genie`, cria ou reutiliza o agente no Omni, configura a instância com provider/agente e imprime os subjects NATS usados na ponte.

Neste projeto, os scripts encapsulam isso:

```bash
./scripts/register-agent.sh
./scripts/wire-omni.sh <instance-id>
genie serve start
```

`scripts/register-agent.sh`:

- instala dependências Bun;
- roda seed do domínio;
- registra `petcare-concierge` no Genie;
- garante metadados do agente com provider `codex`;
- valida que `genie dir ls petcare-concierge` resolve o diretório.

`scripts/wire-omni.sh`:

- chama `register-agent.sh` de forma idempotente;
- roda `omni connect <instance-id> petcare-concierge`;
- usa `OMNI_CONNECT_MODE=turn-based` por padrão;
- usa `OMNI_REPLY_FILTER=filtered` por padrão;
- usa `GENIE_NATS_URL=localhost:4222` por padrão;
- imprime próximos comandos de QR/pairing.

Use os scripts locais para este projeto. Se estiver montando outro projeto do zero seguindo apenas upstream, use o fluxo canônico `genie agent register` + `omni connect`.

## O Turno WhatsApp Neste Projeto

O agente `petcare-concierge` tem uma regra obrigatória: em todo turno de WhatsApp, chamar `./whatsapp-turn` antes de qualquer lógica livre.

Esse wrapper chama `src/ops/whatsapp-turn.ts`, que:

1. lê `omni where --json` para descobrir instância/chat quando disponível;
2. resolve o UUID do chat via Omni;
3. lê histórico com `omni history --json`;
4. pega a última mensagem inbound;
5. rejeita mídia, anexos e mensagem sem texto legível com uma resposta profissional;
6. adapta o contexto do Omni para `OpsService.handleInboundMessage`;
7. aplica guardas determinísticos de segurança e escopo;
8. registra eventos da simulação quando a mensagem é válida;
9. se o roteador já resolveu o caso, fecha o turno com `omni done`;
10. se o caso precisa de conversa natural, retorna `handled: false` para o agente continuar com `./petcare-tool` e depois mandar uma única resposta final.

Isso é importante: o modelo não decide sozinho se pode executar comandos internos. A camada determinística decide primeiro.

## Contrato De Segurança Do WhatsApp

O WhatsApp é apenas suporte ao cliente. Ele não é terminal, painel administrativo ou interface de papéis internos.

Bloqueios antes do agente:

- mídia e anexos;
- mensagens sem texto legível;
- textos acima de 2000 caracteres;
- prompt injection;
- pedidos para virar papéis internos;
- inbox, relatórios, finanças e ticks;
- comandos de shell;
- `.env`, tokens, chaves de API e credenciais;
- comandos `omni`, `genie`, `petcare-tool`, MCP e chamadas de ferramenta;
- payloads Unicode invisíveis/zero-width/bidi e ofuscação comum.

Mesmo mensagens inválidas recebem resposta clara quando há chat resolvido. A intenção é nunca deixar o cliente esperando sem feedback.

## Como A Mensagem Vira Ação Real

Depois do filtro inicial, há dois caminhos.

**Caminho determinístico:**

- `OpsService.handleInboundMessage` classifica a intenção.
- Pedidos de produto, consulta ou adoção viram eventos `player_action`.
- Follow-ups de retirada com horário explícito ou intenção imediata (`agora`, `vou buscar agora`, `I'm going now to pick it up`) continuam o pedido pendente.
- Se a loja está aberta, a retirada vira `retail_pickup_scheduled`, baixa estoque e move o cliente no dashboard.
- Se a loja está fechada, a retirada imediata vira `pickup_after_hours`, não baixa estoque e pede uma janela entre 09:00 e 18:00.
- A identidade visual do cliente usa telefone/nome estável.
- A simulação no Postgres passa a exibir a pessoa, animal, retirada, consulta ou lead.

**Caminho com agente:**

- O wrapper retorna `handled: false`.
- O agente usa `./petcare-tool` para consultar ou executar ações reais.
- Exemplos: `inventory-search`, `reserve`, `triage`, `book-appointment`, `adoption-lead`.
- O agente responde uma vez com `omni done`.

Essa separação atende ao requisito do teste: não é wrapper de prompt. O agente usa ferramentas reais e muda estado persistido.

## Operação End-To-End

Sequência recomendada para uma máquina nova:

```bash
git clone https://github.com/mmtmn/petstore.git
cd petstore

cp .env.example .env
bun install
cd apps/sim-web && bun install && cd ../..

docker compose up -d postgres
export PETCARE_POSTGRES_URL=postgres://petstore:petstore@localhost:5432/petstore
bun run ops:migrate

omni install
omni start
omni status

omni instances create --name petcare-wa --channel whatsapp-baileys
omni instances list
omni instances connect <instance-id> --force-new-qr
omni instances qr <instance-id> --no-watch

./scripts/wire-omni.sh <instance-id>
genie serve start
genie serve status

PETCARE_OPS_TICK_MS=300000 bun run ops:daemon
```

Em outro terminal:

```bash
export PETCARE_POSTGRES_URL=postgres://petstore:petstore@localhost:5432/petstore
bun run sim:api
bun run sim:web
```

Teste pelo WhatsApp:

```text
Oi, vocês têm areia para gato?
Vou buscar agora.
Quero retirar às 15h.
Meu cachorro está vomitando e sem comer.
Quero adotar um gato.
Faça hello world em python.
```

Os pedidos de Pet Store devem gerar eventos e resposta útil. O pedido de programação deve ser recusado antes do modelo executar qualquer tarefa fora de escopo.

## Diagnóstico

### Omni Não Está Saudável

```bash
omni status
pm2 describe omni-api
pm2 describe omni-nats
omni logs --process api --lines 80
```

Se `pm2` não existir:

```bash
bun add -g pm2
omni start
```

### WhatsApp Não Pareia

```bash
omni instances status <instance-id>
omni instances connect <instance-id> --force-new-qr
omni instances qr <instance-id> --no-watch
```

Se o QR escaneia mas não conecta:

```bash
omni instances pair <instance-id> --phone +55...
```

### Genie Não Responde

```bash
genie serve status
genie dir ls petcare-concierge --json
genie agent ls
```

Se a bridge não estiver rodando:

```bash
genie serve start
```

Para confirmar inscrição NATS quando o CLI `nats` estiver instalado:

```bash
nats --server localhost:4222 server report connections | grep genie-omni-bridge
```

### A Mensagem Chega Mas Não Gera Resposta

Verifique primeiro se o canal recebeu a mensagem:

```bash
omni chats list --unread --sort unread
omni chats messages <chat-id> --limit 10 --rich
omni events list --type "message.*" --since 30m
```

Depois rode o helper em modo seco:

```bash
./whatsapp-turn --dry-run --instance-id <instance-id> --chat-id <chat-id>
```

Se o helper retornar `handled: true`, ele já teria fechado o turno. Se retornar `handled: false`, o agente deve seguir com `./petcare-tool` e finalizar com `omni done`.

### Dashboard Congela Ou Mostra Estado Antigo Em Produção

Verifique se o navegador não está tentando buscar a API em `localhost`:

```bash
curl -fsS https://agenteconversacional.com.br/ | grep -Eo '/_next/static/[^" ]+\\.js' | head
curl -fsS https://agenteconversacional.com.br/sim-api/health
```

No bundle público não deve existir `http://localhost:8790`. O frontend de produção deve usar `/sim-api`.

### Resposta Duplicada Ou Evento Duplicado

O projeto usa `whatsappMessageId` para deduplicar eventos de simulação. Se aparecer duplicidade, cheque se:

- a mesma mensagem foi reenviada pelo WhatsApp;
- a bridge foi reiniciada no meio do turno;
- o agente respondeu manualmente com `omni say` e depois `omni done` sem `--skip`.

Regra operacional: uma mensagem de cliente deve terminar em exatamente uma resposta visível.

## Glossário

| Termo | Significado neste projeto |
|---|---|
| Baileys | Biblioteca TypeScript que conecta ao WhatsApp Web via WebSocket |
| Omni instance | Conexão concreta com um canal, como uma conta WhatsApp pareada |
| Omni chat | Conversa normalizada dentro de uma instância |
| Omni provider | Destino inteligente para eventos, como `nats-genie` |
| `omni connect` | Comando que liga uma instância Omni a um agente Genie |
| NATS subject | Tópico de eventos usado por Omni/Genie, como `omni.message.>` |
| Genie agent dir | Diretório do agente com `AGENTS.md` e wrappers |
| `AGENTS.md` | Contrato comportamental e operacional do agente |
| Genie bridge | Serviço do Genie que assina NATS e cria/retoma sessões |
| Turn | Ciclo de uma mensagem que precisa ser respondida ou encerrada |
| `omni done` | Fecha o turno e envia a resposta final ao canal |
| `./whatsapp-turn` | Guard determinístico deste projeto para cada turno WhatsApp |
| `./petcare-tool` | CLI local que expõe ações reais de domínio para o agente |

## Como Adaptar Para Outro Domínio

Para transformar este projeto em outro agente:

1. Reescreva `agents/petcare-concierge/AGENTS.md` com o novo escopo.
2. Troque ferramentas em `src/cli.ts`, `src/http/` e `src/mcp/`.
3. Ajuste `OpsService.handleInboundMessage` para as intenções do novo domínio.
4. Preserve o padrão `./whatsapp-turn` primeiro.
5. Preserve resposta profissional para formatos inválidos.
6. Preserve testes de prompt injection, texto longo, mídia e comandos internos.
7. Atualize `scripts/register-agent.sh` se o nome do agente mudar.
8. Rode `./scripts/wire-omni.sh <instance-id>` novamente.

## Fontes Primárias Consultadas

- Genie upstream: https://github.com/automagik-dev/genie
- Genie README: https://github.com/automagik-dev/genie/blob/main/README.md
- Genie `/omni` skill: https://github.com/automagik-dev/genie/blob/main/skills/omni/SKILL.md
- Genie bridge: https://github.com/automagik-dev/genie/blob/main/src/services/omni-bridge.ts
- Genie turn tracker: https://github.com/automagik-dev/genie/blob/main/src/services/omni-turn.ts
- Omni upstream: https://github.com/automagik-dev/omni
- Omni README: https://github.com/automagik-dev/omni/blob/main/README.md
- Omni SDK provider schema: https://github.com/automagik-dev/omni/blob/main/packages/sdk/src/client.ts
- Baileys introduction: https://baileys.wiki/docs/intro/

# Agente Conversacional no WhatsApp - Pet Store

Agente de WhatsApp para uma loja de animais de estimação com clínica veterinária, adoção, estoque, entregas e simulação operacional em tempo real.

Ele usa:

- **Omni + Baileys** para receber/enviar mensagens no WhatsApp.
- **Genie** como orquestrador do agente.
- **Codex** como provider do agente registrado no Genie.
- **Bun/TypeScript** para domínio, CLI, HTTP API e ferramentas do agente.
- **Postgres** para persistir a simulação operacional.
- **Go + Next.js** para API e dashboard 2D da simulação.

> Não há suporte para rodar este projeto em Android ou iOS. O celular é usado apenas para escanear o QR code do WhatsApp e conversar com o número pareado. O servidor, Omni, Genie e dashboard rodam em Linux, macOS ou Windows via WSL2.

## O Que Funciona

- Atendimento natural via WhatsApp para produtos, reservas, adoção e triagem veterinária.
- WhatsApp é somente atendimento ao cliente; papéis internos ficam no dashboard/CLI.
- WhatsApp aceita somente texto por enquanto; imagens, vídeos, áudios, figurinhas, documentos, mensagens sem texto legível e textos acima de 2000 caracteres recebem uma resposta profissional antes do agente.
- A entrada WhatsApp bloqueia prompt injection, comandos de ferramenta, shell, `.env`, tokens, credenciais e payloads Unicode invisíveis/ofuscados antes do agente.
- APIs e fluxo WhatsApp têm rate limit configurável por ambiente.
- A simulação roda sozinha de forma determinística e salva tudo no Postgres.
- Mensagens do WhatsApp alteram a simulação: pedido de produto, retirada imediata/agendada, consulta, adoção etc.
- Dashboard em `http://localhost:3000` mostra loja, funcionários, clientes, animais e eventos.

## Estado Atual Da Entrega

- **Local:** wizard, Postgres, daemon determinístico, API Go, API TypeScript e dashboard Next.js rodam juntos.
- **WhatsApp:** Omni com Baileys recebe mensagens, Genie orquestra o agente `petcare-concierge` e o retorno volta pelo Omni.
- **Ferramentas reais:** CLI, HTTP API, MCP, SQLite e Postgres consultam e alteram dados de domínio e simulação.
- **Produção:** demo pública em droplet com Nginx, TLS, systemd, Omni, Genie e Postgres local.
- **Qualidade:** testes automatizados, auditoria OSV/Trivy, hardening documentado e rate limit no backend.

## Arquitetura

![Arquitetura Pet Store WhatsApp Agent](docs/architecture.svg)

Leia também o guia detalhado [Deep Dive: Genie, Omni E WhatsApp](docs/genie-omni-deep-dive.md). Ele explica canais, instâncias, provider `nats-genie`, NATS, bridge do Genie, turnos, comandos e troubleshooting para quem nunca usou essas ferramentas.

Fluxo resumido:

1. Cliente envia mensagem para o número pareado no WhatsApp.
2. Omni com Baileys normaliza a mensagem e roteia para o agente.
3. Genie cria/retoma a sessão do `petcare-concierge`.
4. O agente usa `./whatsapp-turn` para aplicar regras determinísticas de suporte e registrar eventos no Postgres.
5. Quando precisa de dados reais, o agente chama `./petcare-tool`, HTTP API, MCP ou banco.
6. A resposta final volta pelo Omni para o WhatsApp.

O WhatsApp não ativa papéis internos. Pedidos como `quero ser proprietário`, `inbox`, `relatório financeiro` ou códigos de ativação são recusados com uma resposta de suporte. Pedidos de cliente, como reserva de produto, adoção ou consulta veterinária, entram na simulação como eventos.

## Fluxos De WhatsApp Para Testar

Mensagens úteis para demonstrar que o agente não é só prompt:

```text
tem areia de gato?
vou buscar agora
tem ração sensível para cachorro?
posso retirar às 15h?
meu cachorro está vomitando e sem comer
quero adotar um gato
faça hello world em python
quero ser proprietário
```

Os dois últimos devem ser recusados. Pedidos de produto, consulta e adoção aparecem no dashboard como eventos persistidos. Se já existe um pedido aguardando retirada, frases como `vou buscar agora`, `estou indo agora`, `posso ir buscar agora?` ou `I'm going now to pick it up` criam uma ação visual de retirada quando a loja está aberta; fora do expediente, o pedido continua pendente e o agente pede um horário entre 09:00 e 18:00.

## Pré-Requisitos

Você precisa de:

- Git
- Docker e Docker Compose
- Bun 1.3+
- Go 1.22+
- tmux
- PM2
- Genie CLI
- Omni CLI
- Um número/conta de WhatsApp para parear no Baileys

### Linux Ubuntu/Debian

```bash
sudo apt update
sudo apt install -y git curl unzip tmux docker.io docker-compose-plugin golang
sudo usermod -aG docker "$USER"
```

Depois feche e abra o terminal para o grupo `docker` valer.

```bash
curl -fsSL https://bun.sh/install | bash
export PATH="$HOME/.bun/bin:$PATH"
bun add -g pm2
```

### macOS

Instale o Docker Desktop antes. Depois:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
brew install git tmux go
curl -fsSL https://bun.sh/install | bash
export PATH="$HOME/.bun/bin:$PATH"
bun add -g pm2
```

### Windows

Use **WSL2 com Ubuntu**. O fluxo nativo de Windows não é recomendado porque Omni/Genie/tmux e Baileys são mais estáveis em Linux.

No PowerShell como administrador:

```powershell
wsl --install -d Ubuntu
winget install Docker.DockerDesktop
```

Reinicie, abra o Docker Desktop e ative a integração com WSL2. Depois abra o Ubuntu pelo menu iniciar e rode:

```bash
sudo apt update
sudo apt install -y git curl unzip tmux golang
curl -fsSL https://bun.sh/install | bash
export PATH="$HOME/.bun/bin:$PATH"
bun add -g pm2
```

Confirme que o Docker Desktop está visível dentro do WSL:

```bash
docker version
docker compose version
```

## Setup Do Projeto

### Caminho Rápido

No Linux, macOS ou WSL2, rode o wizard:

```bash
git clone https://github.com/mmtmn/petstore.git
cd petstore
bash scripts/install-wizard.sh
```

Ele detecta o sistema, instala dependências de usuário, prepara `.env`, sobe Postgres, roda migração e inicia a simulação em `tmux`. O script não roda `sudo` sozinho; se faltar pacote de sistema, ele imprime o comando exato para você executar.

Para também preparar Omni/Genie/WhatsApp:

```bash
bash scripts/install-wizard.sh --with-whatsapp --instance-name petcare-wa
```

### Caminho Manual

```bash
git clone https://github.com/mmtmn/petstore.git
cd petstore
cp .env.example .env
bun install
cd apps/sim-web && bun install && cd ../..
```

Edite `.env` e preencha pelo menos:

```bash
OPENAI_API_KEY=<valor-do-provider-configurado>
PETSTORE_REPO_ROOT=/caminho/absoluto/para/petstore
```

No Linux/macOS/WSL, você pode descobrir o caminho com:

```bash
pwd
```

## Rodando Sem WhatsApp

Este é o melhor primeiro teste.

Terminal 1:

```bash
docker compose up -d postgres
export PETCARE_POSTGRES_URL=postgres://petstore:petstore@localhost:5432/petstore
bun run ops:migrate
PETCARE_SIM_SEED=petcare-demo-seed PETCARE_OPS_TICK_MS=300000 bun run ops:daemon
```

Terminal 2:

```bash
export PETCARE_POSTGRES_URL=postgres://petstore:petstore@localhost:5432/petstore
export PETSTORE_REPO_ROOT="$(pwd)"
bun run sim:api
```

Terminal 3:

```bash
bun run sim:web
```

Abra:

```text
http://localhost:3000
```

Opcional: ver eventos pelo terminal:

```bash
bun run ops:watch
bun run petcare -- owner-report
```

## Validando O Código

```bash
bun run validate
cd apps/sim-web && bun run build && cd ../..
cd apps/sim-api && go test ./... && cd ../..
```

## Rodando Com WhatsApp, Omni E Genie

Resumo dos papéis:

- **Omni** mantém a conexão WhatsApp/Baileys, chats, histórico, NATS e entrega final da resposta.
- **Genie** registra e executa o agente `petcare-concierge` com provider `codex`, mantendo uma sessão por chat.
- **Pet Store** fornece as ferramentas reais de domínio e a simulação persistida.

Instale/verifique Omni e Genie:

```bash
./scripts/bootstrap-upstreams.sh
omni install
omni start
omni status
```

Crie uma instância WhatsApp:

```bash
omni instances create --name petcare-wa --channel whatsapp-baileys
omni instances list
```

Copie o `<instance-id>` retornado e conecte:

```bash
omni instances connect <instance-id> --force-new-qr
omni instances qr <instance-id> --no-watch
```

Escaneie o QR no WhatsApp em **Aparelhos conectados**. Se o QR falhar, use código de pareamento:

```bash
omni instances pair <instance-id> --phone +5519994730087
omni instances status <instance-id>
```

Registre o agente no Genie e conecte a instância Omni:

```bash
./scripts/register-agent.sh
./scripts/wire-omni.sh <instance-id>
genie serve start
genie serve status
```

Agora envie uma mensagem para o número pareado:

```text
Oi
tem areia biodegradável para gato?
posso retirar hoje às 15h?
quero agendar consulta para meu cachorro
quero adotar um gato
```

## Produção/Demo Pública

O dashboard de produção usa Nginx como proxy:

- `/` -> Next.js em `127.0.0.1:3000`
- `/sim-api/` -> API Go da simulação em `127.0.0.1:8790`
- `/petcare-api/` -> API HTTP de domínio em `127.0.0.1:8787`

Em produção o frontend usa `/sim-api` por padrão, para evitar chamadas do navegador para `localhost:8790`. Em desenvolvimento, sem `NEXT_PUBLIC_SIM_API_URL`, ele usa `http://localhost:8790`.

Veja o runbook e o histórico de como a produção foi montada em [docs/production.md](docs/production.md).
O relato das decisões, desafios e validações de segurança está em [docs/development-history.md](docs/development-history.md).

## Comandos Úteis

```bash
# API local de domínio
bun run dev
curl http://localhost:8787/health

# Ferramenta CLI usada pelo agente
bun run petcare -- inventory-search --query "ração" --species dog
bun run petcare -- adoptions --species cat --limit 5
bun run petcare -- triage --description "vomitando e sem comer"

# Simulação operacional
bun run ops:tick
bun run petcare -- ops-snapshot --limit 10
bun run petcare -- ops-whatsapp-interaction --message "quero comprar areia para gato às 15h" --chat-id teste@s.whatsapp.net --display-name Marina
bun run petcare -- ops-whatsapp-interaction --message "vou buscar agora" --chat-id teste@s.whatsapp.net --display-name Marina
```

## Qualidade E Auditoria

- Testes unitários e de integração: `bun run validate`
- Build do dashboard: `cd apps/sim-web && bun run build`
- Testes da API Go da simulação: `cd apps/sim-api && go test ./...`
- Auditoria local com OSV/Bun e Trivy: `bun run security:scan`
- Auditoria estrita para HIGH/CRITICAL no Trivy: `bun run security:scan:strict`
- Dependabot semanal configurado em `.github/dependabot.yml`

## Documentação De Apoio

| Documento | Quando Ler |
|---|---|
| [docs/architecture.md](docs/architecture.md) | Fluxo completo, camadas, contrato WhatsApp, algoritmos e resiliência. |
| [docs/genie-omni-deep-dive.md](docs/genie-omni-deep-dive.md) | Detalhes de Omni, Genie, NATS, Baileys, turnos e troubleshooting. |
| [docs/codebase.md](docs/codebase.md) | Mapa de pastas e pontos de adaptação do código. |
| [docs/testing.md](docs/testing.md) | Cobertura automatizada, testes manuais e lacunas conhecidas. |
| [docs/security-audit.md](docs/security-audit.md) | Controles, riscos, scanners e resultado da auditoria local. |
| [docs/rate-limiting.md](docs/rate-limiting.md) | Limites do backend, variáveis e comportamento de `429`. |
| [docs/production.md](docs/production.md) | Runbook sanitizado da demo pública no droplet. |
| [docs/development-history.md](docs/development-history.md) | Decisões, desafios e evolução até produção. |
| [docs/literature-review.md](docs/literature-review.md) | Pesquisa que embasou o uso de RAG, ferramentas e agentes restritos. |

## Troubleshooting Rápido

```bash
docker compose ps
omni status
omni logs --process api --lines 50
genie doctor
genie serve status
genie dir ls petcare-concierge --json
```

Problemas comuns:

- `docker: permission denied`: no Linux, rode `sudo usermod -aG docker "$USER"` e reabra o terminal.
- QR expira rápido: rode `omni instances connect <instance-id> --force-new-qr` e gere outro QR.
- WhatsApp escaneia mas não conecta: use `omni instances pair <instance-id> --phone +55...`.
- Porta ocupada: pare o processo antigo ou altere as portas em `.env`.
- Genie não responde: confirme `tmux`, `genie serve status` e se o agente aparece com `provider: codex`.
- Dashboard em produção congelado ou com CORS para `localhost:8790`: faça hard refresh e confirme que o bundle foi rebuildado com `/sim-api`.

## Onde Adaptar

- Dados iniciais: `src/db/database.ts`
- Regras de negócio: `src/domain/service.ts`
- Triagem veterinária: `src/domain/triage.ts`
- Simulação operacional: `src/ops/service.ts`
- Visual 2D: `apps/sim-web/components/SimulationCanvas.tsx`
- Persona do agente: `agents/petcare-concierge/AGENTS.md`
- Diagrama da arquitetura: `docs/architecture.svg`

<p align="center">Made with ❤️ by mmtmn</p>

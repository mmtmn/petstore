# Operação Em Produção

Este runbook cobre a demo pública do Pet Store em um droplet Linux com Nginx, Postgres, Omni, Genie e serviços systemd.

## Como Esta Produção Foi Montada

A produção foi criada como uma demo pública reproduzível, mantendo os serviços internos presos em `127.0.0.1` e expondo somente HTTP/HTTPS via Nginx.

Sequência executada em alto nível:

1. Criar um droplet Ubuntu 24.04 LTS no projeto `prod` da DigitalOcean.
2. Apontar o domínio `agenteconversacional.com.br` para a DigitalOcean e criar registros DNS para o droplet.
3. Criar usuário operacional `deploy` e acessar por SSH com chave.
4. Instalar dependências de host: Git, Docker, Docker Compose plugin, Nginx, Certbot, Bun, PM2, Go, tmux e utilitários de segurança.
5. Colocar a aplicação em `/opt/petstore/app`, dados em `/opt/petstore/data`, binários em `/opt/petstore/bin` e variáveis em `/opt/petstore/.env`.
6. Subir Postgres em Docker, vinculado apenas a `127.0.0.1:5432`.
7. Rodar migrações operacionais com `bun run ops:migrate`.
8. Buildar o backend Go da simulação para `/opt/petstore/bin/sim-api`.
9. Buildar o dashboard Next.js em `/opt/petstore/app/apps/sim-web`.
10. Criar serviços systemd para daemon da simulação, API Go, dashboard Next.js e Genie.
11. Instalar e iniciar Omni com PM2 (`omni-api`, `omni-nats`) e registrar a instância `whatsapp-baileys`.
12. Registrar o agente `petcare-concierge` no Genie e conectar a instância Omni com `omni connect`.
13. Configurar Nginx como proxy reverso para dashboard, sim-api e petcare-api.
14. Emitir certificado Let's Encrypt com Certbot e validar renovação automática.
15. Rodar testes, health checks públicos e teste funcional pelo WhatsApp.

Principais decisões:

- O frontend em produção recebe `NEXT_PUBLIC_SIM_API_URL=/sim-api`; assim o navegador nunca tenta acessar `localhost:8790`.
- NATS, Omni API, Postgres, dashboard, API de domínio e API da simulação ficam em portas locais.
- O único ponto público é o Nginx nas portas 80/443.
- O WhatsApp fica pareado em uma instância Omni `whatsapp-baileys`; Genie consome eventos via NATS.
- Correções pequenas em produção são feitas por `scp` dos arquivos alterados, teste no droplet, restart do serviço afetado e commit/push no GitHub.

## Estado Atual Sanitizado

Sistema:

```text
Ubuntu 24.04 LTS
App: /opt/petstore/app
Env: /opt/petstore/.env
Dados: /opt/petstore/data
Binários: /opt/petstore/bin
Usuário de serviço: deploy
```

Variáveis esperadas em `/opt/petstore/.env`:

```text
GENIE_NATS_URL
NEXT_PUBLIC_SIM_API_URL
OPENAI_API_KEY
PETCARE_AGENT_NAME
PETCARE_API_HOST
PETCARE_API_PORT
PETCARE_DB_PATH
PETCARE_OPS_TICK_MS
PETCARE_POSTGRES_URL
PETCARE_SIM_SEED
PETSTORE_REPO_ROOT
PETSTORE_SIM_API_CORS_ORIGIN
PETSTORE_SIM_API_HOST
PETSTORE_SIM_API_PORT
```

Não documente os valores reais dessas variáveis. O arquivo contém segredo de modelo e URLs internas.

Portas em escuta:

```text
80/443        público, Nginx
22            SSH, permitido apenas para IP administrativo no UFW
127.0.0.1:3000  Next.js dashboard
127.0.0.1:8787  Pet Store HTTP API
127.0.0.1:8790  Go sim-api
127.0.0.1:8882  Omni API
127.0.0.1:4222  NATS
127.0.0.1:5432  Postgres da simulação
```

Omni em PM2:

```text
omni-api
omni-nats
autopg-server
```

Instância WhatsApp:

```text
Nome: petcare-wa-prod
Canal: whatsapp-baileys
Status esperado: active/yes
Perfil esperado: Petstore Assistant
```

## Hardening Aplicado

Estado atual:

- UFW ativo.
- Entrada padrão negada, saída permitida.
- SSH liberado apenas para IP administrativo.
- HTTP/HTTPS liberados publicamente.
- `PermitRootLogin no`.
- `PasswordAuthentication no`.
- `PubkeyAuthentication yes`.
- `MaxAuthTries 3`.
- `X11Forwarding no`.
- `fail2ban` ativo com jail `sshd`.
- `unattended-upgrades` ativo.
- Certbot timer ativo para renovação.
- Units systemd usam `NoNewPrivileges=true`, `PrivateTmp=true`, `ProtectSystem=full` e `ReadWritePaths=/opt/petstore` quando possível.

Antes de transformar a demo em operação real, ainda faltam autenticação no dashboard/API, rate limit específico por usuário/telefone e redaction estruturada de logs.

O contexto histórico dos problemas encontrados antes e depois do hardening está em [development-history.md](development-history.md).

## Serviços

Serviços esperados:

```bash
systemctl is-active nginx.service
systemctl is-active petcare-web.service
systemctl is-active petcare-sim-api.service
systemctl is-active petcare-ops.service
systemctl is-active genie-serve.service
```

Responsabilidades:

- `nginx.service`: TLS, headers de segurança e proxy reverso.
- `petcare-web.service`: Next.js do dashboard.
- `petcare-sim-api.service`: API Go da simulação em `127.0.0.1:8790`.
- `petcare-ops.service`: daemon determinístico que avança a simulação e grava no Postgres.
- `genie-serve.service`: bridge Genie/Omni/NATS e sessões do agente.
- `omni-api`/`omni-nats`: processos do Omni, normalmente gerenciados por PM2.

Resumo dos units:

```text
petcare-web.service
  WorkingDirectory=/opt/petstore/app/apps/sim-web
  EnvironmentFile=/opt/petstore/.env
  NEXT_PUBLIC_SIM_API_URL=/sim-api
  ExecStart=bun --bun run start --hostname 127.0.0.1 --port 3000

petcare-sim-api.service
  WorkingDirectory=/opt/petstore/app/apps/sim-api
  EnvironmentFile=/opt/petstore/.env
  ExecStart=/opt/petstore/bin/sim-api

petcare-ops.service
  WorkingDirectory=/opt/petstore/app
  EnvironmentFile=/opt/petstore/.env
  ExecStart=bun run ops:daemon

genie-serve.service
  WorkingDirectory=/opt/petstore/app
  EnvironmentFile=/opt/petstore/.env
  GENIE_NATS_URL=localhost:4222
  PETCARE_AGENT_NAME=petcare-concierge
  ExecStart=genie serve start
  ExecStop=genie serve stop
```

## Rotas Públicas

```text
https://agenteconversacional.com.br/              -> dashboard Next.js
https://agenteconversacional.com.br/sim-api/      -> API da simulação
https://agenteconversacional.com.br/petcare-api/  -> API de domínio
```

O frontend em produção deve chamar `/sim-api`, nunca `http://localhost:8790`. Se o console do navegador mostrar CORS ou Local Network Access para `localhost:8790`, o bundle web foi buildado com configuração errada ou o navegador está com bundle antigo em cache.

Configuração Nginx sanitizada:

```nginx
server {
    server_name agenteconversacional.com.br www.agenteconversacional.com.br <droplet-ip> _;

    client_max_body_size 1m;
    server_tokens off;

    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
    add_header X-Permitted-Cross-Domain-Policies "none" always;
    add_header Strict-Transport-Security "max-age=15552000; includeSubDomains" always;

    location = /sim-api { return 308 /sim-api/; }
    location /sim-api/ { proxy_pass http://127.0.0.1:8790/; }

    location = /petcare-api { return 308 /petcare-api/; }
    location /petcare-api/ { proxy_pass http://127.0.0.1:8787/; }

    location / { proxy_pass http://127.0.0.1:3000; }

    listen 443 ssl;
    ssl_certificate <letsencrypt-fullchain>;
    ssl_certificate_key <letsencrypt-key>;
}

server {
    listen 80 default_server;
    server_name agenteconversacional.com.br www.agenteconversacional.com.br <droplet-ip> _;
    if ($host = www.agenteconversacional.com.br) { return 301 https://$host$request_uri; }
    if ($host = agenteconversacional.com.br) { return 301 https://$host$request_uri; }
    return 404;
}
```

## Health Checks

```bash
curl -fsS https://agenteconversacional.com.br/sim-api/health
curl -fsS 'https://agenteconversacional.com.br/sim-api/api/state?limit=3'
curl -fsSI https://agenteconversacional.com.br/
```

No servidor:

```bash
curl -fsS http://127.0.0.1:8790/api/state?limit=5
journalctl -u petcare-web.service -u petcare-sim-api.service -u petcare-ops.service --since "20 minutes ago" --no-pager
journalctl -u genie-serve.service --since "20 minutes ago" --no-pager
```

## Deploy Manual De Correção Pequena

O caminho preferido é commitar e subir para GitHub primeiro. Para uma correção pequena em produção:

```bash
# local
scp src/ops/service.ts deploy@<host>:/tmp/

# servidor
mv /tmp/service.ts /opt/petstore/app/src/ops/service.ts
cd /opt/petstore/app
bun test tests/ops.test.ts
sudo systemctl restart genie-serve.service
```

Para mudanças no dashboard:

```bash
# servidor
cd /opt/petstore/app/apps/sim-web
bun run build
sudo systemctl restart petcare-web.service
```

Depois valide:

```bash
systemctl is-active petcare-web.service petcare-sim-api.service petcare-ops.service genie-serve.service nginx.service
curl -fsS https://agenteconversacional.com.br/sim-api/health
```

## WhatsApp Em Produção

Verifique conexão da instância:

```bash
omni instances list
omni instances status <instance-id>
genie serve status
```

Se precisar reconectar o WhatsApp:

```bash
omni instances connect <instance-id> --force-new-qr
omni instances qr <instance-id> --no-watch
```

Se o QR falhar:

```bash
omni instances pair <instance-id> --phone +55...
```

Após reiniciar Genie:

```bash
sudo systemctl restart genie-serve.service
journalctl -u genie-serve.service --since "2 minutes ago" --no-pager
```

Procure por:

- `Connected to NATS`
- `Listening on omni.message.>`
- `Omni bridge started`

## Teste Funcional

Pelo WhatsApp:

```text
tem areia de gato?
vou buscar agora
meu cachorro está vomitando
quero adotar um gato
faça hello world em python
```

Resultados esperados:

- produto cria evento `retail_order` com `pendingQuestion: pickup_time`;
- `vou buscar agora` confirma retirada imediata quando a loja está aberta;
- fora do expediente, retirada imediata continua pendente e não baixa estoque;
- veterinária e adoção entram como jornadas próprias;
- pedido fora do escopo é recusado com `[Assistente]`.

## Segurança Operacional

- Não coloque `.env`, chaves de API, sessões do WhatsApp ou backups no Git.
- Não exponha Postgres, Omni API, Genie internals ou portas locais diretamente na internet.
- O dashboard público é uma demo operacional; antes de uso real, adicione autenticação, rate limit e redaction de logs.
- Rode `bun run security:scan` antes de entregas relevantes.

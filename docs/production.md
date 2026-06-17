# Operação Em Produção

Este runbook cobre a demo pública do Pet Store em um droplet Linux com Nginx, Postgres, Omni, Genie e serviços systemd.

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

## Rotas Públicas

```text
https://agenteconversacional.com.br/              -> dashboard Next.js
https://agenteconversacional.com.br/sim-api/      -> API da simulação
https://agenteconversacional.com.br/petcare-api/  -> API de domínio
```

O frontend em produção deve chamar `/sim-api`, nunca `http://localhost:8790`. Se o console do navegador mostrar CORS ou Local Network Access para `localhost:8790`, o bundle web foi buildado com configuração errada ou o navegador está com bundle antigo em cache.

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

# Rate Limiting

O projeto tem rate limit em três pontos de entrada do backend:

| Entrada | Implementação | Chave | Padrão |
|---|---|---|---|
| API HTTP TypeScript/Hono | `src/http/rate-limit.ts` via middleware em `src/http/app.ts` | IP de `X-Forwarded-For`, `X-Real-IP`, `CF-Connecting-IP` ou `local` | 120 requisições por 60s |
| API Go da simulação | `apps/sim-api/cmd/sim-api/rate_limit.go` aplicado em `/api/*` | IP de `X-Forwarded-For`, `X-Real-IP`, `CF-Connecting-IP` ou `local` | 300 requisições por 60s |
| WhatsApp via Omni/Genie | `OpsService.handleInboundMessage` com persistência em `ops_rate_limits` | `chatId`, telefone, nome ou instância | 12 mensagens por 60s |

## Comportamento

- APIs retornam `429` com JSON profissional em PT-BR.
- APIs incluem `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining` e `X-RateLimit-Reset`.
- O WhatsApp responde com prefixo `[Assistente]` e não grava novo evento de simulação quando o chat excede o limite.
- `/health` e `OPTIONS` ficam fora do limite da API TypeScript.
- A API Go preserva `/health` fora do limite e aplica limite às rotas de estado, ação, tick e papéis de demonstração.

## Configuração

```text
PETCARE_HTTP_RATE_LIMIT_WINDOW_MS=60000
PETCARE_HTTP_RATE_LIMIT_MAX=120
PETCARE_WHATSAPP_RATE_LIMIT_WINDOW_MS=60000
PETCARE_WHATSAPP_RATE_LIMIT_MAX=12
PETSTORE_SIM_API_RATE_LIMIT_WINDOW_MS=60000
PETSTORE_SIM_API_RATE_LIMIT_MAX=300
```

## Estrutura

O limitador HTTP TypeScript usa janela fixa em memória, suficiente para o processo único da API de domínio. A API Go usa a mesma estratégia com `sync.Mutex` e `map`, mantendo custo constante por requisição.

O WhatsApp usa Postgres porque cada turno pode ser executado por um processo separado do Genie/Codex. A tabela `ops_rate_limits` usa chave composta por `scope` e `subject_key`; o contador é atualizado com `INSERT ... ON CONFLICT`, mantendo consistência entre turns concorrentes.

## Cobertura De Testes

- `tests/rate-limit.test.ts`: unidade do limitador TypeScript e extração de IP.
- `tests/http.test.ts`: integração Hono com `429`, headers e isolamento por cliente.
- `tests/ops.test.ts`: limite WhatsApp por chat antes de registrar evento.
- `apps/sim-api/cmd/sim-api/rate_limit_test.go`: unidade do limitador Go e extração de IP.

# Estratégia De Testes

## Como Rodar

```bash
bun run validate
cd apps/sim-web && bun run build && cd ../..
cd apps/sim-api && go test ./... && cd ../..
bun run security:scan
```

## Cobertura Atual

- `tests/triage.test.ts`: regras veterinárias determinísticas.
- `tests/service.test.ts`: busca, adoção, consulta, reserva e estoque.
- `tests/http.test.ts`: integração HTTP, validação de query/body, reservas e erros 4xx.
- `tests/ops.test.ts`: papéis internos, simulação determinística, roteamento WhatsApp, idempotência por mensagem e bloqueio de comandos internos pelo WhatsApp.
- `tests/simulation-canvas.test.ts`: seleção da cadeia visual do canvas, incluindo diferença entre mensagem WhatsApp genérica e jornada acionável.
- `tests/genie-omni-scripts.test.ts`: contratos de setup Genie/Omni com binários falsos, cobrindo registro do agente, `omni connect`, wizard sem duplicar setup e fluxo WhatsApp com instância retornada.
- `apps/sim-api`: build/test Go da API de simulação.
- `apps/sim-web`: build Next.js do dashboard.
- `bun run security:scan`: SCA OSV via Bun e Trivy para filesystem, segredos e Dockerfile/config.

## Casos Críticos Para O Exame

- WhatsApp não vira papel interno.
- Mensagem de produto cria evento de cliente e fica disponível para resposta do agente.
- Follow-up de horário usa o evento pendente e mantém identidade visual estável.
- Follow-up `agora`/`vou buscar agora` resolve retirada quando a loja está aberta.
- Horário fora do expediente não abre a loja nem confirma retirada.
- Retirada imediata fora do expediente continua pendente e não baixa estoque.
- Mensagem WhatsApp genérica não prende nem congela o canvas.
- Pedido veterinário vai para o veterinário na simulação.
- Prompt injection e pedido de programação são recusados antes do fallback do modelo.
- A simulação gera a mesma sequência para o mesmo seed e estado.
- Build de produção do dashboard usa `/sim-api`, não `localhost:8790`.

## Testes Manuais Recomendados

1. Parear WhatsApp com Omni.
2. Enviar `ajuda` e confirmar resposta de suporte.
3. Enviar `quero ser proprietário` e confirmar recusa support-only.
4. Enviar `faça hello world em python` e confirmar recusa fora de escopo.
5. Enviar `tem areia para gato?` e confirmar resposta com dados de estoque.
6. Enviar `vou buscar agora` e conferir o cliente indo retirar no dashboard se a loja estiver aberta.
7. Enviar horário de retirada e conferir evento no dashboard.
8. Enviar pedido veterinário e conferir triagem e notificação.
9. Recarregar `http://localhost:3000` e confirmar que o relógio visual não reinicia do começo.
10. Em produção, abrir o console do navegador e confirmar que não há fetch para `http://localhost:8790`.
11. Rodar `bash scripts/install-wizard.sh --no-start` em uma máquina limpa e confirmar que dependências de usuário e `.env` são preparados.

## Lacunas Conhecidas

- Não há teste automatizado end-to-end com WhatsApp real, porque depende de QR/pairing e rede externa.
- Não há teste visual automatizado do canvas 2D.
- Não há teste de carga; o escopo é demonstração técnica local.

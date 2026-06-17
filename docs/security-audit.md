# Auditoria De Segurança

Data: 2026-06-17

## Escopo

Auditoria prática do código local para o teste técnico: WhatsApp via Omni, Genie, ferramentas PetCare, API HTTP, MCP, Postgres, SQLite e dashboard.

## Principais Controles

- **Escopo do agente:** `AGENTS.md` restringe o agente ao atendimento PetCare.
- **Bloqueio determinístico:** `OpsService.handleInboundMessage` recusa prompt injection, programação e comandos internos antes do fallback do modelo.
- **WhatsApp support-only:** usuário não consegue assumir papéis, ler inbox interno, pedir relatório financeiro ou rodar tick pelo WhatsApp.
- **Validação:** Zod valida HTTP, CLI e MCP.
- **Queries parametrizadas:** SQLite e Postgres usam parâmetros, não concatenação de input de usuário.
- **Tamanho de body:** HTTP rejeita JSON acima de 64 KiB.
- **Content-Type:** HTTP mutável exige `application/json`.
- **Sem stack trace em HTTP 500:** erros inesperados retornam mensagem genérica.
- **Idempotência:** `whatsappMessageId` evita duplicar eventos quando o turno é reprocessado.
- **Segredos fora do git:** `.env` não deve ser commitado; `.env.example` só documenta nomes de variáveis.

## Riscos E Mitigações

| Risco | Mitigação Atual | Risco Residual |
|---|---|---|
| Prompt injection pelo WhatsApp | Guard determinístico + instruções do agente | Médio: sempre testar frases novas |
| Exposição de operações internas | WhatsApp bloqueia papéis, inbox, relatório e tick | Baixo |
| Mensagens duplicadas do Omni/Genie | Deduplicação por `whatsappMessageId` | Baixo |
| Entrada HTTP inválida | Zod + 4xx + limite de body | Baixo |
| Vazamento de segredos | `.env` fora do git e README orienta não commitar | Médio se operador colar chave em logs |
| Dependência de WhatsApp/Baileys | Pairing documentado e troubleshooting | Médio por instabilidade externa |
| Dashboard sem autenticação local | Rodar localmente; não expor porta pública | Médio se publicado na internet |
| Postgres local com senha padrão | Adequado para demo local | Alto se usado fora de ambiente local |

## Recomendações Antes De Produção

- Colocar autenticação no dashboard e na API de simulação.
- Trocar credenciais padrão do Postgres.
- Adicionar rate limit no HTTP e no fluxo WhatsApp.
- Adicionar logs estruturados com redaction de telefone e mensagens sensíveis.
- Adicionar testes end-to-end em ambiente controlado de Omni.
- Fazer scan de dependências em CI.

## Comandos De Verificação

```bash
bun run validate
cd apps/sim-web && bun run build && cd ../..
cd apps/sim-api && go test ./... && cd ../..
```

Também é útil configurar um scanner de dependências para o Bun:

```bash
bun pm scan
```

Nesta estação, `bun pm scan` está disponível, mas falha sem um scanner definido em `bunfig.toml`. Para a entrega pública, use GitHub Dependabot ou configure:

```toml
[install.security]
scanner = "nome-do-scanner"
```

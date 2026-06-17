# Auditoria De Segurança

Data: 2026-06-17

## Escopo

Auditoria prática do código local para o teste técnico: WhatsApp via Omni, Genie, ferramentas Pet Store, API HTTP, MCP, Postgres, SQLite e dashboard.

## Principais Controles

- **Escopo do agente:** `AGENTS.md` restringe o agente ao atendimento Pet Store.
- **Bloqueio determinístico:** `OpsService.handleInboundMessage` recusa prompt injection, programação e comandos internos antes do fallback do modelo.
- **WhatsApp support-only:** usuário não consegue assumir papéis, ler inbox interno, pedir relatório financeiro ou rodar tick pelo WhatsApp.
- **WhatsApp text-only:** mídia, anexos e mensagens sem texto legível são recusados em `whatsapp-turn` com resposta ao cliente antes de chegar ao agente; texto acima de 2000 caracteres também é recusado.
- **Sanitização de texto:** entrada WhatsApp passa por normalização Unicode NFKC, remove controles invisíveis/zero-width/bidi antes de roteamento e persistência, preservando acentos, quebras de linha e caracteres especiais visíveis.
- **Anti-exfiltração no WhatsApp:** tentativas de acessar `.env`, chaves de API, tokens, credenciais, `omni`, `petcare-tool`, MCP, shell, `curl`/`wget`, `base64` e chamadas de ferramenta são recusadas antes de virar evento ou contexto do agente.
- **Validação:** Zod valida HTTP, CLI e MCP.
- **Queries parametrizadas:** SQLite e Postgres usam parâmetros, não concatenação de input de usuário.
- **Tamanho de body:** HTTP rejeita JSON acima de 64 KiB.
- **Content-Type:** HTTP mutável exige `application/json`.
- **Sem stack trace em HTTP 500:** erros inesperados retornam mensagem genérica.
- **Idempotência:** `whatsappMessageId` evita duplicar eventos quando o turno é reprocessado.
- **Pendências resolvidas:** follow-ups de WhatsApp usam `continuedFromEventId` para não executar a mesma retirada/consulta várias vezes.
- **Proxy em produção:** o dashboard público usa rota relativa `/sim-api`, evitando chamadas do navegador para serviços locais como `localhost:8790`.
- **Hardening do droplet:** UFW ativo, SSH por chave, root login desativado, senha SSH desativada, fail2ban em `sshd`, unattended-upgrades e Certbot timer.
- **Isolamento systemd:** serviços próprios usam `NoNewPrivileges`, `PrivateTmp`, `ProtectSystem=full` e portas internas em `127.0.0.1` quando aplicável.
- **Segredos fora do git:** `.env` não deve ser commitado; `.env.example` só documenta nomes de variáveis.
- **SCA local:** Bun Security Scanner API usa `@bun-security-scanner/osv` no root e no `apps/sim-web`.
- **Scanner amplo:** `scripts/security-scan.sh` roda OSV/Bun e Trivy para dependências, segredos e misconfig.
- **Monitoramento no GitHub:** `.github/dependabot.yml` abre PRs semanais para npm/Bun, Go modules e Docker.

## Riscos E Mitigações

| Risco | Mitigação Atual | Risco Residual |
|---|---|---|
| Prompt injection pelo WhatsApp | Guard determinístico + instruções do agente + testes de bypass | Médio: sempre testar frases novas |
| Exfiltração de segredos por prompt | Bloqueio de `.env`, tokens, credenciais, shell, ferramentas e payloads ofuscados | Baixo para o fluxo WhatsApp |
| Exposição de operações internas | WhatsApp bloqueia papéis, inbox, relatório e tick | Baixo |
| Mensagens duplicadas do Omni/Genie | Deduplicação por `whatsappMessageId` | Baixo |
| Uploads de mídia no WhatsApp | Recusa determinística com orientação para reenviar em texto | Baixo |
| Mensagens inválidas sem resposta | Fallback profissional para mídia, texto ausente, texto inválido, texto longo e falha temporária | Baixo |
| Mensagens muito longas | Limite de 2000 caracteres antes de acionar ferramentas/modelo | Baixo |
| Entrada HTTP inválida | Zod + 4xx + limite de body | Baixo |
| Vazamento de segredos | `.env` fora do git e README orienta não commitar | Médio se operador colar chave em logs |
| Dependência de WhatsApp/Baileys | Pairing documentado e troubleshooting | Médio por instabilidade externa |
| Dashboard de demo sem autenticação | Nginx expõe apenas rotas necessárias; serviços ficam em localhost; sem segredos no frontend; uso limitado a demonstração | Médio se usado como operação real |
| Postgres local com senha padrão | Adequado para demo local | Alto se usado fora de ambiente local |
| Scanner SCA dependente de rede | Bun/OSV e Trivy consultam bases externas/cache local | Baixo para demo, médio em CI sem rede |

## Recomendações Antes De Produção

- Colocar autenticação no dashboard e na API de simulação.
- Trocar credenciais padrão do Postgres.
- Adicionar rate limit no HTTP e no fluxo WhatsApp.
- Adicionar logs estruturados com redaction de telefone e mensagens sensíveis.
- Adicionar testes end-to-end em ambiente controlado de Omni.
- Fazer scan de dependências em CI.
- Proteger endpoints mutáveis da simulação, como avanço manual de tick, antes de uso fora da demo.

## Comandos De Verificação

```bash
bun run validate
cd apps/sim-web && bun run build && cd ../..
cd apps/sim-api && go test ./... && cd ../..
bun run security:scan
```

## Última Varredura Local

Em 2026-06-17, `bun run security:scan` retornou:

- Bun OSV no root: 99 pacotes, 0 advisories.
- Bun OSV em `apps/sim-web`: 60 pacotes, 0 advisories.
- Trivy em `apps/sim-api/go.mod`: 0 vulnerabilidades.
- Trivy em `apps/sim-web/bun.lock`: 0 vulnerabilidades.
- Trivy em `bun.lock`: 0 vulnerabilidades.
- Trivy em `Dockerfile`: 0 misconfigurations.

Para fazer Trivy falhar em achados `HIGH` ou `CRITICAL`:

```bash
bun run security:scan:strict
```

## Ferramentas Encontradas Localmente

- `trivy`: instalado e usado pelo script.
- `bun pm scan`: configurado com `@bun-security-scanner/osv`.
- `wpscan`: encontrado em `/usr/local/bin`, mas é específico para WordPress e não se aplica a este projeto.
- `gh`: disponível para checar GitHub/Dependabot se necessário.

Não foram encontrados no PATH durante esta auditoria: `osv-scanner`, `grype`, `semgrep`, `snyk` ou `gitleaks`.

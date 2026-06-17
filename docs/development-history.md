# Histórico De Desenvolvimento E Produção

Data: 2026-06-17

Este documento registra como o projeto saiu de um repositório vazio para uma demo pública com WhatsApp, Omni, Genie, ferramentas reais, simulação persistida e dashboard. A intenção é deixar claro o raciocínio de engenharia, os ajustes de escopo, as verificações de segurança e os problemas encontrados antes e depois da produção.

## Objetivo Do Produto

O teste pedia um agente de WhatsApp funcional usando Omni como ponte de canal, Genie como orquestrador e pelo menos uma ferramenta externa real. A solução escolhida foi uma loja de animais de estimação com clínica veterinária, adoção, estoque, reservas, entregas e simulação operacional.

O ponto principal do produto é que o WhatsApp não é só um prompt. Uma mensagem pode consultar estoque, criar reserva, abrir triagem veterinária, iniciar adoção e aparecer como ação persistida na simulação.

## Evolução Do Escopo

No começo a simulação aceitava que um usuário de WhatsApp assumisse papéis internos como proprietário, veterinário, atendente ou entregador. Esse caminho foi removido porque misturava atendimento ao cliente com operação interna e deixava o agente mais permissivo do que deveria.

O escopo final ficou assim:

- WhatsApp é atendimento e suporte da loja.
- Papéis internos continuam existindo na simulação, no dashboard e na CLI.
- Mensagens válidas de clientes movem a simulação quando fazem sentido.
- Mensagens fora do escopo, comandos internos e pedidos de programação são recusados antes de chegar ao fallback do modelo.

Essa mudança melhorou segurança, clareza de produto e aderência ao teste.

## Decisões De Arquitetura

### Omni E WhatsApp

Omni foi mantido como a camada de canal. Ele recebe mensagens pelo Baileys, mantém a instância WhatsApp, normaliza eventos e entrega a resposta final. O projeto usa scripts próprios para registrar o agente e conectar a instância Omni ao Genie, evitando passos manuais repetitivos.

### Genie E Agente

Genie ficou responsável por registrar e executar o agente `petcare-concierge`. O provider usado no ambiente é `codex`, mas o agente não confia apenas no modelo. Todo turno vindo do WhatsApp chama `./whatsapp-turn` primeiro, que aplica regras determinísticas e decide se o turno já foi resolvido.

### Ferramentas Reais

O agente tem acesso a ferramentas de domínio por CLI, HTTP API e MCP. O domínio de loja usa SQLite para catálogo, adoção, clientes, reservas e notificações. A simulação operacional usa Postgres para eventos, mensagens por papel, assinaturas internas, estoque calculado e ações do WhatsApp.

### Simulação Determinística

NPCs não chamam modelo a cada tick. A simulação usa seed, relógio interno, agenda, estoque, entregas e cadeias de ação determinísticas. Isso reduz custo, melhora reprodutibilidade e permite testar o sistema sem WhatsApp conectado.

### Dashboard

O dashboard usa uma API Go para ler o Postgres e uma interface Next.js com canvas 2D. A separação evita que o frontend acesse o banco diretamente e permite usar `/sim-api` em produção, sem expor portas internas ou `localhost` para o navegador do visitante.

### Segurança Antes Do Modelo

As principais proteções ficam antes do fallback do agente:

- WhatsApp aceita somente texto.
- Mídia, anexos, texto vazio e texto muito longo recebem resposta profissional.
- Texto passa por normalização Unicode e remoção de controles invisíveis.
- Prompt injection, pedidos de terminal, programação, ferramentas internas e exfiltração são bloqueados deterministicamente.
- O cliente não consegue virar papel interno nem ler mensagens operacionais.

## Verificação De CVE E Segurança

As verificações de dependência e configuração foram tratadas como parte do fluxo normal de entrega.

Comandos usados:

```bash
bun run validate
bun run security:scan
bun run security:scan:strict
```

O script `scripts/security-scan.sh` executa:

- Bun Security Scanner API com OSV no root.
- Bun Security Scanner API com OSV em `apps/sim-web`.
- Trivy filesystem scan para vulnerabilidades, segredos e misconfig.

Resultado da última varredura local registrada em 2026-06-17:

```text
Bun OSV root: 99 pacotes, 0 advisories
Bun OSV apps/sim-web: 60 pacotes, 0 advisories
Trivy apps/sim-api/go.mod: 0 vulnerabilidades
Trivy apps/sim-web/bun.lock: 0 vulnerabilidades
Trivy bun.lock: 0 vulnerabilidades
Trivy Dockerfile: 0 misconfigurations
```

Em produção, a auditoria do host foi guiada por Lynis e revisão manual. As ações aplicadas estão no runbook de produção: UFW, SSH apenas por chave, root login desativado, senha SSH desativada, fail2ban, unattended-upgrades, Certbot timer, headers de segurança no Nginx e isolamento básico nos units systemd.

Valores reais de ambiente e segredos não fazem parte da documentação nem do repositório.

## Desafios Antes Da Produção

- **QR e pareamento do WhatsApp:** o QR do Baileys podia expirar ou falhar. O fluxo passou a documentar `connect`, `qr --no-watch`, `pair` por telefone e checagem de status.
- **Agente permissivo demais:** uma mensagem como pedido de código era aceita pelo fallback. A correção foi bloquear tarefas fora do domínio em `OpsService.handleInboundMessage` antes do modelo.
- **Mudança de papéis:** o fluxo de usuário assumir papel pelo WhatsApp foi removido. Isso exigiu separar atendimento externo de operação interna.
- **Mídia e caracteres especiais:** imagens, vídeos, documentos, texto vazio, texto longo e payloads Unicode invisíveis passaram a ter respostas próprias.
- **Simulação pouco realista:** estoque, entregas, horários, clientes, adoções, expediente e ações encadeadas foram ajustados para parecerem uma operação contínua, não ticks isolados.
- **Canvas congelando com WhatsApp:** mensagens genéricas do WhatsApp não podiam prender a cadeia visual. O seletor de ações passou a priorizar apenas jornadas acionáveis recentes e depois voltar ao loop determinístico.
- **Identidade visual de clientes:** telefone/nome estáveis geram `customerKey` e `spriteSeed`, para a mesma pessoa reaparecer com a mesma aparência.
- **Horário fora do expediente:** pedidos de retirada fora do expediente não podem abrir a loja. A simulação mantém pendência e pede horário válido.

## Desafios Em Produção

- **DNS e SSL:** o domínio precisou propagar antes do Certbot. O Nginx foi configurado para servir HTTP/HTTPS e renovar certificado automaticamente.
- **Frontend chamando `localhost`:** em produção o navegador não pode chamar `http://localhost:8790`. O build do dashboard passou a usar `NEXT_PUBLIC_SIM_API_URL=/sim-api`.
- **Serviços após hardening/reboot:** depois de ajustes de SSH, firewall e systemd, o caminho de validação passou a checar `nginx`, `petcare-web`, `petcare-sim-api`, `petcare-ops`, `genie-serve`, Omni e NATS.
- **WhatsApp sem resposta após reinício:** a correção foi validar Omni/Genie/NATS, reiniciar o serviço do Genie quando necessário e conferir logs de bridge.
- **Simulação travando após mensagem:** eventos WhatsApp genéricos foram impedidos de dominar a cena. Apenas pedido, consulta e adoção movimentam o canvas.
- **Ajustes visuais finais:** móveis fora de sala, personagens sobrepostos, navegação sobre objetos, título, responsividade, favicon e preload de fonte foram tratados como polimento de demonstração.
- **Deploy de correção pequena:** quando o checkout do servidor não tinha remote configurado, correções pontuais foram aplicadas por `scp`, rebuild local do serviço afetado, health check e commit/push no GitHub.

## Estado Final Da Entrega

- WhatsApp recebe e responde pelo Omni/Baileys.
- Genie executa o agente nativo `petcare-concierge`.
- Ferramentas reais acessam SQLite, Postgres, HTTP API, MCP e CLI.
- Simulação roda sozinha e persiste eventos no Postgres.
- Mensagens de cliente movem a simulação quando são pedidos, consultas ou adoção.
- Dashboard público roda atrás de Nginx com TLS.
- Testes automatizados cobrem domínio, HTTP, simulação, WhatsApp, segurança de escopo e seleção visual.
- Auditoria local de dependências/CVE está documentada e reproduzível.

## Práticas Mantidas

- Fazer commit e push no GitHub durante a evolução.
- Validar localmente antes de publicar.
- Rebuildar apenas o serviço afetado em produção.
- Confirmar health checks depois de deploy.
- Não documentar valores reais de ambiente, tokens, sessões do WhatsApp ou credenciais.

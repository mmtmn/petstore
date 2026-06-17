# Revisão De Literatura

Este projeto foi definido depois de revisar literatura recente sobre RAG, uso de ferramentas por LLMs, agentes com autonomia controlada e a documentação upstream de Genie/Omni.

## Achados

- **Respostas ancoradas em dados:** surveys de RAG descrevem bases externas como forma de tornar respostas mais corretas, atuais e específicas do domínio. Por isso o agente consulta SQLite/Postgres em vez de depender de fatos fixos no prompt.
- **Ferramentas como ações reais:** literatura de tool learning trata ferramentas como interfaces externas para consultar dados e executar ações. O projeto expõe ações mutáveis: reserva de produto, criação de consulta, lead de adoção e notificação de equipe.
- **Autonomia com restrições explícitas:** trabalhos de Agentic RAG reforçam planejamento, uso de ferramentas, avaliação por processo e limites de domínio. Aqui, o modelo passa por guardrails determinísticos antes de agir.
- **Domínio especializado no WhatsApp:** pesquisas de chatbots WhatsApp com RAG em domínios específicos reforçam a utilidade de ferramentas e dados próprios. A versão Pet Store aplica isso a estoque, clínica, adoção e simulação operacional.
- **Contrato upstream:** Omni fornece canal WhatsApp/Baileys, instâncias, chats, providers e eventos NATS. Genie registra o agente, mantém sessão e recebe turnos via bridge Omni/NATS.

## Fontes

- Gao et al., "Retrieval-Augmented Generation for Large Language Models: A Survey" (arXiv:2312.10997): https://arxiv.org/abs/2312.10997
- Singh et al., "Agentic Retrieval-Augmented Generation: A Survey on Agentic RAG" (arXiv:2501.09136): https://arxiv.org/html/2501.09136v4
- Qu et al., "Tool Learning with Large Language Models: A Survey" (arXiv:2405.17935): https://arxiv.org/html/2405.17935v2
- "Towards a RAG-Based WhatsApp Chatbot for Animal Certification" (SCITEPRESS 2025): https://www.scitepress.org/Papers/2025/134735/134735.pdf
- Genie upstream: https://github.com/automagik-dev/genie
- Omni upstream: https://github.com/automagik-dev/omni
- Genie `/omni` skill: https://github.com/automagik-dev/genie/blob/main/skills/omni/SKILL.md
- Genie Omni bridge: https://github.com/automagik-dev/genie/blob/main/src/services/omni-bridge.ts
- Omni SDK provider schema: https://github.com/automagik-dev/omni/blob/main/packages/sdk/src/client.ts
- Baileys docs: https://baileys.wiki/docs/intro/

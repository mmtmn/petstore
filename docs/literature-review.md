# Literature Review

This project was scoped after checking current agent/RAG/tool-use literature and the upstream Genie/Omni docs.

## Findings

- **Ground answers in data.** The RAG survey by Gao et al. describes RAG as a way to incorporate external databases so answers can be more accurate, current, and domain-specific. This motivated a SQLite-backed product/adoption/vet layer instead of static prompt facts.
- **Use tools for action, not just retrieval.** The tool-learning survey by Qu et al. frames tools as external interfaces that let LLMs acquire knowledge and execute actions. This project therefore includes mutating tools: appointment creation, product reservation, adoption lead creation, and staff notification.
- **Constrain agent autonomy.** The 2026 Agentic RAG survey highlights planning, tool use, autonomy, explicit constraints, process-aware evaluation, and domain knowledge. This project keeps the agent constrained by deterministic service methods and tests.
- **Domain-specific WhatsApp bots need specialized tools.** A 2025 paper on a RAG-based WhatsApp chatbot for animal certification uses domain-specific retrieval over specialized documents. The Pet Store version applies the same principle to pet-store operations.
- **Current upstream contract.** Omni documents WhatsApp Baileys as stable, with instances, chats, providers, automations, API and NATS-backed events. Genie documents `/omni` as the canonical wiring flow: register a Genie agent directory, run `omni connect`, create/reuse the `nats-genie` provider, then verify the bridge with `genie serve status`.
- **Local operational research.** The detailed project-specific write-up is in [genie-omni-deep-dive.md](genie-omni-deep-dive.md), based on the official README files, Genie `/omni` skill, Genie Omni bridge source, Omni SDK provider schema and Baileys docs.

## Sources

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

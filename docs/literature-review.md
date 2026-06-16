# Literature Review

This project was scoped after checking current agent/RAG/tool-use literature and the upstream Genie/Omni docs.

## Findings

- **Ground answers in data.** The RAG survey by Gao et al. describes RAG as a way to incorporate external databases so answers can be more accurate, current, and domain-specific. This motivated a SQLite-backed product/adoption/vet layer instead of static prompt facts.
- **Use tools for action, not just retrieval.** The tool-learning survey by Qu et al. frames tools as external interfaces that let LLMs acquire knowledge and execute actions. This project therefore includes mutating tools: appointment creation, product reservation, adoption lead creation, and staff notification.
- **Constrain agent autonomy.** The 2026 Agentic RAG survey highlights planning, tool use, autonomy, explicit constraints, process-aware evaluation, and domain knowledge. This project keeps the agent constrained by deterministic service methods and tests.
- **Domain-specific WhatsApp bots need specialized tools.** A 2025 paper on a RAG-based WhatsApp chatbot for animal certification uses domain-specific retrieval over specialized documents. The PetCare version applies the same principle to pet-store operations.
- **Current upstream contract.** Omni documents WhatsApp Baileys as stable and its AI-agent path as message event -> NATS -> agent dispatcher -> provider -> reply. Genie documents `/omni`, persistent memory, Postgres-backed events, and Claude/Codex execution support.

## Sources

- Gao et al., "Retrieval-Augmented Generation for Large Language Models: A Survey" (arXiv:2312.10997): https://arxiv.org/abs/2312.10997
- Singh et al., "Agentic Retrieval-Augmented Generation: A Survey on Agentic RAG" (arXiv:2501.09136): https://arxiv.org/html/2501.09136v4
- Qu et al., "Tool Learning with Large Language Models: A Survey" (arXiv:2405.17935): https://arxiv.org/html/2405.17935v2
- "Towards a RAG-Based WhatsApp Chatbot for Animal Certification" (SCITEPRESS 2025): https://www.scitepress.org/Papers/2025/134735/134735.pdf
- Genie upstream: https://github.com/automagik-dev/genie
- Omni upstream: https://github.com/automagik-dev/omni

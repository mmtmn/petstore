# Architecture Notes

## Runtime Flow

1. WhatsApp message arrives through Omni's `whatsapp-baileys` channel.
2. Omni's dispatcher routes the instance to a `nats-genie` provider.
3. Provider publishes `omni.message.<instance-id>.<chat-id>`.
4. `genie serve start` runs the Genie Omni bridge, which subscribes to `omni.message.>`.
5. Genie spawns or resumes the `petcare-concierge` agent.
6. The agent calls `./petcare-tool` for domain reads/writes.
7. The agent sends the answer with `omni say` and closes the turn with `omni done`.
8. Omni receives `omni.reply.<instance-id>.<chat-id>` and sends the reply to WhatsApp.

## Tool Layer

The domain tool layer is intentionally independent of WhatsApp:

- `PetcareRepository` owns SQLite persistence.
- `PetcareService` owns business actions and safety behavior.
- `src/http/app.ts` exposes an HTTP API for inspection and non-MCP integrations.
- `src/mcp/server.ts` exposes MCP tools for MCP-aware hosts.
- `src/cli.ts` exposes the same capabilities to Codex/Claude Code through Bash.

This split keeps WhatsApp transport concerns out of business logic and makes the tools testable without a live WhatsApp number.

## Error Handling

- Zod validates HTTP, CLI, and MCP inputs.
- Stock reservations fail before mutating inventory if any requested quantity is unavailable.
- Adoption leads fail if the pet is missing or already unavailable.
- Veterinary messages are triaged by deterministic red-flag patterns and always include a disclaimer.

## Data Model

- `pets`: adoption catalog and status.
- `products`: retail catalog and stock.
- `customers`: normalized phone identity.
- `appointments`: veterinary intake requests.
- `adoption_leads`: adoption workflow entries.
- `staff_notifications`: internal handoff queue.
- `interaction_logs`: lightweight audit trail for actions.

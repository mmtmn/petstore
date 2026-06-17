import { createAppServices } from './app';
import {
  adoptionLeadRequestSchema,
  appointmentRequestSchema,
  inventorySearchSchema,
  petSearchSchema,
  reserveProductsSchema,
  triageSchema,
} from './domain/schemas';
import { createOpsService } from './ops';
import { parseOpsRole } from './ops/roles';
import type { OpsService } from './ops/service';

type Flags = Map<string, string[]>;

function printHelp(): never {
  console.log(`Pet Store Concierge CLI

Usage:
  bun run petcare -- inventory-search [--query text] [--species dog|cat|bird|rabbit|other|all] [--category food] [--limit 5]
  bun run petcare -- adoptions [--species dog|cat|bird|rabbit|other|all] [--size small|medium|large|any] [--temperament calm] [--limit 5]
  bun run petcare -- triage --description "vomiting and not eating"
  bun run petcare -- book-appointment --guardian-name Ana --phone +5511999999999 --pet-name Nina --species dog --reason "vomiting" --preferred-window "today afternoon"
  bun run petcare -- adoption-lead --pet-id pet-luna --guardian-name Ana --phone +5511999999999 --housing "apartment" --experience "had dogs before"
  bun run petcare -- reserve --customer-name Ana --phone +5511999999999 --item prod-cat-litter:2 --item prod-flea-combo:1
  bun run petcare -- notifications
  bun run petcare -- ops-migrate
  bun run petcare -- ops-tick
  bun run petcare -- ops-events [--limit 20]
  bun run petcare -- ops-messages [--limit 20]
  bun run petcare -- ops-subscriptions
  bun run petcare -- ops-snapshot [--limit 12]
  bun run petcare -- ops-demo-roles [--instance-id local-watch]
  bun run petcare -- ops-action --role owner --action "aprovar entrega" [--target-role clerk] [--message texto]
  bun run petcare -- ops-whatsapp-interaction --message "tem racao?" [--chat-id wa-chat]
  bun run petcare -- owner-report
  bun run petcare -- ops-adjustment --amount-cents 9500000 --summary "Aporte inicial do owner"
  bun run petcare -- role-code --role owner --display-name Thiago --phone +5511999999999
  bun run petcare -- role-claim --code OWN-ABC123 [--chat-id wa-chat --instance-id omni-instance]
  bun run petcare -- role-start --role vet [--display-name Ana]
  bun run petcare -- role-change --role clerk
  bun run petcare -- role-stop
  bun run petcare -- role-status
  bun run petcare -- role-inbox [--mark-read true]
  bun run petcare -- role-handle-message --message "tem areia para gato?"
`);
  process.exit(1);
}

function parseFlags(argv: string[]): Flags {
  const flags: Flags = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token?.startsWith('--')) continue;
    const name = token.slice(2);
    const next = argv[i + 1];
    const value = next && !next.startsWith('--') ? next : 'true';
    if (value !== 'true') i += 1;
    const current = flags.get(name) ?? [];
    current.push(value);
    flags.set(name, current);
  }
  return flags;
}

function flag(flags: Flags, name: string): string | undefined {
  return flags.get(name)?.at(-1);
}

function allFlags(flags: Flags, name: string): string[] {
  return flags.get(name) ?? [];
}

function intFlag(flags: Flags, name: string): number | undefined {
  const value = flag(flags, name);
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function json(data: unknown): void {
  console.log(JSON.stringify(data, null, 2));
}

function boolFlag(flags: Flags, name: string): boolean {
  return flag(flags, name) === 'true';
}

function parseItems(flags: Flags): Array<{ productId: string; quantity: number }> {
  return allFlags(flags, 'item').map((raw) => {
    const [productId, qtyRaw] = raw.split(':');
    if (!productId || !qtyRaw) throw new Error(`Invalid --item "${raw}". Use product-id:quantity`);
    const quantity = Number.parseInt(qtyRaw, 10);
    if (!Number.isFinite(quantity) || quantity < 1) throw new Error(`Invalid quantity in --item "${raw}"`);
    return { productId, quantity };
  });
}

const [, , command, ...rest] = Bun.argv;
if (!command || command === '--help' || command === '-h') printHelp();

const flags = parseFlags(rest);
const services = createAppServices();
let ops: OpsService | undefined;

function opsService(): OpsService {
  ops ??= createOpsService();
  return ops;
}

function roleContext() {
  return {
    chatId: flag(flags, 'chat-id') ?? process.env.OMNI_CHAT ?? process.env.GENIE_OMNI_CHAT_ID,
    instanceId: flag(flags, 'instance-id') ?? process.env.OMNI_INSTANCE,
    displayName: flag(flags, 'display-name') ?? process.env.OMNI_SENDER_NAME ?? process.env.OMNI_SENDER,
    phone: flag(flags, 'phone') ?? process.env.OMNI_SENDER,
  };
}

try {
  switch (command) {
    case 'inventory-search': {
      const input = inventorySearchSchema.parse({
        query: flag(flags, 'query'),
        species: flag(flags, 'species') ?? 'all',
        category: flag(flags, 'category'),
        limit: intFlag(flags, 'limit'),
      });
      json({ items: services.service.searchInventory(input) });
      break;
    }

    case 'adoptions': {
      const input = petSearchSchema.parse({
        species: flag(flags, 'species') ?? 'all',
        size: flag(flags, 'size') ?? 'any',
        temperament: flag(flags, 'temperament'),
        limit: intFlag(flags, 'limit'),
      });
      json({ items: services.service.listAdoptablePets(input) });
      break;
    }

    case 'triage': {
      const input = triageSchema.parse({ description: flag(flags, 'description') ?? '' });
      json({ triage: services.service.triage(input.description) });
      break;
    }

    case 'book-appointment': {
      const input = appointmentRequestSchema.parse({
        guardianName: flag(flags, 'guardian-name'),
        phone: flag(flags, 'phone'),
        petName: flag(flags, 'pet-name'),
        species: flag(flags, 'species'),
        reason: flag(flags, 'reason'),
        preferredWindow: flag(flags, 'preferred-window'),
      });
      json(services.service.bookAppointment(input));
      break;
    }

    case 'adoption-lead': {
      const input = adoptionLeadRequestSchema.parse({
        petId: flag(flags, 'pet-id'),
        guardianName: flag(flags, 'guardian-name'),
        phone: flag(flags, 'phone'),
        housing: flag(flags, 'housing'),
        experience: flag(flags, 'experience'),
        notes: flag(flags, 'notes'),
      });
      json(services.service.createAdoptionLead(input));
      break;
    }

    case 'reserve': {
      const input = reserveProductsSchema.parse({
        customer: {
          name: flag(flags, 'customer-name'),
          phone: flag(flags, 'phone'),
        },
        items: parseItems(flags),
      });
      json(services.service.reserveProducts(input.items, input.customer));
      break;
    }

    case 'notifications': {
      json({ items: services.service.listOpenNotifications() });
      break;
    }

    case 'ops-migrate': {
      await opsService().migrate();
      json({ ok: true });
      break;
    }

    case 'ops-tick': {
      await opsService().migrate();
      json(await opsService().runTick());
      break;
    }

    case 'ops-events': {
      await opsService().migrate();
      json({ items: await opsService().recentEvents(intFlag(flags, 'limit') ?? 20) });
      break;
    }

    case 'ops-messages': {
      await opsService().migrate();
      json({ items: await opsService().recentMessages(intFlag(flags, 'limit') ?? 20) });
      break;
    }

    case 'ops-subscriptions': {
      await opsService().migrate();
      json({ items: await opsService().subscriptions() });
      break;
    }

    case 'ops-snapshot': {
      await opsService().migrate();
      json({
        snapshot: await opsService().snapshot(intFlag(flags, 'limit') ?? 12),
        inventory: services.service.listInventorySnapshot(intFlag(flags, 'inventory-limit') ?? 8),
      });
      break;
    }

    case 'ops-demo-roles': {
      await opsService().migrate();
      json({ subscriptions: await opsService().ensureDemoRoles(flag(flags, 'instance-id') ?? 'local-watch') });
      break;
    }

    case 'ops-action': {
      await opsService().migrate();
      const actorName = flag(flags, 'actor-name');
      const message = flag(flags, 'message');
      const targetRole = flag(flags, 'target-role');
      json(
        await opsService().recordPlayerAction({
          role: parseOpsRole(flag(flags, 'role') ?? ''),
          action: flag(flags, 'action') ?? '',
          ...(actorName && { actorName }),
          ...(message && { message }),
          ...(targetRole && { targetRole: parseOpsRole(targetRole) }),
        }),
      );
      break;
    }

    case 'ops-whatsapp-interaction': {
      await opsService().migrate();
      json(await opsService().recordWhatsAppInteraction(flag(flags, 'message') ?? '', roleContext()));
      break;
    }

    case 'owner-report': {
      await opsService().migrate();
      json({ report: await opsService().ownerReport() });
      break;
    }

    case 'ops-adjustment': {
      await opsService().migrate();
      const amountCents = intFlag(flags, 'amount-cents');
      if (!amountCents) throw new Error('Provide --amount-cents as a non-zero integer');
      json({
        event: await opsService().recordLedgerAdjustment(amountCents, flag(flags, 'summary') ?? 'Ajuste operacional do owner'),
        report: await opsService().ownerReport(),
      });
      break;
    }

    case 'role-code': {
      await opsService().migrate();
      json({
        subscription: await opsService().createCode(
          flag(flags, 'role') ?? '',
          flag(flags, 'display-name') ?? 'WhatsApp user',
          flag(flags, 'phone'),
        ),
      });
      break;
    }

    case 'role-claim': {
      await opsService().migrate();
      json({ subscription: await opsService().claimCode(flag(flags, 'code') ?? '', roleContext()) });
      break;
    }

    case 'role-start': {
      await opsService().migrate();
      json({ subscription: await opsService().startRole(flag(flags, 'role') ?? '', roleContext()) });
      break;
    }

    case 'role-change': {
      await opsService().migrate();
      json({ subscription: await opsService().changeRole(flag(flags, 'role') ?? '', roleContext()) });
      break;
    }

    case 'role-stop': {
      await opsService().migrate();
      json({ subscription: await opsService().stopRole(roleContext()) });
      break;
    }

    case 'role-status': {
      await opsService().migrate();
      json({ subscription: await opsService().roleStatus(roleContext()) });
      break;
    }

    case 'role-inbox': {
      await opsService().migrate();
      json({ items: await opsService().inbox(roleContext(), boolFlag(flags, 'mark-read')) });
      break;
    }

    case 'role-handle-message': {
      await opsService().migrate();
      json(await opsService().handleInboundMessage(flag(flags, 'message') ?? '', roleContext()));
      break;
    }

    default:
      printHelp();
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  services.handle.close();
  await ops?.close().catch(() => {});
}

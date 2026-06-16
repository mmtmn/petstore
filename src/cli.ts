import { createAppServices } from './app';
import {
  adoptionLeadRequestSchema,
  appointmentRequestSchema,
  inventorySearchSchema,
  petSearchSchema,
  reserveProductsSchema,
  triageSchema,
} from './domain/schemas';

type Flags = Map<string, string[]>;

function printHelp(): never {
  console.log(`PetCare Concierge CLI

Usage:
  bun run petcare -- inventory-search [--query text] [--species dog|cat|bird|rabbit|other|all] [--category food] [--limit 5]
  bun run petcare -- adoptions [--species dog|cat|bird|rabbit|other|all] [--size small|medium|large|any] [--temperament calm] [--limit 5]
  bun run petcare -- triage --description "vomiting and not eating"
  bun run petcare -- book-appointment --guardian-name Ana --phone +5511999999999 --pet-name Nina --species dog --reason "vomiting" --preferred-window "today afternoon"
  bun run petcare -- adoption-lead --pet-id pet-luna --guardian-name Ana --phone +5511999999999 --housing "apartment" --experience "had dogs before"
  bun run petcare -- reserve --customer-name Ana --phone +5511999999999 --item prod-cat-litter:2 --item prod-flea-combo:1
  bun run petcare -- notifications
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

    default:
      printHelp();
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  services.handle.close();
}

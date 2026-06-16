import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createAppServices } from '../app';
import { SPECIES } from '../domain/types';

function jsonContent(data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

const speciesEnum = z.enum(SPECIES);

const services = createAppServices();
const server = new McpServer({
  name: 'petcare-concierge-tools',
  version: '0.1.0',
});

server.registerTool(
  'search_inventory',
  {
    title: 'Search pet store inventory',
    description: 'Searches the SQLite-backed retail catalog for food, hygiene, and health products.',
    inputSchema: {
      query: z.string().optional(),
      species: z.union([speciesEnum, z.literal('all')]).optional(),
      category: z.string().optional(),
      limit: z.number().int().min(1).max(20).optional(),
    },
  },
  async (args) => jsonContent({ items: services.service.searchInventory(args) }),
);

server.registerTool(
  'list_adoptable_pets',
  {
    title: 'List adoptable pets',
    description: 'Returns adoptable animals from the shelter side of the pet store.',
    inputSchema: {
      species: z.union([speciesEnum, z.literal('all')]).optional(),
      size: z.enum(['small', 'medium', 'large', 'any']).optional(),
      temperament: z.string().optional(),
      limit: z.number().int().min(1).max(20).optional(),
    },
  },
  async (args) => jsonContent({ items: services.service.listAdoptablePets(args) }),
);

server.registerTool(
  'triage_symptoms',
  {
    title: 'Veterinary symptom triage',
    description: 'Classifies reported symptoms as routine, urgent, or emergency using deterministic safety rules.',
    inputSchema: {
      description: z.string().min(1),
    },
  },
  async (args) => jsonContent({ triage: services.service.triage(args.description) }),
);

server.registerTool(
  'book_vet_appointment',
  {
    title: 'Book veterinary appointment',
    description: 'Creates a veterinary appointment request and notifies staff.',
    inputSchema: {
      guardianName: z.string().min(2),
      phone: z.string().min(8),
      petName: z.string().min(1),
      species: speciesEnum,
      reason: z.string().min(3),
      preferredWindow: z.string().min(3),
    },
  },
  async (args) => jsonContent(services.service.bookAppointment(args)),
);

server.registerTool(
  'create_adoption_lead',
  {
    title: 'Create adoption lead',
    description: 'Creates an adoption lead, marks the selected pet as pending, and notifies the adoption team.',
    inputSchema: {
      petId: z.string().min(1),
      guardianName: z.string().min(2),
      phone: z.string().min(8),
      housing: z.string().min(3),
      experience: z.string().min(3),
      notes: z.string().optional(),
    },
  },
  async (args) => jsonContent(services.service.createAdoptionLead(args)),
);

server.registerTool(
  'reserve_products',
  {
    title: 'Reserve products',
    description: 'Quotes and reserves products, reducing stock when all requested quantities are available.',
    inputSchema: {
      customer: z.object({
        name: z.string().min(2),
        phone: z.string().min(8),
      }),
      items: z
        .array(
          z.object({
            productId: z.string().min(1),
            quantity: z.number().int().min(1).max(50),
          }),
        )
        .min(1)
        .max(20),
    },
  },
  async (args) => jsonContent(services.service.reserveProducts(args.items, args.customer)),
);

server.registerTool(
  'list_staff_notifications',
  {
    title: 'List staff notifications',
    description: 'Lists open notifications created by appointment, adoption, and product reservation workflows.',
  },
  async () => jsonContent({ items: services.service.listOpenNotifications() }),
);

server.registerResource(
  'petcare_catalog_summary',
  'petcare://catalog/summary',
  {
    title: 'PetCare catalog summary',
    description: 'Quick summary of current adoption and inventory data.',
    mimeType: 'application/json',
  },
  async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: 'application/json',
        text: JSON.stringify(
          {
            adoptablePets: services.service.listAdoptablePets({ limit: 20 }),
            featuredInventory: services.service.searchInventory({ limit: 20 }),
          },
          null,
          2,
        ),
      },
    ],
  }),
);

const transport = new StdioServerTransport();
await server.connect(transport);

function shutdown(): void {
  services.handle.close();
  void server.close().finally(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { PetcareService } from '../domain/service';
import {
  adoptionLeadRequestSchema,
  appointmentRequestSchema,
  inventorySearchSchema,
  petSearchSchema,
  reserveProductsSchema,
  triageSchema,
} from '../domain/schemas';
import { rateLimitMiddleware, type RateLimitPolicy } from './rate-limit';

const MAX_JSON_BODY_BYTES = 64 * 1024;

function parseLimit(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function validationError(error: z.ZodError): HTTPException {
  return new HTTPException(400, { message: z.prettifyError(error) });
}

function parseQuery<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

async function parseJson<T>(schema: z.ZodType<T>, request: Request): Promise<T> {
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new HTTPException(415, { message: 'Expected application/json body' });
  }
  const contentLength = Number.parseInt(request.headers.get('content-length') ?? '0', 10);
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
    throw new HTTPException(413, { message: 'JSON body is too large' });
  }
  const body = (await request.json().catch(() => {
    throw new HTTPException(400, { message: 'Invalid JSON body' });
  })) as unknown;
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

export interface HttpAppOptions {
  rateLimit?: RateLimitPolicy | false;
}

export function createHttpApp(service: PetcareService, options: HttpAppOptions = {}): Hono {
  const app = new Hono();
  const rateLimit = options.rateLimit ?? { windowMs: 60_000, maxRequests: 120 };

  if (rateLimit) {
    app.use('*', rateLimitMiddleware({ ...rateLimit, keyPrefix: 'petstore-http' }));
  }

  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ error: error.message }, error.status);
    }
    console.error(error);
    return c.json({ error: 'Internal Server Error' }, 500);
  });

  app.get('/health', (c) =>
    c.json({
      ok: true,
      service: 'petcare-concierge',
      timestamp: new Date().toISOString(),
    }),
  );

  app.get('/inventory/search', (c) => {
    const query = c.req.query('query');
    const category = c.req.query('category');
    const raw = {
      ...(query ? { query } : {}),
      ...(category ? { category } : {}),
      species: c.req.query('species') ?? 'all',
      limit: parseLimit(c.req.query('limit')),
    };
    const input = parseQuery(inventorySearchSchema, raw);
    return c.json({ items: service.searchInventory(input) });
  });

  app.get('/adoptions', (c) => {
    const input = parseQuery(petSearchSchema, {
      species: c.req.query('species') ?? 'all',
      size: c.req.query('size') ?? 'any',
      temperament: c.req.query('temperament'),
      limit: parseLimit(c.req.query('limit')),
    });
    return c.json({ items: service.listAdoptablePets(input) });
  });

  app.get('/adoptions/:id', (c) => {
    const pet = service.getPet(c.req.param('id'));
    if (!pet) throw new HTTPException(404, { message: 'Pet not found' });
    return c.json({ pet });
  });

  app.post('/triage', async (c) => {
    const input = await parseJson(triageSchema, c.req.raw);
    return c.json({ triage: service.triage(input.description) });
  });

  app.post('/appointments', async (c) => {
    const input = await parseJson(appointmentRequestSchema, c.req.raw);
    return c.json(service.bookAppointment(input), 201);
  });

  app.post('/adoption-leads', async (c) => {
    const input = await parseJson(adoptionLeadRequestSchema, c.req.raw);
    return c.json(service.createAdoptionLead(input), 201);
  });

  app.post('/reservations', async (c) => {
    const input = await parseJson(reserveProductsSchema, c.req.raw);
    return c.json(service.reserveProducts(input.items, input.customer), 201);
  });

  app.get('/staff/notifications', (c) => c.json({ items: service.listOpenNotifications() }));

  return app;
}

import { afterEach, describe, expect, test } from 'bun:test';
import { createHttpApp, type HttpAppOptions } from '../src/http/app';
import { makeTestServices } from './helpers';

let current: ReturnType<typeof makeTestServices> | null = null;

function app(options?: HttpAppOptions) {
  current = makeTestServices();
  return createHttpApp(current.service, options);
}

afterEach(() => {
  current?.handle.close();
  current = null;
});

describe('HTTP API', () => {
  test('GET /health returns service status', async () => {
    const response = await app().request('/health');
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
  });

  test('GET /inventory/search validates query params and returns items', async () => {
    const response = await app().request('/inventory/search?query=antipulgas&species=all');
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: Array<{ id: string }> };
    expect(body.items[0]?.id).toBe('prod-flea-combo');
  });

  test('GET /inventory/search rejects invalid query params with 400', async () => {
    const response = await app().request('/inventory/search?species=dragon&limit=999');
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string };
    expect(body.error).toContain('species');
  });

  test('POST /appointments creates appointment', async () => {
    const response = await app().request('/appointments', {
      method: 'POST',
      body: JSON.stringify({
        guardianName: 'Julia Rocha',
        phone: '+5511666666666',
        petName: 'Mel',
        species: 'cat',
        reason: 'olho fechado com secrecao',
        preferredWindow: 'amanha cedo',
      }),
      headers: { 'content-type': 'application/json' },
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as { appointment: { priority: string }; notification: { audience: string } };
    expect(body.appointment.priority).toBe('urgent');
    expect(body.notification.audience).toBe('veterinary');
  });

  test('POST /appointments rejects invalid input', async () => {
    const response = await app().request('/appointments', {
      method: 'POST',
      body: JSON.stringify({ guardianName: 'A' }),
      headers: { 'content-type': 'application/json' },
    });

    expect(response.status).toBe(400);
  });

  test('POST /appointments rejects non-JSON and oversized bodies', async () => {
    const nonJson = await app().request('/appointments', {
      method: 'POST',
      body: 'guardianName=Julia',
      headers: { 'content-type': 'text/plain' },
    });
    expect(nonJson.status).toBe(415);

    const tooLarge = await app().request('/appointments', {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json', 'content-length': `${70 * 1024}` },
    });
    expect(tooLarge.status).toBe(413);
  });

  test('POST /reservations creates a reservation and staff notification', async () => {
    const response = await app().request('/reservations', {
      method: 'POST',
      body: JSON.stringify({
        customer: { name: 'Carla Mendes', phone: '+5511777777777' },
        items: [{ productId: 'prod-cat-litter', quantity: 2 }],
      }),
      headers: { 'content-type': 'application/json' },
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as { quote: { totalCents: number }; notification: { audience: string } };
    expect(body.quote.totalCents).toBe(9980);
    expect(body.notification.audience).toBe('inventory');
  });

  test('rate limits repeated requests per forwarded client', async () => {
    const testApp = app({ rateLimit: { windowMs: 60_000, maxRequests: 2 } });
    const headers = { 'x-forwarded-for': '203.0.113.10' };

    expect((await testApp.request('/inventory/search?species=all', { headers })).status).toBe(200);
    expect((await testApp.request('/adoptions', { headers })).status).toBe(200);

    const limited = await testApp.request('/staff/notifications', { headers });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    expect(limited.headers.get('x-ratelimit-limit')).toBe('2');
    expect(limited.headers.get('x-ratelimit-remaining')).toBe('0');

    const otherClient = await testApp.request('/staff/notifications', { headers: { 'x-forwarded-for': '203.0.113.11' } });
    expect(otherClient.status).toBe(200);
  });
});

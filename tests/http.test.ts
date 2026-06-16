import { afterEach, describe, expect, test } from 'bun:test';
import { createHttpApp } from '../src/http/app';
import { makeTestServices } from './helpers';

let current: ReturnType<typeof makeTestServices> | null = null;

function app() {
  current = makeTestServices();
  return createHttpApp(current.service);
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
});

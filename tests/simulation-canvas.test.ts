import { afterEach, describe, expect, test } from 'bun:test';

import { buildActionChain, type EventItem, type SimState } from '../apps/sim-web/lib/actionChain';

const realDateNow = Date.now;
const now = Date.parse('2026-06-17T08:13:30.000Z');

function event(input: {
  id: string;
  kind: string;
  createdAt: string;
  metadata: Record<string, unknown>;
  summary?: string;
}): EventItem {
  return {
    id: input.id,
    kind: input.kind,
    actorRole: { String: 'pet_owner', Valid: input.kind === 'player_action' },
    severity: 'info',
    amountCents: 0,
    summary: input.summary ?? input.kind,
    metadata: input.metadata,
    createdAt: input.createdAt,
  };
}

function state(events: EventItem[]): SimState {
  return {
    events,
    actors: [],
    clock: {
      day: 1,
      hour: 9,
      minute: 0,
      label: '09:00',
      phase: 'open',
      storeOpen: true,
    },
    generatedAt: new Date(now).toISOString(),
  };
}

describe('simulation canvas chain selection', () => {
  afterEach(() => {
    Date.now = realDateNow;
  });

  test('shows a fresh WhatsApp interaction once and allows the simulation to continue', () => {
    Date.now = () => now;

    const chain = buildActionChain(
      state([
        event({
          id: 'wa-1',
          kind: 'player_action',
          createdAt: '2026-06-17T08:13:21.000Z',
          metadata: { source: 'whatsapp', group: 'retail_inventory', journey: 'retail_order', pendingQuestion: 'pickup_time' },
        }),
        event({
          id: 'tick-1-sale',
          kind: 'retail_sale',
          createdAt: '2026-06-17T08:13:02.000Z',
          metadata: { tickId: 'tick-1', tickNumber: 1, group: 'retail_inventory' },
        }),
      ]),
    );

    expect(chain.key).toBe('event-wa-1');
    expect(chain.autoAdvance).toBe(true);
  });

  test('prefers a newer deterministic tick over a still-recent WhatsApp interaction', () => {
    Date.now = () => now;

    const chain = buildActionChain(
      state([
        event({
          id: 'tick-2-sale',
          kind: 'retail_sale',
          createdAt: '2026-06-17T08:13:28.000Z',
          metadata: { tickId: 'tick-2', tickNumber: 2, group: 'retail_inventory' },
        }),
        event({
          id: 'wa-1',
          kind: 'player_action',
          createdAt: '2026-06-17T08:13:21.000Z',
          metadata: { source: 'whatsapp', group: 'retail_inventory', journey: 'retail_order', pendingQuestion: 'pickup_time' },
        }),
      ]),
    );

    expect(chain.key).toBe('tick-2');
  });

  test('keeps generic WhatsApp support messages out of the active canvas chain', () => {
    Date.now = () => now;

    const chain = buildActionChain(
      state([
        event({
          id: 'wa-1',
          kind: 'player_action',
          createdAt: '2026-06-17T08:13:21.000Z',
          metadata: { source: 'whatsapp', group: 'manual', journey: 'general', routeReason: 'general_message' },
        }),
        event({
          id: 'tick-1-sale',
          kind: 'retail_sale',
          createdAt: '2026-06-17T08:13:02.000Z',
          metadata: { tickId: 'tick-1', tickNumber: 1, group: 'retail_inventory' },
        }),
      ]),
    );

    expect(chain.key).toBe('tick-1');
  });

  test('does not let an old WhatsApp interaction pin the canvas forever', () => {
    Date.now = () => now;

    const chain = buildActionChain(
      state([
        event({
          id: 'wa-1',
          kind: 'player_action',
          createdAt: '2026-06-17T08:12:00.000Z',
          metadata: { source: 'whatsapp', group: 'retail_inventory', journey: 'retail_order', pendingQuestion: 'pickup_time' },
        }),
        event({
          id: 'tick-1-sale',
          kind: 'retail_sale',
          createdAt: '2026-06-17T08:11:55.000Z',
          metadata: { tickId: 'tick-1', tickNumber: 1, group: 'retail_inventory' },
        }),
      ]),
    );

    expect(chain.key).toBe('tick-1');
  });
});

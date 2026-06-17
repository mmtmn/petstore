import { describe, expect, test } from 'bun:test';
import { FixedWindowRateLimiter, clientKeyFromHeaders } from '../src/http/rate-limit';

describe('fixed-window rate limiter', () => {
  test('allows requests until the limit and resets on the next window', () => {
    let now = 1_000;
    const limiter = new FixedWindowRateLimiter({
      windowMs: 1_000,
      maxRequests: 2,
      now: () => now,
    });

    expect(limiter.hit('client-a').allowed).toBe(true);
    expect(limiter.hit('client-a').allowed).toBe(true);
    const blocked = limiter.hit('client-a');
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);

    now = 2_001;
    const reset = limiter.hit('client-a');
    expect(reset.allowed).toBe(true);
    expect(reset.remaining).toBe(1);
  });

  test('uses the first forwarded IP as the client key', () => {
    const headers = new Headers({
      'x-forwarded-for': '203.0.113.10, 10.0.0.1',
      'x-real-ip': '198.51.100.20',
    });

    expect(clientKeyFromHeaders(headers)).toBe('203.0.113.10');
  });
});

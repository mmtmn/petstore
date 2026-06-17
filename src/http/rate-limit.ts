import type { MiddlewareHandler } from 'hono';

export interface RateLimitPolicy {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitResult extends RateLimitPolicy {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface Bucket {
  windowStart: number;
  count: number;
}

interface FixedWindowRateLimiterOptions extends RateLimitPolicy {
  now?: () => number;
  maxKeys?: number;
}

export class FixedWindowRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly now: () => number;
  private readonly maxKeys: number;
  private sweepCounter = 0;

  constructor(private readonly options: FixedWindowRateLimiterOptions) {
    if (!Number.isFinite(options.windowMs) || options.windowMs <= 0) {
      throw new Error(`Invalid rate limit window: ${options.windowMs}`);
    }
    if (!Number.isFinite(options.maxRequests) || options.maxRequests <= 0) {
      throw new Error(`Invalid rate limit max requests: ${options.maxRequests}`);
    }
    this.now = options.now ?? Date.now;
    this.maxKeys = options.maxKeys ?? 10_000;
  }

  hit(key: string): RateLimitResult {
    const now = this.now();
    const safeKey = normalizeRateLimitKey(key);
    const windowStart = Math.floor(now / this.options.windowMs) * this.options.windowMs;
    const bucket = this.buckets.get(safeKey);

    if (!bucket || bucket.windowStart !== windowStart) {
      this.buckets.set(safeKey, { windowStart, count: 1 });
      this.sweepIfNeeded(now);
      return this.result(1, windowStart, now);
    }

    bucket.count += 1;
    this.sweepIfNeeded(now);
    return this.result(bucket.count, bucket.windowStart, now);
  }

  private result(count: number, windowStart: number, now: number): RateLimitResult {
    const resetAt = windowStart + this.options.windowMs;
    const remaining = Math.max(0, this.options.maxRequests - count);
    return {
      windowMs: this.options.windowMs,
      maxRequests: this.options.maxRequests,
      allowed: count <= this.options.maxRequests,
      remaining,
      resetAt,
      retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
    };
  }

  private sweepIfNeeded(now: number): void {
    this.sweepCounter += 1;
    if (this.buckets.size <= this.maxKeys && this.sweepCounter % 128 !== 0) return;

    for (const [key, bucket] of this.buckets) {
      if (bucket.windowStart + this.options.windowMs <= now) this.buckets.delete(key);
    }
  }
}

export interface HonoRateLimitOptions extends RateLimitPolicy {
  keyPrefix?: string;
}

export function rateLimitMiddleware(options: HonoRateLimitOptions): MiddlewareHandler {
  const limiter = new FixedWindowRateLimiter(options);
  const keyPrefix = options.keyPrefix ?? 'http';

  return async (c, next) => {
    if (c.req.method === 'OPTIONS' || c.req.path === '/health') {
      await next();
      return;
    }

    const result = limiter.hit(`${keyPrefix}:${clientKeyFromHeaders(c.req.raw.headers)}`);
    setRateLimitHeaders(c.header.bind(c), result);

    if (!result.allowed) {
      c.header('Retry-After', String(result.retryAfterSeconds));
      return c.json({ error: 'Muitas requisições. Tente novamente em instantes.' }, 429);
    }

    await next();
  };
}

export function clientKeyFromHeaders(headers: Headers): string {
  return (
    firstForwardedFor(headers.get('x-forwarded-for')) ??
    cleanHeaderValue(headers.get('x-real-ip')) ??
    cleanHeaderValue(headers.get('cf-connecting-ip')) ??
    'local'
  );
}

export function setRateLimitHeaders(setHeader: (name: string, value: string) => void, result: RateLimitResult): void {
  setHeader('X-RateLimit-Limit', String(result.maxRequests));
  setHeader('X-RateLimit-Remaining', String(result.remaining));
  setHeader('X-RateLimit-Reset', String(Math.ceil(result.resetAt / 1000)));
}

export function normalizeRateLimitKey(value: string): string {
  const clean = value
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 200);
  return clean || 'unknown';
}

function firstForwardedFor(value: string | null): string | null {
  if (!value) return null;
  return cleanHeaderValue(value.split(',')[0] ?? null);
}

function cleanHeaderValue(value: string | null): string | null {
  const clean = value?.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return clean || null;
}

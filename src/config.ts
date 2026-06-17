import { resolve } from 'node:path';

export interface AppConfig {
  dbPath: string;
  apiHost: string;
  apiPort: number;
  httpRateLimitWindowMs: number;
  httpRateLimitMax: number;
}

function parsePositiveInt(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const value = env[key];
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${key}: ${value}`);
  }
  return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const apiPort = parsePositiveInt(env, 'PETCARE_API_PORT', 8787);
  if (apiPort > 65535) {
    throw new Error(`Invalid PETCARE_API_PORT: ${env.PETCARE_API_PORT}`);
  }

  return {
    dbPath: resolve(env.PETCARE_DB_PATH ?? 'data/petcare.sqlite'),
    apiHost: env.PETCARE_API_HOST ?? '0.0.0.0',
    apiPort,
    httpRateLimitWindowMs: parsePositiveInt(env, 'PETCARE_HTTP_RATE_LIMIT_WINDOW_MS', 60_000),
    httpRateLimitMax: parsePositiveInt(env, 'PETCARE_HTTP_RATE_LIMIT_MAX', 120),
  };
}

export function formatCents(cents: number, locale = 'pt-BR', currency = 'BRL'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
}

import { resolve } from 'node:path';

export interface AppConfig {
  dbPath: string;
  apiHost: string;
  apiPort: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const apiPort = Number.parseInt(env.PETCARE_API_PORT ?? '8787', 10);
  if (!Number.isFinite(apiPort) || apiPort <= 0 || apiPort > 65535) {
    throw new Error(`Invalid PETCARE_API_PORT: ${env.PETCARE_API_PORT}`);
  }

  return {
    dbPath: resolve(env.PETCARE_DB_PATH ?? 'data/petcare.sqlite'),
    apiHost: env.PETCARE_API_HOST ?? '0.0.0.0',
    apiPort,
  };
}

export function formatCents(cents: number, locale = 'pt-BR', currency = 'BRL'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
}

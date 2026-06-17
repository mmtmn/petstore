import { loadConfig } from '../config';
import { createAppServices } from '../app';
import { createHttpApp } from './app';

const config = loadConfig();
const services = createAppServices(config.dbPath);
const app = createHttpApp(services.service, {
  rateLimit: {
    windowMs: config.httpRateLimitWindowMs,
    maxRequests: config.httpRateLimitMax,
  },
});

const server = Bun.serve({
  hostname: config.apiHost,
  port: config.apiPort,
  fetch: app.fetch,
});

process.on('SIGINT', () => {
  services.handle.close();
  server.stop(true);
  process.exit(0);
});

process.on('SIGTERM', () => {
  services.handle.close();
  server.stop(true);
  process.exit(0);
});

console.log(`Pet Store API listening on http://${server.hostname}:${server.port}`);

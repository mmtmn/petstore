import { createOpsService } from './index';

const intervalMs = Number.parseInt(process.env.PETCARE_OPS_TICK_MS ?? '300000', 10);
if (!Number.isFinite(intervalMs) || intervalMs < 10_000) {
  throw new Error('PETCARE_OPS_TICK_MS must be at least 10000');
}

const service = createOpsService();
await service.migrate();

async function tick(): Promise<void> {
  const result = await service.runTick();
  console.log(
    JSON.stringify({
      tickId: result.tickId,
      events: result.events.length,
      messages: result.messages.length,
      timestamp: new Date().toISOString(),
    }),
  );
}

await tick();
const timer = setInterval(() => {
  tick().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
  });
}, intervalMs);

async function shutdown(): Promise<void> {
  clearInterval(timer);
  await service.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

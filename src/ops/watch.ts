import { createAppServices } from '../app';
import { formatCents } from '../config';
import type { Product } from '../domain/types';
import { createOpsService } from './index';
import { roleLabel } from './roles';
import type { OpsEvent, OpsRole, OpsRoleMessage, OpsSnapshot, RoleSubscription } from './types';

type Flags = Map<string, string>;

const ROLE_ORDER: OpsRole[] = ['owner', 'vet', 'clerk', 'delivery', 'pet_owner', 'pet_adopter'];

function parseFlags(argv: string[]): Flags {
  const flags: Flags = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token?.startsWith('--')) continue;
    const name = token.slice(2);
    const next = argv[i + 1];
    const value = next && !next.startsWith('--') ? next : 'true';
    if (value !== 'true') i += 1;
    flags.set(name, value);
  }
  return flags;
}

function intFlag(flags: Flags, name: string, fallback: number): number {
  const value = flags.get(name);
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function amount(value: number): string {
  if (value === 0) return 'neutral';
  return `${value > 0 ? '+' : '-'}${formatCents(Math.abs(value))}`;
}

function time(value: string): string {
  return new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function roleCounts(subscriptions: RoleSubscription[]): string {
  return ROLE_ORDER.map((role) => {
    const active = subscriptions.filter((item) => item.role === role && item.status === 'active').length;
    return `${roleLabel(role)}:${active}`;
  }).join('  ');
}

function groupLabel(event: OpsEvent): string {
  const group = event.metadata.group;
  return typeof group === 'string' ? group.replace(/_/g, '/') : 'manual';
}

function metadataHint(event: OpsEvent): string {
  const product = event.metadata.product;
  const pet = event.metadata.pet;
  const route = event.metadata.route;
  const stockDelta = event.metadata.stockDelta;
  const parts = [
    typeof product === 'string' ? product : undefined,
    typeof pet === 'string' ? `animal ${pet}` : undefined,
    typeof route === 'string' ? `rota ${route}` : undefined,
    typeof stockDelta === 'number' ? `estoque ${stockDelta > 0 ? '+' : ''}${stockDelta}` : undefined,
  ].filter(Boolean);
  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

function formatEvent(event: OpsEvent): string {
  const role = event.actorRole ? roleLabel(event.actorRole) : 'sistema';
  return `${time(event.createdAt)}  ${groupLabel(event).padEnd(16)}  ${role.padEnd(12)}  ${amount(event.amountCents).padEnd(14)}  ${
    event.summary
  }${metadataHint(event)}`;
}

function formatMessages(messages: OpsRoleMessage[]): string[] {
  const groups = new Map<
    string,
    { message: OpsRoleMessage; count: number }
  >();
  for (const message of messages) {
    const key = `${message.role}:${message.status}:${message.eventId ?? 'none'}:${message.title}`;
    const existing = groups.get(key);
    if (existing) {
      existing.count += 1;
      if (message.createdAt > existing.message.createdAt) existing.message = message;
    } else {
      groups.set(key, { message, count: 1 });
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.message.createdAt.localeCompare(a.message.createdAt))
    .map(({ message, count }) => {
      const countText = count > 1 ? `x${count}` : '  ';
      return `${time(message.createdAt)}  ${roleLabel(message.role).padEnd(18)}  ${message.status.padEnd(7)}  ${countText.padEnd(3)}  ${
        message.title
      }`;
    });
}

function formatInventory(products: Product[]): string[] {
  return products.map((product) => {
    const stock = `${product.stockQty} un`.padEnd(6);
    return `${stock}  ${formatCents(product.priceCents).padEnd(13)}  ${product.name}`;
  });
}

function render(snapshot: OpsSnapshot, inventory: Product[]): string {
  const lines: string[] = [];
  lines.push('Pet Store Ops Watch');
  lines.push(`Atualizado: ${time(snapshot.generatedAt)}`);
  lines.push('');
  lines.push(
    `Financeiro: receita ${formatCents(snapshot.report.revenueCents)} | despesas ${formatCents(
      Math.abs(snapshot.report.expenseCents),
    )} | resultado ${formatCents(snapshot.report.netCents)}`,
  );
  lines.push(
    `Eventos: ${snapshot.report.eventCount} | atrasos: ${snapshot.report.lateStaffEvents} | mensagens abertas: ${snapshot.report.openMessages}`,
  );
  lines.push(`Papeis ativos: ${roleCounts(snapshot.subscriptions)}`);
  lines.push('');
  lines.push('Interacoes recentes');
  lines.push(...snapshot.events.map(formatEvent));
  lines.push('');
  lines.push('Mensagens roteadas');
  lines.push(...formatMessages(snapshot.messages));
  lines.push('');
  lines.push('Inventario com menor estoque');
  lines.push(...formatInventory(inventory));
  return lines.join('\n');
}

function clearScreen(): void {
  process.stdout.write('\x1b[2J\x1b[H');
}

const flags = parseFlags(Bun.argv.slice(2));
const intervalMs = Math.max(1000, intFlag(flags, 'interval-ms', 5000));
const limit = Math.max(4, Math.min(intFlag(flags, 'limit', 12), 30));
const once = flags.get('once') === 'true';
const noClear = flags.get('no-clear') === 'true' || once;

const ops = createOpsService();
const app = createAppServices();

async function draw(): Promise<void> {
  await ops.migrate();
  const [snapshot, inventory] = await Promise.all([ops.snapshot(limit), Promise.resolve(app.service.listInventorySnapshot(8))]);
  if (!noClear) clearScreen();
  console.log(render(snapshot, inventory));
}

if (once) {
  await draw();
  app.handle.close();
  await ops.close();
  process.exit(0);
}

await draw();
const timer = setInterval(() => {
  draw().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
  });
}, intervalMs);

async function shutdown(): Promise<void> {
  clearInterval(timer);
  app.handle.close();
  await ops.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

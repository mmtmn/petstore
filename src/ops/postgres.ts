import postgres, { type Sql } from 'postgres';
import type { OpsEvent, OpsMessageStatus, OpsRateLimitHit, OpsRole, OpsRoleMessage, OwnerReport, RoleContext, RoleSubscription } from './types';
import type { OpsStore } from './service';

function nowIso(): string {
  return new Date().toISOString();
}

function normalizePhone(phone: string | undefined): string | undefined {
  return phone?.replace(/[^\d+]/g, '').trim() || undefined;
}

function toRoleSubscription(row: Record<string, unknown>): RoleSubscription {
  return {
    id: String(row.id),
    role: row.role as OpsRole,
    displayName: String(row.display_name),
    phone: row.phone ? String(row.phone) : null,
    whatsappInstanceId: row.whatsapp_instance_id ? String(row.whatsapp_instance_id) : null,
    whatsappChatId: row.whatsapp_chat_id ? String(row.whatsapp_chat_id) : null,
    activationCode: String(row.activation_code),
    status: row.status as RoleSubscription['status'],
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
    lastSeenAt: row.last_seen_at instanceof Date ? row.last_seen_at.toISOString() : row.last_seen_at ? String(row.last_seen_at) : null,
  };
}

function toOpsEvent(row: Record<string, unknown>): OpsEvent {
  return {
    id: String(row.id),
    kind: String(row.kind),
    actorRole: row.actor_role ? (row.actor_role as OpsRole) : null,
    actorName: row.actor_name ? String(row.actor_name) : null,
    severity: row.severity as OpsEvent['severity'],
    amountCents: Number(row.amount_cents),
    summary: String(row.summary),
    metadata: (row.metadata as Record<string, unknown>) ?? {},
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

function toOpsRoleMessage(row: Record<string, unknown>): OpsRoleMessage {
  return {
    id: String(row.id),
    subscriptionId: String(row.subscription_id),
    role: row.role as OpsRole,
    whatsappInstanceId: row.whatsapp_instance_id ? String(row.whatsapp_instance_id) : null,
    whatsappChatId: row.whatsapp_chat_id ? String(row.whatsapp_chat_id) : null,
    routingCode: String(row.routing_code),
    title: String(row.title),
    body: String(row.body),
    status: row.status as OpsMessageStatus,
    eventId: row.event_id ? String(row.event_id) : null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    sentAt: row.sent_at instanceof Date ? row.sent_at.toISOString() : row.sent_at ? String(row.sent_at) : null,
  };
}

export function createOpsSql(url = process.env.PETCARE_POSTGRES_URL ?? 'postgres://petstore:petstore@localhost:5432/petstore'): Sql {
  if (!url) {
    throw new Error('PETCARE_POSTGRES_URL is required for Postgres-backed store operations');
  }
  return postgres(url, { max: 5, idle_timeout: 10, onnotice: () => {} });
}

export class PostgresOpsStore implements OpsStore {
  constructor(private readonly sql: Sql) {}

  async migrate(): Promise<void> {
    await this.sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`;

    await this.sql`
      CREATE TABLE IF NOT EXISTS ops_role_subscriptions (
        id UUID PRIMARY KEY,
        role TEXT NOT NULL CHECK (role IN ('owner', 'vet', 'clerk', 'delivery', 'pet_owner', 'pet_adopter')),
        display_name TEXT NOT NULL,
        phone TEXT,
        whatsapp_instance_id TEXT,
        whatsapp_chat_id TEXT UNIQUE,
        activation_code TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'stopped')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_seen_at TIMESTAMPTZ
      )
    `;
    await this.sql`CREATE INDEX IF NOT EXISTS idx_ops_role_status ON ops_role_subscriptions(role, status)`;

    await this.sql`
      CREATE TABLE IF NOT EXISTS ops_events (
        id UUID PRIMARY KEY,
        kind TEXT NOT NULL,
        actor_role TEXT,
        actor_name TEXT,
        severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
        amount_cents INTEGER NOT NULL DEFAULT 0,
        summary TEXT NOT NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `;
    await this.sql`CREATE INDEX IF NOT EXISTS idx_ops_events_kind_created ON ops_events(kind, created_at DESC)`;

    await this.sql`
      CREATE TABLE IF NOT EXISTS ops_role_messages (
        id UUID PRIMARY KEY,
        subscription_id UUID NOT NULL REFERENCES ops_role_subscriptions(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        whatsapp_instance_id TEXT,
        whatsapp_chat_id TEXT,
        routing_code TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'read')),
        event_id UUID REFERENCES ops_events(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        sent_at TIMESTAMPTZ
      )
    `;
    await this.sql`CREATE INDEX IF NOT EXISTS idx_ops_messages_chat_status ON ops_role_messages(whatsapp_chat_id, status, created_at DESC)`;
    await this.sql`CREATE INDEX IF NOT EXISTS idx_ops_messages_role_status ON ops_role_messages(role, status, created_at DESC)`;

    await this.sql`
      CREATE TABLE IF NOT EXISTS ops_rate_limits (
        scope TEXT NOT NULL,
        subject_key TEXT NOT NULL,
        window_start TIMESTAMPTZ NOT NULL,
        count INTEGER NOT NULL CHECK (count >= 0),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (scope, subject_key)
      )
    `;
    await this.sql`CREATE INDEX IF NOT EXISTS idx_ops_rate_limits_updated ON ops_rate_limits(updated_at DESC)`;
  }

  async createSubscription(input: {
    role: OpsRole;
    displayName: string;
    phone?: string;
    whatsappInstanceId?: string;
    whatsappChatId?: string;
    activationCode: string;
    status: 'active' | 'paused' | 'stopped';
  }): Promise<RoleSubscription> {
    const rows = await this.sql`
      INSERT INTO ops_role_subscriptions (
        id, role, display_name, phone, whatsapp_instance_id, whatsapp_chat_id, activation_code, status, created_at, updated_at
      )
      VALUES (
        gen_random_uuid(), ${input.role}, ${input.displayName}, ${normalizePhone(input.phone) ?? null},
        ${input.whatsappInstanceId ?? null}, ${input.whatsappChatId ?? null}, ${input.activationCode}, ${input.status},
        now(), now()
      )
      RETURNING *
    `;
    return toRoleSubscription(rows[0] as Record<string, unknown>);
  }

  async upsertChatSubscription(input: {
    role: OpsRole;
    displayName: string;
    phone?: string;
    whatsappInstanceId?: string;
    whatsappChatId: string;
    activationCode: string;
  }): Promise<RoleSubscription> {
    const rows = await this.sql`
      INSERT INTO ops_role_subscriptions (
        id, role, display_name, phone, whatsapp_instance_id, whatsapp_chat_id, activation_code, status, created_at, updated_at, last_seen_at
      )
      VALUES (
        gen_random_uuid(), ${input.role}, ${input.displayName}, ${normalizePhone(input.phone) ?? null},
        ${input.whatsappInstanceId ?? null}, ${input.whatsappChatId}, ${input.activationCode}, 'active',
        now(), now(), now()
      )
      ON CONFLICT (whatsapp_chat_id) DO UPDATE SET
        role = EXCLUDED.role,
        display_name = EXCLUDED.display_name,
        phone = COALESCE(EXCLUDED.phone, ops_role_subscriptions.phone),
        whatsapp_instance_id = COALESCE(EXCLUDED.whatsapp_instance_id, ops_role_subscriptions.whatsapp_instance_id),
        activation_code = EXCLUDED.activation_code,
        status = 'active',
        updated_at = now(),
        last_seen_at = now()
      RETURNING *
    `;
    return toRoleSubscription(rows[0] as Record<string, unknown>);
  }

  async claimCode(code: string, context: { chatId: string; instanceId: string } & RoleContext): Promise<RoleSubscription | null> {
    const rows = await this.sql`
      UPDATE ops_role_subscriptions SET
        whatsapp_chat_id = ${context.chatId},
        whatsapp_instance_id = ${context.instanceId},
        display_name = COALESCE(${context.displayName ?? null}, display_name),
        phone = COALESCE(${normalizePhone(context.phone) ?? null}, phone),
        status = 'active',
        updated_at = now(),
        last_seen_at = now()
      WHERE activation_code = ${code}
        AND status != 'stopped'
      RETURNING *
    `;
    return rows[0] ? toRoleSubscription(rows[0] as Record<string, unknown>) : null;
  }

  async findSubscriptionByChat(chatId: string): Promise<RoleSubscription | null> {
    const rows = await this.sql`
      SELECT * FROM ops_role_subscriptions
      WHERE whatsapp_chat_id = ${chatId}
      ORDER BY updated_at DESC
      LIMIT 1
    `;
    return rows[0] ? toRoleSubscription(rows[0] as Record<string, unknown>) : null;
  }

  async updateSubscriptionStatus(id: string, status: 'active' | 'paused' | 'stopped'): Promise<RoleSubscription> {
    const rows = await this.sql`
      UPDATE ops_role_subscriptions
      SET status = ${status}, updated_at = now()
      WHERE id = ${id}
      RETURNING *
    `;
    return toRoleSubscription(rows[0] as Record<string, unknown>);
  }

  async updateSubscriptionRole(id: string, role: OpsRole, activationCode: string): Promise<RoleSubscription> {
    const rows = await this.sql`
      UPDATE ops_role_subscriptions
      SET role = ${role}, activation_code = ${activationCode}, status = 'active', updated_at = now(), last_seen_at = now()
      WHERE id = ${id}
      RETURNING *
    `;
    return toRoleSubscription(rows[0] as Record<string, unknown>);
  }

  async listActiveSubscriptions(role?: OpsRole): Promise<RoleSubscription[]> {
    const rows = role
      ? await this.sql`SELECT * FROM ops_role_subscriptions WHERE status = 'active' AND role = ${role}`
      : await this.sql`SELECT * FROM ops_role_subscriptions WHERE status = 'active'`;
    return rows.map((row) => toRoleSubscription(row as Record<string, unknown>));
  }

  async createEvent(input: Omit<OpsEvent, 'id' | 'createdAt'>): Promise<OpsEvent> {
    const rows = await this.sql`
      INSERT INTO ops_events (id, kind, actor_role, actor_name, severity, amount_cents, summary, metadata, created_at)
      VALUES (
        gen_random_uuid(), ${input.kind}, ${input.actorRole ?? null}, ${input.actorName ?? null}, ${input.severity},
        ${input.amountCents}, ${input.summary}, ${this.sql.json(input.metadata as never)}, now()
      )
      RETURNING *
    `;
    return toOpsEvent(rows[0] as Record<string, unknown>);
  }

  async createRoleMessage(input: {
    subscription: RoleSubscription;
    routingCode: string;
    title: string;
    body: string;
    eventId?: string;
  }): Promise<OpsRoleMessage> {
    const rows = await this.sql`
      INSERT INTO ops_role_messages (
        id, subscription_id, role, whatsapp_instance_id, whatsapp_chat_id, routing_code, title, body, status, event_id, created_at
      )
      VALUES (
        gen_random_uuid(), ${input.subscription.id}, ${input.subscription.role}, ${input.subscription.whatsappInstanceId ?? null},
        ${input.subscription.whatsappChatId ?? null}, ${input.routingCode}, ${input.title}, ${input.body}, 'pending',
        ${input.eventId ?? null}, now()
      )
      RETURNING *
    `;
    return toOpsRoleMessage(rows[0] as Record<string, unknown>);
  }

  async listMessagesForChat(chatId: string, status?: OpsMessageStatus): Promise<OpsRoleMessage[]> {
    const rows = status
      ? await this.sql`
          SELECT * FROM ops_role_messages
          WHERE whatsapp_chat_id = ${chatId} AND status = ${status}
          ORDER BY created_at ASC
        `
      : await this.sql`
          SELECT * FROM ops_role_messages
          WHERE whatsapp_chat_id = ${chatId}
          ORDER BY created_at ASC
        `;
    return rows.map((row) => toOpsRoleMessage(row as Record<string, unknown>));
  }

  async markMessagesRead(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.sql`UPDATE ops_role_messages SET status = 'read' WHERE id IN ${this.sql(ids)}`;
  }

  async markMessagesSent(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.sql`UPDATE ops_role_messages SET status = 'sent', sent_at = now() WHERE id IN ${this.sql(ids)}`;
  }

  async listRecentEvents(limit: number): Promise<OpsEvent[]> {
    const rows = await this.sql`
      SELECT * FROM ops_events
      ORDER BY created_at DESC
      LIMIT ${limit}
    `;
    return rows.map((row) => toOpsEvent(row as Record<string, unknown>));
  }

  async listRecentMessages(limit: number): Promise<OpsRoleMessage[]> {
    const rows = await this.sql`
      SELECT * FROM ops_role_messages
      ORDER BY created_at DESC
      LIMIT ${limit}
    `;
    return rows.map((row) => toOpsRoleMessage(row as Record<string, unknown>));
  }

  async listSubscriptions(): Promise<RoleSubscription[]> {
    const rows = await this.sql`
      SELECT * FROM ops_role_subscriptions
      ORDER BY updated_at DESC
    `;
    return rows.map((row) => toRoleSubscription(row as Record<string, unknown>));
  }

  async ownerReport(): Promise<OwnerReport> {
    const [row] = await this.sql`
      SELECT
        COALESCE(SUM(CASE WHEN amount_cents > 0 THEN amount_cents ELSE 0 END), 0)::int AS revenue_cents,
        COALESCE(SUM(CASE WHEN amount_cents < 0 THEN amount_cents ELSE 0 END), 0)::int AS expense_cents,
        COALESCE(SUM(amount_cents), 0)::int AS net_cents,
        COUNT(*)::int AS event_count,
        COALESCE(SUM(CASE WHEN kind IN ('staff_late', 'delivery_late') THEN 1 ELSE 0 END), 0)::int AS late_staff_events,
        (SELECT COUNT(*)::int FROM ops_role_messages WHERE status = 'pending') AS open_messages
      FROM ops_events
    `;
    return {
      revenueCents: Number(row?.revenue_cents ?? 0),
      expenseCents: Number(row?.expense_cents ?? 0),
      netCents: Number(row?.net_cents ?? 0),
      eventCount: Number(row?.event_count ?? 0),
      lateStaffEvents: Number(row?.late_staff_events ?? 0),
      openMessages: Number(row?.open_messages ?? 0),
      generatedAt: nowIso(),
    };
  }

  async hitRateLimit(input: { scope: string; key: string; windowMs: number; maxRequests: number }): Promise<OpsRateLimitHit> {
    const now = Date.now();
    const windowStart = new Date(Math.floor(now / input.windowMs) * input.windowMs);
    const [row] = await this.sql`
      INSERT INTO ops_rate_limits (scope, subject_key, window_start, count, updated_at)
      VALUES (${input.scope}, ${input.key}, ${windowStart.toISOString()}, 1, now())
      ON CONFLICT (scope, subject_key) DO UPDATE SET
        window_start = CASE
          WHEN ops_rate_limits.window_start < EXCLUDED.window_start THEN EXCLUDED.window_start
          ELSE ops_rate_limits.window_start
        END,
        count = CASE
          WHEN ops_rate_limits.window_start < EXCLUDED.window_start THEN 1
          ELSE ops_rate_limits.count + 1
        END,
        updated_at = now()
      RETURNING window_start, count
    `;
    const persistedWindowStart = row?.window_start instanceof Date ? row.window_start.getTime() : new Date(String(row?.window_start)).getTime();
    const count = Number(row?.count ?? 0);
    const resetAtMs = persistedWindowStart + input.windowMs;
    return {
      allowed: count <= input.maxRequests,
      remaining: Math.max(0, input.maxRequests - count),
      resetAt: new Date(resetAtMs).toISOString(),
      retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
    };
  }

  async close(): Promise<void> {
    await this.sql.end({ timeout: 5 });
  }
}

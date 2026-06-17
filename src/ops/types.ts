export const OPS_ROLES = ['owner', 'vet', 'clerk', 'delivery', 'pet_owner', 'pet_adopter'] as const;
export type OpsRole = (typeof OPS_ROLES)[number];

export const OPS_ROLE_STATUSES = ['active', 'paused', 'stopped'] as const;
export type OpsRoleStatus = (typeof OPS_ROLE_STATUSES)[number];

export const OPS_MESSAGE_STATUSES = ['pending', 'sent', 'read'] as const;
export type OpsMessageStatus = (typeof OPS_MESSAGE_STATUSES)[number];

export interface RoleSubscription {
  id: string;
  role: OpsRole;
  displayName: string;
  phone?: string | null;
  whatsappInstanceId?: string | null;
  whatsappChatId?: string | null;
  activationCode: string;
  status: OpsRoleStatus;
  createdAt: string;
  updatedAt: string;
  lastSeenAt?: string | null;
}

export interface OpsEvent {
  id: string;
  kind: string;
  actorRole?: OpsRole | null;
  actorName?: string | null;
  severity: 'info' | 'warning' | 'critical';
  amountCents: number;
  summary: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface OpsRoleMessage {
  id: string;
  subscriptionId: string;
  role: OpsRole;
  whatsappInstanceId: string | null;
  whatsappChatId: string | null;
  routingCode: string;
  title: string;
  body: string;
  status: OpsMessageStatus;
  eventId?: string | null;
  createdAt: string;
  sentAt?: string | null;
}

export interface OwnerReport {
  revenueCents: number;
  expenseCents: number;
  netCents: number;
  eventCount: number;
  lateStaffEvents: number;
  openMessages: number;
  generatedAt: string;
}

export interface RoleContext {
  chatId?: string | undefined;
  instanceId?: string | undefined;
  displayName?: string | undefined;
  phone?: string | undefined;
  messageId?: string | undefined;
}

export interface OpsTickResult {
  tickId: string;
  events: OpsEvent[];
  messages: OpsRoleMessage[];
}

export interface OpsSnapshot {
  report: OwnerReport;
  events: OpsEvent[];
  messages: OpsRoleMessage[];
  subscriptions: RoleSubscription[];
  generatedAt: string;
}

export interface OpsRateLimitHit {
  allowed: boolean;
  remaining: number;
  resetAt: string;
  retryAfterSeconds: number;
}

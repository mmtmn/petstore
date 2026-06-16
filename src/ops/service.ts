import { randomUUID } from 'node:crypto';
import { formatCents } from '../config';
import { parseOpsRole, roleLabel, rolePrefix } from './roles';
import type { OpsEvent, OpsRole, OpsRoleMessage, OpsTickResult, OwnerReport, RoleContext, RoleSubscription } from './types';

export interface OpsStore {
  migrate(): Promise<void>;
  createSubscription(input: {
    role: OpsRole;
    displayName: string;
    phone?: string;
    whatsappInstanceId?: string;
    whatsappChatId?: string;
    activationCode: string;
    status: 'active' | 'paused' | 'stopped';
  }): Promise<RoleSubscription>;
  upsertChatSubscription(input: {
    role: OpsRole;
    displayName: string;
    phone?: string;
    whatsappInstanceId?: string;
    whatsappChatId: string;
    activationCode: string;
  }): Promise<RoleSubscription>;
  claimCode(code: string, context: Required<Pick<RoleContext, 'chatId' | 'instanceId'>> & RoleContext): Promise<RoleSubscription | null>;
  findSubscriptionByChat(chatId: string): Promise<RoleSubscription | null>;
  updateSubscriptionStatus(id: string, status: 'active' | 'paused' | 'stopped'): Promise<RoleSubscription>;
  updateSubscriptionRole(id: string, role: OpsRole, activationCode: string): Promise<RoleSubscription>;
  listActiveSubscriptions(role?: OpsRole): Promise<RoleSubscription[]>;
  createEvent(input: Omit<OpsEvent, 'id' | 'createdAt'>): Promise<OpsEvent>;
  createRoleMessage(input: {
    subscription: RoleSubscription;
    routingCode: string;
    title: string;
    body: string;
    eventId?: string;
  }): Promise<OpsRoleMessage>;
  listMessagesForChat(chatId: string, status?: 'pending' | 'sent' | 'read'): Promise<OpsRoleMessage[]>;
  markMessagesRead(ids: string[]): Promise<void>;
  markMessagesSent(ids: string[]): Promise<void>;
  listRecentEvents(limit: number): Promise<OpsEvent[]>;
  listRecentMessages(limit: number): Promise<OpsRoleMessage[]>;
  listSubscriptions(): Promise<RoleSubscription[]>;
  ownerReport(): Promise<OwnerReport>;
  close(): Promise<void>;
}

const SCENARIOS: Array<{
  kind: string;
  role: OpsRole;
  severity: OpsEvent['severity'];
  amountCents: number;
  title: string;
  body: string;
  summary: string;
}> = [
  {
    kind: 'owner_report',
    role: 'owner',
    severity: 'info',
    amountCents: 0,
    title: 'Resumo automatico da loja',
    body: 'Relatorio operacional pronto: vendas, despesas, caixa, atrasos e negociacoes de entrega foram consolidados.',
    summary: 'Owner recebeu relatorio operacional automatico.',
  },
  {
    kind: 'sale',
    role: 'clerk',
    severity: 'info',
    amountCents: 18990,
    title: 'Caixa registrou venda',
    body: 'Venda de racao sensivel 10kg registrada no caixa. Atualize o estoque e confirme reposicao se necessario.',
    summary: 'Venda registrada no caixa.',
  },
  {
    kind: 'inventory_update',
    role: 'clerk',
    severity: 'warning',
    amountCents: 0,
    title: 'Estoque baixo',
    body: 'Areia biodegradavel esta abaixo do ponto de reposicao. Atualize o inventario e avise o owner se o fornecedor atrasar.',
    summary: 'Estoque baixo de item de pet shop.',
  },
  {
    kind: 'vet_care',
    role: 'vet',
    severity: 'warning',
    amountCents: -6500,
    title: 'Pet em cuidado veterinario',
    body: 'Cachorro com vomito recorrente precisa de avaliacao, medicacao e retorno com o tutor. Nao diagnosticar sem exame.',
    summary: 'Vet recebeu caso clinico prioritario.',
  },
  {
    kind: 'vet_surgery',
    role: 'vet',
    severity: 'critical',
    amountCents: -42000,
    title: 'Cirurgia agendada',
    body: 'Gato resgatado precisa de procedimento. Confirme sala, materiais, jejum e reuniao com o cliente responsavel.',
    summary: 'Cirurgia veterinaria exigiu preparacao.',
  },
  {
    kind: 'staff_late',
    role: 'owner',
    severity: 'warning',
    amountCents: 0,
    title: 'Atraso de funcionario',
    body: 'Um funcionario registrou atraso. Se reincidir, avalie advertencia, ajuste de escala ou desligamento.',
    summary: 'Atraso de funcionario registrado.',
  },
  {
    kind: 'delivery_negotiation',
    role: 'delivery',
    severity: 'info',
    amountCents: -12000,
    title: 'Entrega negociada',
    body: 'Fornecedor negociou preco de entrega de medicamentos e itens de loja. Confirme horario de chegada e condicao dos itens.',
    summary: 'Entrega e preco negociados com owner.',
  },
  {
    kind: 'delivery_late',
    role: 'owner',
    severity: 'warning',
    amountCents: 0,
    title: 'Entrega atrasada',
    body: 'Entrega de medicamentos atrasou. Acione o fornecedor e registre impacto no estoque e nos atendimentos.',
    summary: 'Entrega atrasada registrada.',
  },
  {
    kind: 'pet_owner_sick_pet',
    role: 'pet_owner',
    severity: 'warning',
    amountCents: -15000,
    title: 'Pet precisa de consulta',
    body: 'Seu pet apresentou sintomas. Agende consulta com o veterinario e reserve orcamento para atendimento.',
    summary: 'Tutor precisa agendar consulta.',
  },
  {
    kind: 'pet_owner_needs_items',
    role: 'pet_owner',
    severity: 'info',
    amountCents: -8990,
    title: 'Itens acabando',
    body: 'Racao, areia ou brinquedos estao acabando. Fale com o atendente para comprar antes de faltar.',
    summary: 'Tutor precisa comprar itens.',
  },
  {
    kind: 'adopter_screening',
    role: 'pet_adopter',
    severity: 'info',
    amountCents: 0,
    title: 'Triagem de adocao',
    body: 'Para seguir com adocao, confirme quantidade de pets em casa, cuidados anteriores e avaliacao do veterinario.',
    summary: 'Adotante recebeu triagem de adocao.',
  },
  {
    kind: 'adopter_rejected',
    role: 'pet_adopter',
    severity: 'warning',
    amountCents: 0,
    title: 'Adocao precisa de revisao',
    body: 'A triagem detectou muitos pets ou cuidado anterior insuficiente. Regularize antes de nova tentativa.',
    summary: 'Adocao precisa de revisao.',
  },
];

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function generateActivationCode(role: OpsRole): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `${rolePrefix(role)}-${suffix}`;
}

function contextFromEnv(env: NodeJS.ProcessEnv = process.env): RoleContext {
  return {
    chatId: env.OMNI_CHAT ?? env.GENIE_OMNI_CHAT_ID,
    instanceId: env.OMNI_INSTANCE,
    displayName: env.OMNI_SENDER_NAME ?? env.OMNI_SENDER,
    phone: env.OMNI_SENDER,
  };
}

export class OpsService {
  constructor(private readonly store: OpsStore) {}

  async close(): Promise<void> {
    await this.store.close();
  }

  async migrate(): Promise<void> {
    await this.store.migrate();
  }

  async createCode(roleInput: string, displayName: string, phone?: string): Promise<RoleSubscription> {
    const role = parseOpsRole(roleInput);
    return this.store.createSubscription({
      role,
      displayName,
      ...(phone !== undefined && { phone }),
      activationCode: generateActivationCode(role),
      status: 'paused',
    });
  }

  async startRole(roleInput: string, context: RoleContext = contextFromEnv()): Promise<RoleSubscription> {
    const role = parseOpsRole(roleInput);
    const chatId = context.chatId;
    const displayName = context.displayName?.trim() || roleLabel(role);
    if (!chatId) {
      return this.store.createSubscription({
        role,
        displayName,
        ...(context.phone !== undefined && { phone: context.phone }),
        activationCode: generateActivationCode(role),
        status: 'paused',
      });
    }
    return this.store.upsertChatSubscription({
      role,
      displayName,
      ...(context.phone !== undefined && { phone: context.phone }),
      ...(context.instanceId !== undefined && { whatsappInstanceId: context.instanceId }),
      whatsappChatId: chatId,
      activationCode: generateActivationCode(role),
    });
  }

  async claimCode(code: string, context: RoleContext = contextFromEnv()): Promise<RoleSubscription> {
    if (!context.chatId || !context.instanceId) throw new Error('WhatsApp chat and instance are required to claim a code');
    const chatId = context.chatId;
    const instanceId = context.instanceId;
    const subscription = await this.store.claimCode(normalizeCode(code), {
      chatId,
      instanceId,
      ...(context.displayName !== undefined && { displayName: context.displayName }),
      ...(context.phone !== undefined && { phone: context.phone }),
    });
    if (!subscription) throw new Error(`Code ${code} not found or already stopped`);
    return subscription;
  }

  async stopRole(context: RoleContext = contextFromEnv()): Promise<RoleSubscription> {
    if (!context.chatId) throw new Error('WhatsApp chat is required to stop a role');
    const subscription = await this.store.findSubscriptionByChat(context.chatId);
    if (!subscription) throw new Error('No active role found for this WhatsApp chat');
    return this.store.updateSubscriptionStatus(subscription.id, 'stopped');
  }

  async changeRole(roleInput: string, context: RoleContext = contextFromEnv()): Promise<RoleSubscription> {
    if (!context.chatId) throw new Error('WhatsApp chat is required to change roles');
    const role = parseOpsRole(roleInput);
    const subscription = await this.store.findSubscriptionByChat(context.chatId);
    if (!subscription) return this.startRole(role, context);
    return this.store.updateSubscriptionRole(subscription.id, role, generateActivationCode(role));
  }

  async roleStatus(context: RoleContext = contextFromEnv()): Promise<RoleSubscription | null> {
    if (!context.chatId) return null;
    return this.store.findSubscriptionByChat(context.chatId);
  }

  async inbox(context: RoleContext = contextFromEnv(), markRead = false): Promise<OpsRoleMessage[]> {
    if (!context.chatId) throw new Error('WhatsApp chat is required to read role inbox');
    const messages = await this.store.listMessagesForChat(context.chatId, 'pending');
    if (markRead && messages.length > 0) {
      await this.store.markMessagesRead(messages.map((message) => message.id));
      return messages.map((message) => ({ ...message, status: 'read' }));
    }
    return messages;
  }

  async markMessagesSent(ids: string[]): Promise<void> {
    await this.store.markMessagesSent(ids);
  }

  async ownerReport(): Promise<OwnerReport> {
    return this.store.ownerReport();
  }

  async recentEvents(limit = 20): Promise<OpsEvent[]> {
    return this.store.listRecentEvents(Math.max(1, Math.min(limit, 100)));
  }

  async recentMessages(limit = 20): Promise<OpsRoleMessage[]> {
    return this.store.listRecentMessages(Math.max(1, Math.min(limit, 100)));
  }

  async subscriptions(): Promise<RoleSubscription[]> {
    return this.store.listSubscriptions();
  }

  async runTick(): Promise<OpsTickResult> {
    const tickId = randomUUID();
    const selected = [pick(SCENARIOS), pick(SCENARIOS), pick(SCENARIOS)];
    const events: OpsEvent[] = [];
    const messages: OpsRoleMessage[] = [];

    for (const scenario of selected) {
      const event = await this.store.createEvent({
        kind: scenario.kind,
        actorRole: scenario.role,
        actorName: roleLabel(scenario.role),
        severity: scenario.severity,
        amountCents: scenario.amountCents,
        summary: scenario.summary,
        metadata: { tickId, amount: formatCents(Math.abs(scenario.amountCents)) },
      });
      events.push(event);

      const subscriptions = await this.store.listActiveSubscriptions(scenario.role);
      for (const subscription of subscriptions) {
        messages.push(
          await this.store.createRoleMessage({
            subscription,
            routingCode: subscription.activationCode,
            title: scenario.title,
            body: `[${subscription.activationCode}] ${scenario.body}`,
            eventId: event.id,
          }),
        );
      }
    }

    const owners = await this.store.listActiveSubscriptions('owner');
    const report = await this.store.ownerReport();
    for (const owner of owners) {
      messages.push(
        await this.store.createRoleMessage({
          subscription: owner,
          routingCode: owner.activationCode,
          title: 'Relatorio financeiro automatico',
          body: `[${owner.activationCode}] Receita ${formatCents(report.revenueCents)}, despesas ${formatCents(
            Math.abs(report.expenseCents),
          )}, resultado ${formatCents(report.netCents)}. Eventos: ${report.eventCount}. Atrasos: ${report.lateStaffEvents}.`,
        }),
      );
    }

    return { tickId, events, messages };
  }
}

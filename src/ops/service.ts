import { randomUUID } from 'node:crypto';
import { formatCents } from '../config';
import { parseOpsRole, roleLabel, rolePrefix } from './roles';
import { type OpsEvent, type OpsRole, type OpsRoleMessage, type OpsTickResult, type OwnerReport, type RoleContext, type RoleSubscription } from './types';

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
    amountCents: 26990,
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
    amountCents: 18500,
    title: 'Pet em cuidado veterinario',
    body: 'Cachorro com vomito recorrente precisa de avaliacao, medicacao e retorno com o tutor. Receita prevista ja considera custo de insumos.',
    summary: 'Atendimento veterinario prioritario gerou receita liquida.',
  },
  {
    kind: 'vet_surgery',
    role: 'vet',
    severity: 'critical',
    amountCents: 38000,
    title: 'Cirurgia agendada',
    body: 'Gato resgatado precisa de procedimento. Confirme sala, materiais, jejum, margem de seguranca e reuniao com o cliente responsavel.',
    summary: 'Cirurgia veterinaria agendada com receita liquida prevista.',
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
    amountCents: -6000,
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
    amountCents: 15000,
    title: 'Pet precisa de consulta',
    body: 'Seu pet apresentou sintomas. Agende consulta com o veterinario e reserve orcamento para atendimento.',
    summary: 'Tutor precisa agendar consulta que gera receita clinica.',
  },
  {
    kind: 'pet_owner_needs_items',
    role: 'pet_owner',
    severity: 'info',
    amountCents: 8990,
    title: 'Itens acabando',
    body: 'Racao, areia ou brinquedos estao acabando. Fale com o atendente para comprar antes de faltar.',
    summary: 'Tutor precisa comprar itens de loja.',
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

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function findActivationCode(message: string): string | null {
  return message.toUpperCase().match(/\b(?:OWN|VET|CLK|DLV|TUT|ADT)-[A-Z0-9]{6}\b/)?.[0] ?? null;
}

function detectRole(message: string): OpsRole | null {
  for (const token of ['owner', 'dono', 'proprietario']) if (message.includes(token)) return 'owner';
  for (const token of ['vet', 'veterinario', 'veterinaria']) if (message.includes(token)) return 'vet';
  for (const token of ['clerk', 'caixa', 'atendente', 'balconista']) if (message.includes(token)) return 'clerk';
  for (const token of ['delivery', 'entrega', 'fornecedor']) if (message.includes(token)) return 'delivery';
  for (const token of ['pet_owner', 'tutor', 'cliente']) if (message.includes(token)) return 'pet_owner';
  for (const token of ['pet_adopter', 'adotante', 'adotar']) if (message.includes(token)) return 'pet_adopter';
  return null;
}

function roleOptionsText(): string {
  return 'owner, vet, clerk, delivery, tutor ou adotante';
}

function formatRoleIntro(subscription: RoleSubscription, verb = 'ativado'): string {
  return [
    `Pronto. Este WhatsApp foi ${verb} como ${roleLabel(subscription.role)}.`,
    `Codigo de roteamento: ${subscription.activationCode}.`,
    'Comandos uteis: "status", "inbox", "relatorio" se voce for owner, "simular agora", "trocar para vet" ou "sair".',
    'Voce tambem pode mandar perguntas normais sobre produtos, adocao ou veterinaria; quando nao for comando da simulacao, eu sigo como concierge da loja.',
  ].join('\n');
}

function formatHelpReply(): string {
  return [
    'Esta conversa controla a simulacao da PetCare e tambem funciona como atendimento da loja.',
    `Para entrar na simulacao, envie "quero ser owner", "quero ser vet", "quero ser clerk", "quero ser delivery", "quero ser tutor" ou "quero ser adotante". Papeis: ${roleOptionsText()}.`,
    'Depois use "status" para ver seu papel, "inbox" para ler tarefas, "simular agora" para gerar eventos, "relatorio financeiro" para ver a loja, "trocar para ..." para mudar e "sair" para parar.',
    'Fora desses comandos, pode conversar normalmente: estoque, reserva de produtos, triagem veterinaria, consultas e adocao.',
  ].join('\n');
}

function formatStatusReply(subscription: RoleSubscription | null): string {
  if (!subscription) {
    return [
      'Este WhatsApp ainda nao tem papel ativo na simulacao.',
      'Envie "quero ser owner", "quero ser vet", "quero ser clerk", "quero ser delivery", "quero ser tutor" ou "quero ser adotante".',
      'Se preferir, pode simplesmente fazer uma pergunta normal sobre a loja.',
    ].join('\n');
  }
  return [
    `Papel atual: ${roleLabel(subscription.role)}.`,
    `Status: ${subscription.status}. Codigo: ${subscription.activationCode}.`,
    'Use "inbox" para ver pendencias desse papel, "trocar para ..." para mudar ou "sair" para encerrar a assinatura.',
  ].join('\n');
}

function formatInboxReply(messages: OpsRoleMessage[]): string {
  if (messages.length === 0) {
    return 'Nao ha mensagens pendentes para este papel agora. Voce pode enviar "simular agora" para avancar a loja ou fazer uma pergunta normal ao concierge.';
  }
  const visible = messages.slice(0, 6).map((item) => `${item.title}: ${item.body}`).join('\n\n');
  if (messages.length <= 6) return visible;
  return `${visible}\n\nMostrei 6 de ${messages.length} pendencias e marquei o lote como lido. Envie "inbox" de novo para ver novas pendencias.`;
}

function formatReportReply(report: OwnerReport): string {
  const cashStatus =
    report.netCents >= 0
      ? 'operacao positiva'
      : 'operacao negativa no historico atual; avalie precos, custos e ajustes de capital';
  return [
    `Relatorio financeiro: receita ${formatCents(report.revenueCents)}, despesas ${formatCents(Math.abs(report.expenseCents))}, resultado ${formatCents(
      report.netCents,
    )}.`,
    `Eventos: ${report.eventCount}. Atrasos: ${report.lateStaffEvents}. Mensagens abertas: ${report.openMessages}.`,
    `Leitura: ${cashStatus}.`,
  ].join('\n');
}

export interface OpsMessageReply {
  handled: boolean;
  action: 'claim_code' | 'start_role' | 'change_role' | 'stop_role' | 'status' | 'inbox' | 'report' | 'tick' | 'help' | 'unknown';
  reply: string;
  subscription?: RoleSubscription | null;
  messages?: OpsRoleMessage[];
  report?: OwnerReport;
  tick?: OpsTickResult;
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

  async recordLedgerAdjustment(amountCents: number, summary = 'Ajuste operacional do owner'): Promise<OpsEvent> {
    if (!Number.isInteger(amountCents) || amountCents === 0) {
      throw new Error('Ledger adjustment amount must be a non-zero integer in cents');
    }
    return this.store.createEvent({
      kind: 'ledger_adjustment',
      actorRole: 'owner',
      actorName: roleLabel('owner'),
      severity: amountCents > 0 ? 'info' : 'warning',
      amountCents,
      summary,
      metadata: {
        source: 'manual_owner_adjustment',
        amount: formatCents(Math.abs(amountCents)),
      },
    });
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

  async handleInboundMessage(message: string, context: RoleContext = contextFromEnv()): Promise<OpsMessageReply> {
    const normalized = normalizeText(message);
    const code = findActivationCode(message);

    if (code) {
      const subscription = await this.claimCode(code, context);
      return {
        handled: true,
        action: 'claim_code',
        subscription,
        reply: formatRoleIntro(subscription, 'ativado'),
      };
    }

    if (/\b(ajuda|help|comandos|papeis|roles)\b/.test(normalized)) {
      return {
        handled: true,
        action: 'help',
        reply: formatHelpReply(),
      };
    }

    if (/\b(sair|parar|stop|cancelar|desativar)\b/.test(normalized)) {
      const current = await this.roleStatus(context);
      if (!current) {
        return {
          handled: true,
          action: 'stop_role',
          subscription: null,
          reply: `Este WhatsApp ainda nao tem papel ativo para desativar. Envie "quero ser owner" ou outro papel (${roleOptionsText()}) para entrar na simulacao.`,
        };
      }
      const subscription = await this.stopRole(context);
      return {
        handled: true,
        action: 'stop_role',
        subscription,
        reply: `Papel ${roleLabel(subscription.role)} desativado para este WhatsApp. Envie "quero ser owner" ou outro papel quando quiser voltar.`,
      };
    }

    const role = detectRole(normalized);
    if (role && /\b(trocar|mudar|virar|change|switch)\b/.test(normalized)) {
      const subscription = await this.changeRole(role, context);
      return {
        handled: true,
        action: 'change_role',
        subscription,
        reply: formatRoleIntro(subscription, 'alterado'),
      };
    }

    if (role && /\b(quero|ser|entrar|participar|ativar|assumir|sou|start)\b/.test(normalized)) {
      const subscription = await this.startRole(role, context);
      return {
        handled: true,
        action: 'start_role',
        subscription,
        reply: formatRoleIntro(subscription),
      };
    }

    if (/\b(status|meu papel|papel atual)\b/.test(normalized)) {
      const subscription = await this.roleStatus(context);
      return {
        handled: true,
        action: 'status',
        subscription,
        reply: formatStatusReply(subscription),
      };
    }

    if (/\b(inbox|pendencias|mensagens|updates|atualizacoes|tarefas|o que preciso|o que eu preciso)\b/.test(normalized)) {
      const messages = await this.inbox(context, true);
      return {
        handled: true,
        action: 'inbox',
        messages,
        reply: formatInboxReply(messages),
      };
    }

    if (/\b(relatorio|financeiro|financas|contabilidade|accounting|report)\b/.test(normalized)) {
      const report = await this.ownerReport();
      return {
        handled: true,
        action: 'report',
        report,
        reply: formatReportReply(report),
      };
    }

    if (/\b(simular|rodar simulacao|tick)\b/.test(normalized)) {
      const tick = await this.runTick();
      return {
        handled: true,
        action: 'tick',
        tick,
        reply: `Simulacao rodada. Eventos: ${tick.events.length}. Mensagens geradas: ${tick.messages.length}. Envie "inbox" para ver mensagens do seu papel.`,
      };
    }

    return {
      handled: false,
      action: 'unknown',
      reply: 'Nao identifiquei um comando da simulacao. Envie "ajuda" para ver os comandos ou faca uma pergunta normal sobre pet shop, adocao ou veterinaria.',
    };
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

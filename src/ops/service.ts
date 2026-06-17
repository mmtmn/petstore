import { formatCents } from '../config';
import { parseOpsRole, roleLabel, rolePrefix } from './roles';
import { type OpsEvent, type OpsRole, type OpsRoleMessage, type OpsSnapshot, type OpsTickResult, type OwnerReport, type RoleContext, type RoleSubscription } from './types';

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

const DEFAULT_SIM_SEED = process.env.PETCARE_SIM_SEED ?? 'petcare-deterministic-v1';

interface OpsScenarioMessage {
  role: OpsRole;
  title: string;
  body: string;
}

interface OpsScenario {
  kind: string;
  group: 'retail_inventory' | 'clinic' | 'adoption' | 'delivery_ops';
  actorRole: OpsRole;
  severity: OpsEvent['severity'];
  amountCents: number;
  summary: string;
  metadata: Record<string, string | number>;
  messages: OpsScenarioMessage[];
}

const SCENARIO_GROUPS: OpsScenario[][] = [
  [
    {
      kind: 'retail_sale',
      group: 'retail_inventory',
      actorRole: 'clerk',
      severity: 'info',
      amountCents: 26990,
      summary: 'Venda de racao sensivel registrada e estoque impactado.',
      metadata: { product: 'Racao caes adultos sensiveis 10kg', stockDelta: -1 },
      messages: [
        {
          role: 'pet_owner',
          title: 'Compra de item essencial',
          body: 'Seu estoque domestico de racao esta baixo. O caixa separou racao sensivel 10kg e confirmou retirada.',
        },
        {
          role: 'clerk',
          title: 'Caixa registrou venda',
          body: 'Venda de racao sensivel 10kg registrada. Baixe 1 unidade do estoque e confira se precisa reposicao.',
        },
        {
          role: 'owner',
          title: 'Receita de loja',
          body: 'Venda de racao sensivel entrou no caixa. Acompanhe margem e reposicao de estoque.',
        },
      ],
    },
    {
      kind: 'inventory_reorder',
      group: 'retail_inventory',
      actorRole: 'clerk',
      severity: 'warning',
      amountCents: -18000,
      summary: 'Reposicao de areia biodegradavel solicitada ao transporte.',
      metadata: { product: 'Areia sanitaria biodegradavel 4kg', stockDelta: 12 },
      messages: [
        {
          role: 'clerk',
          title: 'Estoque baixo',
          body: 'Areia biodegradavel esta abaixo do ponto de reposicao. Abra reposicao e confira prateleira.',
        },
        {
          role: 'delivery',
          title: 'Coleta de fornecedor',
          body: 'Buscar 12 unidades de areia biodegradavel no fornecedor e confirmar ETA com a loja.',
        },
        {
          role: 'owner',
          title: 'Compra de estoque',
          body: 'Reposicao de areia autorizada. Custo previsto registrado no fluxo de caixa.',
        },
        {
          role: 'pet_owner',
          title: 'Reposicao em andamento',
          body: 'Areia biodegradavel esta em reposicao. Se precisar hoje, fale com o caixa para reservar.',
        },
      ],
    },
    {
      kind: 'inventory_shrinkage',
      group: 'retail_inventory',
      actorRole: 'clerk',
      severity: 'warning',
      amountCents: -7000,
      summary: 'Divergencia pequena de estoque encontrada no fechamento.',
      metadata: { product: 'Combo antipulgas caes e gatos ate 10kg', stockDelta: -1 },
      messages: [
        {
          role: 'clerk',
          title: 'Divergencia de inventario',
          body: 'Fechamento encontrou 1 combo antipulgas divergente. Revise venda, reserva ou perda operacional.',
        },
        {
          role: 'owner',
          title: 'Perda de estoque',
          body: 'Divergencia de inventario registrada como perda pequena. Avalie processo de caixa e prateleira.',
        },
        {
          role: 'delivery',
          title: 'Conferencia de recebimento',
          body: 'Na proxima entrega, confira caixas de antipulgas com o clerk antes de assinar recebimento.',
        },
        {
          role: 'pet_owner',
          title: 'Item com estoque limitado',
          body: 'Combo antipulgas esta com estoque em conferencia. Confirme disponibilidade antes de sair de casa.',
        },
      ],
    },
  ],
  [
    {
      kind: 'vet_consult',
      group: 'clinic',
      actorRole: 'vet',
      severity: 'warning',
      amountCents: 18500,
      summary: 'Consulta veterinaria prioritaria gerou receita liquida.',
      metadata: { patient: 'Cachorro com vomito recorrente', margin: 0.42 },
      messages: [
        {
          role: 'pet_owner',
          title: 'Consulta veterinaria',
          body: 'Seu pet apresentou sintomas. Agende avaliacao, leve historico e nao medique sem orientacao.',
        },
        {
          role: 'vet',
          title: 'Caso clinico prioritario',
          body: 'Cachorro com vomito recorrente precisa de avaliacao, medicacao e retorno com o tutor.',
        },
        {
          role: 'owner',
          title: 'Receita clinica',
          body: 'Consulta prioritaria entrou como receita liquida depois de insumos. Monitore agenda do vet.',
        },
      ],
    },
    {
      kind: 'vet_surgery',
      group: 'clinic',
      actorRole: 'vet',
      severity: 'critical',
      amountCents: 38000,
      summary: 'Cirurgia veterinaria agendada com receita liquida prevista.',
      metadata: { patient: 'Gato resgatado', margin: 0.35 },
      messages: [
        {
          role: 'vet',
          title: 'Cirurgia agendada',
          body: 'Gato resgatado precisa de procedimento. Confirme sala, materiais, jejum e reuniao com cliente.',
        },
        {
          role: 'delivery',
          title: 'Entrega de medicacao',
          body: 'Levar medicacao e materiais cirurgicos antes do horario do procedimento.',
        },
        {
          role: 'owner',
          title: 'Procedimento critico',
          body: 'Cirurgia entrou na agenda com margem positiva, mas depende de material e pontualidade.',
        },
        {
          role: 'pet_owner',
          title: 'Acompanhamento cirurgico',
          body: 'Cliente responsavel deve confirmar jejum, autorizacao e horario de retorno com a clinica.',
        },
      ],
    },
    {
      kind: 'medication_sale',
      group: 'clinic',
      actorRole: 'vet',
      severity: 'info',
      amountCents: 12990,
      summary: 'Medicacao prescrita e vendida apos retorno veterinario.',
      metadata: { product: 'Medicacao pos-consulta', stockDelta: -1 },
      messages: [
        {
          role: 'vet',
          title: 'Medicacao prescrita',
          body: 'Retorno concluido. Medicacao foi prescrita e orientacoes foram entregues ao tutor.',
        },
        {
          role: 'clerk',
          title: 'Venda de medicacao',
          body: 'Finalize a venda da medicacao prescrita e baixe 1 unidade do estoque clinico.',
        },
        {
          role: 'pet_owner',
          title: 'Retorno do pet',
          body: 'Pegue a medicacao no caixa e siga a posologia combinada com o veterinario.',
        },
      ],
    },
  ],
  [
    {
      kind: 'adopter_screening',
      group: 'adoption',
      actorRole: 'pet_adopter',
      severity: 'info',
      amountCents: 0,
      summary: 'Adotante entrou em triagem de cuidado e quantidade de pets.',
      metadata: { pet: 'Luna', petCount: 1 },
      messages: [
        {
          role: 'pet_adopter',
          title: 'Triagem de adocao',
          body: 'Confirme quantidade de pets em casa, rotina de cuidados e disponibilidade para avaliacao veterinaria.',
        },
        {
          role: 'vet',
          title: 'Avaliacao de adotante',
          body: 'Verifique se o perfil do adotante e compativel com o historico clinico do pet.',
        },
        {
          role: 'owner',
          title: 'Funil de adocao',
          body: 'Novo adotante em triagem. Acompanhe taxa de aprovacao e capacidade da equipe.',
        },
      ],
    },
    {
      kind: 'adoption_approved',
      group: 'adoption',
      actorRole: 'pet_adopter',
      severity: 'info',
      amountCents: 9000,
      summary: 'Adocao aprovada com taxa operacional para cobrir vacinas e triagem.',
      metadata: { pet: 'Mingau', fee: 9000 },
      messages: [
        {
          role: 'pet_adopter',
          title: 'Adocao aprovada',
          body: 'Perfil aprovado. Combine retirada, taxa operacional e orientacoes iniciais com a equipe.',
        },
        {
          role: 'vet',
          title: 'Liberacao veterinaria',
          body: 'Finalize checklist de vacina, vermifugo e orientacoes para o adotante aprovado.',
        },
        {
          role: 'clerk',
          title: 'Kit de saida',
          body: 'Monte kit inicial de racao, areia ou brinquedo conforme especie do pet adotado.',
        },
      ],
    },
    {
      kind: 'adopter_rejected',
      group: 'adoption',
      actorRole: 'pet_adopter',
      severity: 'warning',
      amountCents: 0,
      summary: 'Adocao pausada por excesso de pets ou cuidado anterior insuficiente.',
      metadata: { pet: 'Bento', petCount: 5 },
      messages: [
        {
          role: 'pet_adopter',
          title: 'Adocao precisa de revisao',
          body: 'A triagem detectou muitos pets ou cuidado anterior insuficiente. Regularize antes de nova tentativa.',
        },
        {
          role: 'vet',
          title: 'Risco de bem-estar',
          body: 'Registre criterio tecnico para pausar a adocao e recomende proximo passo ao candidato.',
        },
        {
          role: 'owner',
          title: 'Adocao pausada',
          body: 'Caso de adocao foi pausado. Mantenha decisao documentada para proteger o pet e a loja.',
        },
      ],
    },
  ],
  [
    {
      kind: 'delivery_negotiation',
      group: 'delivery_ops',
      actorRole: 'delivery',
      severity: 'info',
      amountCents: -6000,
      summary: 'Preco de entrega negociado com owner para manter margem.',
      metadata: { etaMinutes: 45, route: 'fornecedor-loja' },
      messages: [
        {
          role: 'delivery',
          title: 'Entrega negociada',
          body: 'Preco de rota aprovado. Confirme ETA e condicao dos itens antes de sair do fornecedor.',
        },
        {
          role: 'owner',
          title: 'Custo de transporte',
          body: 'Entrega negociada com custo controlado. Compare com margem dos itens recebidos.',
        },
        {
          role: 'clerk',
          title: 'Chegada de mercadoria',
          body: 'Prepare recebimento e conferencia quando o delivery avisar chegada.',
        },
      ],
    },
    {
      kind: 'delivery_late',
      group: 'delivery_ops',
      actorRole: 'delivery',
      severity: 'warning',
      amountCents: -2000,
      summary: 'Entrega atrasada gerou custo operacional pequeno.',
      metadata: { etaMinutes: 90, route: 'medicamentos-clinica' },
      messages: [
        {
          role: 'delivery',
          title: 'Entrega atrasada',
          body: 'Medicamentos atrasaram. Informe novo ETA e priorize itens clinicos primeiro.',
        },
        {
          role: 'owner',
          title: 'Atraso logistico',
          body: 'Entrega atrasada afetou estoque clinico. Avalie advertencia se houver reincidencia.',
        },
        {
          role: 'vet',
          title: 'Material atrasado',
          body: 'Medicamentos chegam com atraso. Ajuste agenda ou protocolo sem comprometer seguranca.',
        },
      ],
    },
    {
      kind: 'staff_schedule_risk',
      group: 'delivery_ops',
      actorRole: 'owner',
      severity: 'warning',
      amountCents: -4000,
      summary: 'Risco de escala exigiu ajuste de turno e custo extra.',
      metadata: { shift: 'tarde', extraHours: 2 },
      messages: [
        {
          role: 'owner',
          title: 'Risco de escala',
          body: 'Atraso de funcionario exige cobertura de turno. Decida advertencia, troca de escala ou contratacao.',
        },
        {
          role: 'clerk',
          title: 'Cobertura de caixa',
          body: 'Turno do caixa precisa de cobertura por 2 horas. Priorize atendimento e fechamento.',
        },
        {
          role: 'delivery',
          title: 'Ajuste de chegada',
          body: 'Combine chegada da entrega com o novo responsavel pelo recebimento no caixa.',
        },
      ],
    },
  ],
];

const DEMO_ROLES: Array<{ role: OpsRole; displayName: string }> = [
  { role: 'owner', displayName: 'Owner Demo' },
  { role: 'vet', displayName: 'Vet Demo' },
  { role: 'clerk', displayName: 'Clerk Demo' },
  { role: 'delivery', displayName: 'Delivery Demo' },
  { role: 'pet_owner', displayName: 'Tutor Demo' },
  { role: 'pet_adopter', displayName: 'Adotante Demo' },
];

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function pickDeterministic<T>(items: T[], seed: string, tickNumber: number, groupIndex: number): T {
  return items[stableHash(`${seed}:${tickNumber}:${groupIndex}`) % items.length]!;
}

function tickId(seed: string, tickNumber: number): string {
  return `tick-${tickNumber.toString().padStart(8, '0')}-${stableHash(`${seed}:${tickNumber}`).toString(16).padStart(8, '0')}`;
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
  action:
    | 'claim_code'
    | 'start_role'
    | 'change_role'
    | 'stop_role'
    | 'status'
    | 'inbox'
    | 'report'
    | 'tick'
    | 'help'
    | 'role_proxy'
    | 'unknown';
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
  constructor(
    private readonly store: OpsStore,
    private readonly seed = DEFAULT_SIM_SEED,
  ) {}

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

  async recordPlayerAction(input: {
    role: OpsRole;
    action: string;
    actorName?: string;
    message?: string;
    targetRole?: OpsRole;
  }): Promise<{ event: OpsEvent; messages: OpsRoleMessage[] }> {
    const cleanAction = input.action.trim() || 'acao do jogador';
    const event = await this.store.createEvent({
      kind: 'player_action',
      actorRole: input.role,
      actorName: input.actorName?.trim() || roleLabel(input.role),
      severity: 'info',
      amountCents: 0,
      summary: `${roleLabel(input.role)} executou: ${cleanAction}.`,
      metadata: {
        source: 'human_player',
        action: cleanAction,
        message: input.message?.trim() ?? '',
        ...(input.targetRole && { targetRole: input.targetRole }),
      },
    });

    const targetRoles = new Set<OpsRole>([input.role]);
    if (input.targetRole) targetRoles.add(input.targetRole);
    if (input.role !== 'owner') targetRoles.add('owner');

    const messages: OpsRoleMessage[] = [];
    for (const role of targetRoles) {
      const subscriptions = await this.store.listActiveSubscriptions(role);
      for (const subscription of subscriptions) {
        messages.push(
          await this.store.createRoleMessage({
            subscription,
            routingCode: subscription.activationCode,
            title: 'Acao de jogador',
            body: `[${subscription.activationCode}] ${roleLabel(input.role)}: ${cleanAction}${
              input.message ? `. Mensagem: ${input.message}` : ''
            }`,
            eventId: event.id,
          }),
        );
      }
    }

    return { event, messages };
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

  async ensureDemoRoles(instanceId = 'local-watch'): Promise<RoleSubscription[]> {
    const subscriptions: RoleSubscription[] = [];
    for (const item of DEMO_ROLES) {
      subscriptions.push(
        await this.startRole(item.role, {
          chatId: `${instanceId}:${item.role}`,
          instanceId,
          displayName: item.displayName,
        }),
      );
    }
    return subscriptions;
  }

  async snapshot(limit = 12): Promise<OpsSnapshot> {
    const safeLimit = Math.max(1, Math.min(limit, 50));
    const [report, events, messages, subscriptions] = await Promise.all([
      this.ownerReport(),
      this.recentEvents(safeLimit),
      this.recentMessages(safeLimit),
      this.subscriptions(),
    ]);
    return {
      report,
      events,
      messages,
      subscriptions,
      generatedAt: new Date().toISOString(),
    };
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
        reply: `[Assistente]\n${formatRoleIntro(subscription, 'ativado')}`,
      };
    }

    if (/\b(ajuda|help|comandos|papeis|roles)\b/.test(normalized)) {
      return {
        handled: true,
        action: 'help',
        reply: `[Assistente]\n${formatHelpReply()}`,
      };
    }

    if (/\b(sair|parar|stop|cancelar|desativar)\b/.test(normalized)) {
      const current = await this.roleStatus(context);
      if (!current) {
        return {
          handled: true,
          action: 'stop_role',
          subscription: null,
          reply: `[Assistente]\nEste WhatsApp ainda nao tem papel ativo para desativar. Envie "quero ser owner" ou outro papel (${roleOptionsText()}) para entrar na simulacao.`,
        };
      }
      const subscription = await this.stopRole(context);
      return {
        handled: true,
        action: 'stop_role',
        subscription,
        reply: `[Assistente]\nPapel ${roleLabel(subscription.role)} desativado para este WhatsApp. Envie "quero ser owner" ou outro papel quando quiser voltar.`,
      };
    }

    const role = detectRole(normalized);
    if (role && /\b(trocar|mudar|virar|change|switch)\b/.test(normalized)) {
      const subscription = await this.changeRole(role, context);
      return {
        handled: true,
        action: 'change_role',
        subscription,
        reply: `[Assistente]\n${formatRoleIntro(subscription, 'alterado')}`,
      };
    }

    if (role && /\b(quero|ser|entrar|participar|ativar|assumir|sou|start)\b/.test(normalized)) {
      const subscription = await this.startRole(role, context);
      return {
        handled: true,
        action: 'start_role',
        subscription,
        reply: `[Assistente]\n${formatRoleIntro(subscription)}`,
      };
    }

    if (/\b(falar com|chamar|perguntar para|acionar)\b/.test(normalized) && /\b(owner|dono|proprietario)\b/.test(normalized)) {
      const owners = await this.store.listActiveSubscriptions('owner');
      if (owners.length === 0) {
        return {
          handled: true,
          action: 'role_proxy',
          reply: '[Assistente]\nO owner nao esta disponivel agora. Posso registrar a demanda para o proximo horario ou ajudar com outro papel.',
        };
      }
      const action = await this.recordPlayerAction({
        role: 'owner',
        actorName: 'Owner',
        action: 'checagem de agenda e priorizacao operacional',
        message,
        targetRole: 'clerk',
      });
      return {
        handled: true,
        action: 'role_proxy',
        reply: `[Owner]\nEstou disponivel agora. Registrei uma acao deterministica para checar agenda, caixa e prioridade operacional. Evento ${action.event.id}.`,
      };
    }

    if (/\b(status|meu papel|papel atual)\b/.test(normalized)) {
      const subscription = await this.roleStatus(context);
      return {
        handled: true,
        action: 'status',
        subscription,
        reply: `[Assistente]\n${formatStatusReply(subscription)}`,
      };
    }

    if (/\b(inbox|pendencias|mensagens|updates|atualizacoes|tarefas|o que preciso|o que eu preciso)\b/.test(normalized)) {
      const messages = await this.inbox(context, true);
      return {
        handled: true,
        action: 'inbox',
        messages,
        reply: `[Assistente]\n${formatInboxReply(messages)}`,
      };
    }

    if (/\b(relatorio|financeiro|financas|contabilidade|accounting|report)\b/.test(normalized)) {
      const report = await this.ownerReport();
      return {
        handled: true,
        action: 'report',
        report,
        reply: `[Assistente]\n${formatReportReply(report)}`,
      };
    }

    if (/\b(simular|rodar simulacao|tick)\b/.test(normalized)) {
      const tick = await this.runTick();
      return {
        handled: true,
        action: 'tick',
        tick,
        reply: `[Assistente]\nSimulacao rodada de forma deterministica. Eventos: ${tick.events.length}. Mensagens geradas: ${tick.messages.length}. Envie "inbox" para ver mensagens do seu papel.`,
      };
    }

    return {
      handled: false,
      action: 'unknown',
      reply: 'Nao identifiquei um comando da simulacao. Envie "ajuda" para ver os comandos ou faca uma pergunta normal sobre pet shop, adocao ou veterinaria.',
    };
  }

  async runTick(): Promise<OpsTickResult> {
    const reportBefore = await this.store.ownerReport();
    const tickNumber = Math.floor(reportBefore.eventCount / SCENARIO_GROUPS.length);
    const id = tickId(this.seed, tickNumber);
    const selected = SCENARIO_GROUPS.map((group, groupIndex) => pickDeterministic(group, this.seed, tickNumber, groupIndex));
    const events: OpsEvent[] = [];
    const messages: OpsRoleMessage[] = [];

    for (const scenario of selected) {
      const event = await this.store.createEvent({
        kind: scenario.kind,
        actorRole: scenario.actorRole,
        actorName: roleLabel(scenario.actorRole),
        severity: scenario.severity,
        amountCents: scenario.amountCents,
        summary: scenario.summary,
        metadata: {
          tickId: id,
          tickNumber,
          seed: this.seed,
          group: scenario.group,
          amount: formatCents(Math.abs(scenario.amountCents)),
          ...scenario.metadata,
        },
      });
      events.push(event);

      for (const scenarioMessage of scenario.messages) {
        const subscriptions = await this.store.listActiveSubscriptions(scenarioMessage.role);
        for (const subscription of subscriptions) {
          messages.push(
            await this.store.createRoleMessage({
              subscription,
              routingCode: subscription.activationCode,
              title: scenarioMessage.title,
              body: `[${subscription.activationCode}] ${scenarioMessage.body}`,
              eventId: event.id,
            }),
          );
        }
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

    return { tickId: id, events, messages };
  }
}

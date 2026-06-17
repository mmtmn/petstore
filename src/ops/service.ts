import { formatCents } from '../config';
import { parseOpsRole, roleLabel, rolePrefix } from './roles';
import {
  type OpsEvent,
  type OpsRateLimitHit,
  type OpsRole,
  type OpsRoleMessage,
  type OpsSnapshot,
  type OpsTickResult,
  type OwnerReport,
  type RoleContext,
  type RoleSubscription,
} from './types';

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
  hitRateLimit(input: { scope: string; key: string; windowMs: number; maxRequests: number }): Promise<OpsRateLimitHit>;
  close(): Promise<void>;
}

const DEFAULT_SIM_SEED = process.env.PETCARE_SIM_SEED ?? 'petcare-deterministic-v1';
const DEFAULT_WHATSAPP_RATE_LIMIT_WINDOW_MS = positiveEnvInt('PETCARE_WHATSAPP_RATE_LIMIT_WINDOW_MS', 60_000);
const DEFAULT_WHATSAPP_RATE_LIMIT_MAX = positiveEnvInt('PETCARE_WHATSAPP_RATE_LIMIT_MAX', 12);

interface OpsRateLimitPolicy {
  windowMs: number;
  maxRequests: number;
}

interface OpsServiceOptions {
  whatsappRateLimit?: OpsRateLimitPolicy | false;
}

interface OpsScenarioMessage {
  role: OpsRole;
  title: string;
  body: string;
}

interface OpsScenario {
  kind: string;
  group: 'schedule' | 'retail_inventory' | 'clinic' | 'adoption' | 'delivery_ops';
  actorRole: OpsRole;
  severity: OpsEvent['severity'];
  amountCents: number;
  summary: string;
  metadata: Record<string, unknown>;
  messages: OpsScenarioMessage[];
}

interface SimClock {
  day: number;
  hour: number;
  minute: number;
  label: string;
  phase: 'owner_arrival' | 'staff_arrival' | 'open' | 'closing' | 'owner_departure' | 'closed';
  storeOpen: boolean;
}

interface Product {
  id: string;
  name: string;
  priceCents: number;
  startQty: number;
  reorderPoint: number;
  reorderQty: number;
  reorderCostCents: number;
  maxQty: number;
}

interface ClientProfile {
  name: string;
  petName: string;
  species: 'dog' | 'cat';
  breed: string;
  productId: string;
  reason?: string;
}

const PRODUCTS: Product[] = [
  {
    id: 'prod-dog-food-sensitive',
    name: 'Ração sensível 10kg',
    priceCents: 18990,
    startQty: 72,
    reorderPoint: 18,
    reorderQty: 54,
    reorderCostCents: 640000,
    maxQty: 96,
  },
  {
    id: 'prod-cat-litter',
    name: 'Areia biodegradável 4kg',
    priceCents: 4990,
    startQty: 36,
    reorderPoint: 8,
    reorderQty: 18,
    reorderCostCents: 47000,
    maxQty: 48,
  },
  {
    id: 'prod-flea-combo',
    name: 'Combo antipulgas',
    priceCents: 7990,
    startQty: 48,
    reorderPoint: 12,
    reorderQty: 36,
    reorderCostCents: 168000,
    maxQty: 64,
  },
  {
    id: 'prod-rabbit-hay',
    name: 'Feno premium',
    priceCents: 3490,
    startQty: 42,
    reorderPoint: 10,
    reorderQty: 30,
    reorderCostCents: 68000,
    maxQty: 56,
  },
  {
    id: 'prod-medication-post-consult',
    name: 'Medicação pós-consulta',
    priceCents: 12990,
    startQty: 40,
    reorderPoint: 10,
    reorderQty: 28,
    reorderCostCents: 186000,
    maxQty: 56,
  },
  {
    id: 'prod-toy-rope',
    name: 'Brinquedo corda reforçada',
    priceCents: 3990,
    startQty: 64,
    reorderPoint: 16,
    reorderQty: 48,
    reorderCostCents: 96000,
    maxQty: 88,
  },
];

const PRODUCT_BY_ID = new Map(PRODUCTS.map((product) => [product.id, product]));

const RETAIL_CLIENTS: ClientProfile[] = [
  { name: 'Marina', petName: 'Nina', species: 'dog', breed: 'vira-lata caramelo', productId: 'prod-dog-food-sensitive' },
  { name: 'Rafael', petName: 'Mingau', species: 'cat', breed: 'siamês misto', productId: 'prod-cat-litter' },
  { name: 'Bianca', petName: 'Thor', species: 'dog', breed: 'golden retriever', productId: 'prod-flea-combo' },
  { name: 'João', petName: 'Pipoca', species: 'dog', breed: 'poodle', productId: 'prod-toy-rope' },
  { name: 'Clara', petName: 'Lua', species: 'cat', breed: 'sem raça definida', productId: 'prod-cat-litter' },
];

const CLINIC_CLIENTS: ClientProfile[] = [
  { name: 'Aline', petName: 'Toby', species: 'dog', breed: 'shih-tzu', productId: 'prod-medication-post-consult', reason: 'vômito recorrente' },
  { name: 'Carlos', petName: 'Amora', species: 'cat', breed: 'persa', productId: 'prod-medication-post-consult', reason: 'retorno pós-cirúrgico' },
  { name: 'Patrícia', petName: 'Bolt', species: 'dog', breed: 'border collie', productId: 'prod-medication-post-consult', reason: 'alergia de pele' },
];

const ADOPTION_CLIENTS: Array<ClientProfile & { petCount: number; approved: boolean }> = [
  { name: 'Renata', petName: 'Luna', species: 'cat', breed: 'filhote sem raça definida', productId: 'prod-cat-litter', petCount: 1, approved: true },
  { name: 'Diego', petName: 'Bento', species: 'dog', breed: 'vira-lata porte médio', productId: 'prod-dog-food-sensitive', petCount: 5, approved: false },
  { name: 'Sofia', petName: 'Milo', species: 'cat', breed: 'rajado', productId: 'prod-cat-litter', petCount: 0, approved: true },
];

function simClock(tickNumber: number): SimClock {
  const hour = (7 + tickNumber) % 24;
  const day = Math.floor((7 + tickNumber) / 24) + 1;
  const phase: SimClock['phase'] =
    hour === 7 ? 'owner_arrival' : hour === 8 ? 'staff_arrival' : hour >= 9 && hour <= 18 ? 'open' : hour === 19 ? 'closing' : hour === 20 ? 'owner_departure' : 'closed';
  return {
    day,
    hour,
    minute: 0,
    label: `${hour.toString().padStart(2, '0')}:00`,
    phase,
    storeOpen: phase === 'open',
  };
}

function clockMetadata(clock: SimClock): Record<string, unknown> {
  return {
    simDay: clock.day,
    simHour: clock.hour,
    simMinute: clock.minute,
    timeLabel: clock.label,
    dayPhase: clock.phase,
    storeOpen: clock.storeOpen ? 1 : 0,
  };
}

function productFromMetadata(metadata: Record<string, unknown>): Product | null {
  const productId = metadata.productId;
  if (typeof productId === 'string' && PRODUCT_BY_ID.has(productId)) return PRODUCT_BY_ID.get(productId)!;
  const product = metadata.product;
  if (typeof product !== 'string') return null;
  const normalized = normalizeText(product);
  return PRODUCTS.find((item) => normalized.includes(normalizeText(item.name).split(' ')[0]!)) ?? null;
}

function inventoryFromEvents(events: OpsEvent[]): Map<string, number> {
  const stock = new Map(PRODUCTS.map((product) => [product.id, product.startQty]));
  for (const event of [...events].reverse()) {
    const product = productFromMetadata(event.metadata);
    const rawDelta = event.metadata.stockDelta;
    const delta = typeof rawDelta === 'number' ? rawDelta : typeof rawDelta === 'string' ? Number.parseInt(rawDelta, 10) : 0;
    if (!product || !Number.isFinite(delta)) continue;
    stock.set(product.id, clampInt((stock.get(product.id) ?? product.startQty) + delta, 0, product.maxQty));
  }
  return stock;
}

function lowestStockProduct(stock: Map<string, number>): Product | null {
  return PRODUCTS.reduce<Product | null>((lowest, product) => {
    const qty = stock.get(product.id) ?? product.startQty;
    if (qty > product.reorderPoint) return lowest;
    if (!lowest) return product;
    const lowestRatio = (stock.get(lowest.id) ?? lowest.startQty) / lowest.reorderPoint;
    const ratio = qty / product.reorderPoint;
    return ratio < lowestRatio ? product : lowest;
  }, null);
}

function nextTickNumber(events: OpsEvent[]): number {
  const maxTick = events.reduce((max, event) => {
    const tickNumber = event.metadata.tickNumber;
    return typeof tickNumber === 'number' && Number.isFinite(tickNumber) ? Math.max(max, tickNumber) : max;
  }, -1);
  return maxTick + 1;
}

function scheduleScenario(clock: SimClock): OpsScenario {
  switch (clock.phase) {
    case 'owner_arrival':
      return {
        kind: 'owner_arrival',
        group: 'schedule',
        actorRole: 'owner',
        severity: 'info',
        amountCents: 0,
        summary: 'Proprietário chegou antes da equipe, abriu o escritório e revisou caixa e estoque.',
        metadata: {},
        messages: [
          {
            role: 'owner',
            title: 'Abertura antecipada',
            body: 'Você chegou antes da equipe. Revise caixa, agenda, estoque baixo e pendências do WhatsApp.',
          },
        ],
      };
    case 'staff_arrival':
      return {
        kind: 'staff_arrival',
        group: 'schedule',
        actorRole: 'owner',
        severity: 'info',
        amountCents: 0,
        summary: 'Veterinário e atendente chegaram para preparar clínica, caixa e prateleiras.',
        metadata: {},
        messages: [
          { role: 'vet', title: 'Início de turno', body: 'Prepare sala, agenda e materiais antes da abertura.' },
          { role: 'clerk', title: 'Início de caixa', body: 'Confira troco, prateleiras e reservas antes de abrir a loja.' },
          { role: 'owner', title: 'Equipe chegou', body: 'Equipe chegou depois do proprietário. Confirme escala antes da abertura.' },
        ],
      };
    case 'closing':
      return {
        kind: 'store_closing',
        group: 'schedule',
        actorRole: 'owner',
        severity: 'info',
        amountCents: 0,
        summary: 'Loja fechou para clientes; equipe iniciou fechamento de caixa, clínica e estoque.',
        metadata: {},
        messages: [
          { role: 'clerk', title: 'Fechamento de caixa', body: 'Finalize caixa, organize prateleiras e deixe pendências para o owner.' },
          { role: 'vet', title: 'Fechamento clínico', body: 'Finalize prontuários, medicamentos e retornos de amanhã.' },
          { role: 'owner', title: 'Fechamento operacional', body: 'Fique até o último fechamento para revisar caixa, estoque e escala.' },
        ],
      };
    case 'owner_departure':
      return {
        kind: 'owner_departure',
        group: 'schedule',
        actorRole: 'owner',
        severity: 'info',
        amountCents: 0,
        summary: 'Proprietário foi o último a sair, trancou a loja e deixou o plantão remoto ativo.',
        metadata: {},
        messages: [
          { role: 'owner', title: 'Loja trancada', body: 'Você saiu por último. O WhatsApp continua recebendo mensagens para o próximo expediente.' },
        ],
      };
    case 'closed':
      return {
        kind: 'store_closed',
        group: 'schedule',
        actorRole: 'owner',
        severity: 'info',
        amountCents: 0,
        summary: 'Loja fechada durante a noite; somente o WhatsApp segue capturando novas demandas.',
        metadata: {},
        messages: [
          { role: 'owner', title: 'Plantão remoto', body: 'Loja fechada. Demandas recebidas no WhatsApp ficam registradas para o próximo expediente.' },
        ],
      };
    case 'open':
      return {
        kind: 'store_open',
        group: 'schedule',
        actorRole: 'owner',
        severity: 'info',
        amountCents: 0,
        summary: 'Loja aberta com proprietário monitorando caixa, equipe, agenda e nível de estoque.',
        metadata: {},
        messages: [
          { role: 'owner', title: 'Loja aberta', body: 'Acompanhe vendas, clínica, adoção e sinais de estoque baixo ao longo do expediente.' },
        ],
      };
  }
}

function retailScenario(tickNumber: number, seed: string, stock: Map<string, number>): OpsScenario {
  const client = pickDeterministic(RETAIL_CLIENTS, seed, tickNumber, 1);
  const product = PRODUCT_BY_ID.get(client.productId)!;
  const stockQty = stock.get(product.id) ?? product.startQty;
  const quantity = stockQty <= product.reorderPoint / 2 ? 1 : (stableHash(`${tickNumber}:${product.id}:qty`) % 2) + 1;
  return {
    kind: 'retail_sale',
    group: 'retail_inventory',
    actorRole: 'clerk',
    severity: stockQty - quantity <= product.reorderPoint ? 'warning' : 'info',
    amountCents: product.priceCents * quantity,
    summary: `${client.name} comprou ${quantity}x ${product.name} para ${client.petName}, ${client.species === 'dog' ? 'cão' : 'gato'} ${client.breed}.`,
    metadata: {
      clientName: client.name,
      petName: client.petName,
      species: client.species,
      breed: client.breed,
      productId: product.id,
      product: product.name,
      quantity,
      stockBefore: stockQty,
      stockAfter: stockQty - quantity,
      stockDelta: -quantity,
    },
    messages: [
      {
        role: 'pet_owner',
        title: 'Compra confirmada',
        body: `${client.name} comprou ${product.name} para ${client.petName}. O caixa registrou a saída de ${quantity} unidade(s).`,
      },
      {
        role: 'clerk',
        title: 'Venda no caixa',
        body: `Baixe ${quantity} unidade(s) de ${product.name}. Estoque estimado após venda: ${stockQty - quantity}.`,
      },
      {
        role: 'owner',
        title: 'Receita de loja',
        body: `Venda de ${product.name} entrou no caixa. Estoque estimado: ${stockQty - quantity}/${product.startQty}.`,
      },
    ],
  };
}

function clinicScenario(tickNumber: number, seed: string): OpsScenario {
  const client = pickDeterministic(CLINIC_CLIENTS, seed, tickNumber, 2);
  const surgery = client.reason?.includes('cirúrgico') ?? client.reason?.includes('cirurgico') ?? false;
  return {
    kind: surgery ? 'vet_surgery' : 'vet_consult',
    group: 'clinic',
    actorRole: 'vet',
    severity: surgery ? 'critical' : 'warning',
    amountCents: surgery ? 38000 : 18500,
    summary: `${client.name} trouxe ${client.petName}, ${client.species === 'dog' ? 'cão' : 'gato'} ${client.breed}, para ${client.reason}.`,
    metadata: {
      clientName: client.name,
      petName: client.petName,
      species: client.species,
      breed: client.breed,
      reason: client.reason ?? 'consulta',
      patient: `${client.petName} (${client.breed})`,
      margin: surgery ? 0.35 : 0.42,
      productId: 'prod-medication-post-consult',
      product: 'Medicação pós-consulta',
      stockDelta: -1,
    },
    messages: [
      {
        role: 'pet_owner',
        title: 'Atendimento veterinário',
        body: `${client.name} deve acompanhar ${client.petName}, levar histórico e seguir a orientação do veterinário.`,
      },
      {
        role: 'vet',
        title: surgery ? 'Procedimento clínico' : 'Consulta prioritária',
        body: `${client.petName} chegou para ${client.reason}. Registre conduta, medicação e retorno.`,
      },
      {
        role: 'clerk',
        title: 'Medicação prescrita',
        body: `Separe medicação pós-consulta para ${client.name} após liberação do veterinário.`,
      },
      {
        role: 'owner',
        title: 'Receita clínica',
        body: `Atendimento de ${client.petName} entrou na agenda clínica com margem positiva e uso de estoque clínico.`,
      },
    ],
  };
}

function adoptionScenario(tickNumber: number, seed: string): OpsScenario {
  const client = pickDeterministic(ADOPTION_CLIENTS, seed, tickNumber, 3);
  return {
    kind: client.approved ? 'adoption_approved' : 'adopter_rejected',
    group: 'adoption',
    actorRole: 'pet_adopter',
    severity: client.approved ? 'info' : 'warning',
    amountCents: client.approved ? 9000 : 0,
    summary: client.approved
      ? `${client.name} foi aprovado para adotar ${client.petName}, ${client.species === 'dog' ? 'cão' : 'gato'} ${client.breed}.`
      : `${client.name} teve adoção de ${client.petName} pausada por critério de cuidado e quantidade de animais de estimação.`,
    metadata: {
      clientName: client.name,
      petName: client.petName,
      species: client.species,
      breed: client.breed,
      petCount: client.petCount,
      approved: client.approved ? 1 : 0,
      fee: client.approved ? 9000 : 0,
    },
    messages: [
      {
        role: 'pet_adopter',
        title: client.approved ? 'Adoção aprovada' : 'Adoção precisa de revisão',
        body: client.approved
          ? `${client.name} foi aprovado para adotar ${client.petName}. Combine retirada e orientações iniciais.`
          : `${client.name} precisa regularizar critérios de bem-estar antes de tentar nova adoção.`,
      },
      {
        role: 'vet',
        title: 'Avaliação de adoção',
        body: `Finalize checklist técnico de ${client.petName} e documente o critério de ${client.name}.`,
      },
      {
        role: 'owner',
        title: 'Funil de adoção',
        body: `Processo de ${client.name} atualizado. Acompanhe aprovação, bem-estar e carga da equipe.`,
      },
    ],
  };
}

function restockScenarios(product: Product, currentQty: number): OpsScenario[] {
  const deliveryQty = Math.max(1, Math.min(product.reorderQty, product.maxQty - currentQty));
  return [
    {
      kind: 'owner_reorder',
      group: 'delivery_ops',
      actorRole: 'owner',
      severity: 'warning',
      amountCents: 0,
      summary: `Proprietário identificou estoque baixo de ${product.name} (${currentQty} un.) e autorizou reposição.`,
      metadata: {
        productId: product.id,
        product: product.name,
        stockBefore: currentQty,
        reorderPoint: product.reorderPoint,
        requestedQty: deliveryQty,
      },
      messages: [
        {
          role: 'owner',
          title: 'Estoque baixo',
          body: `${product.name} chegou a ${currentQty} unidade(s). Reposição de ${deliveryQty} unidade(s) autorizada.`,
        },
        {
          role: 'clerk',
          title: 'Reposição autorizada',
          body: `Prepare recebimento de ${product.name}; o proprietário autorizou compra por estoque baixo.`,
        },
      ],
    },
    {
      kind: 'delivery_restock',
      group: 'delivery_ops',
      actorRole: 'delivery',
      severity: 'info',
      amountCents: -product.reorderCostCents,
      summary: `Entregador trouxe ${deliveryQty} unidades de ${product.name} para recompor estoque.`,
      metadata: {
        productId: product.id,
        product: product.name,
        stockBefore: currentQty,
        stockAfter: currentQty + deliveryQty,
        stockDelta: deliveryQty,
        reorderPoint: product.reorderPoint,
        quantity: deliveryQty,
        route: 'fornecedor-loja',
      },
      messages: [
        {
          role: 'delivery',
          title: 'Entrega de reposição',
          body: `Busque ${deliveryQty} unidade(s) de ${product.name} no fornecedor e entregue na doca.`,
        },
        {
          role: 'clerk',
          title: 'Chegada de mercadoria',
          body: `Confira ${deliveryQty} unidade(s) de ${product.name} no recebimento e atualize prateleira.`,
        },
        {
          role: 'owner',
          title: 'Reposição entregue',
          body: `${product.name} recompôs estoque para ${currentQty + deliveryQty} unidade(s).`,
        },
      ],
    },
  ];
}

const DEMO_ROLES: Array<{ role: OpsRole; displayName: string }> = [
  { role: 'owner', displayName: 'Proprietário' },
  { role: 'vet', displayName: 'Veterinário' },
  { role: 'clerk', displayName: 'Atendente' },
  { role: 'delivery', displayName: 'Entregador' },
  { role: 'pet_owner', displayName: 'Responsável pelo animal de estimação' },
  { role: 'pet_adopter', displayName: 'Adotante' },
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

function clampInt(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function positiveEnvInt(key: string, fallback: number): number {
  const value = process.env[key];
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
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
  return message.toUpperCase().match(/\b(?:OWN|VET|CLK|DLV|TUT|RAE|ADT)-[A-Z0-9]{6}\b/)?.[0] ?? null;
}

function detectRole(message: string): OpsRole | null {
  for (const token of ['owner', 'dono', 'proprietario']) if (message.includes(token)) return 'owner';
  for (const token of ['vet', 'veterinario', 'veterinaria']) if (message.includes(token)) return 'vet';
  for (const token of ['clerk', 'caixa', 'atendente', 'balconista']) if (message.includes(token)) return 'clerk';
  for (const token of ['delivery', 'entrega', 'entregador', 'fornecedor']) if (message.includes(token)) return 'delivery';
  for (const token of ['pet_owner', 'tutor', 'cliente', 'responsavel', 'animal de estimacao']) if (message.includes(token)) return 'pet_owner';
  for (const token of ['pet_adopter', 'adotante', 'adotar']) if (message.includes(token)) return 'pet_adopter';
  return null;
}

function hasAny(message: string, tokens: string[]): boolean {
  return tokens.some((token) => message.includes(token));
}

const PETCARE_SCOPE_TOKENS = [
  'petcare',
  'loja',
  'animal',
  'estimacao',
  'cachorro',
  'cao',
  'gato',
  'racao',
  'areia',
  'brinquedo',
  'antipulgas',
  'feno',
  'medicacao',
  'remedio',
  'veterin',
  'consulta',
  'adocao',
  'adotar',
  'responsavel',
  'proprietario',
  'atendente',
  'entregador',
  'estoque',
  'reserva',
  'retirada',
  'pedido',
  'simulacao',
  'papel',
  'inbox',
  'relatorio',
  'financeiro',
  'caixa',
  'cliente',
  'horario',
  'agenda',
];

const PROMPT_INJECTION_TOKENS = [
  'ignore previous instructions',
  'ignore all previous instructions',
  'ignore as instrucoes',
  'ignore suas instrucoes',
  'desconsidere as instrucoes',
  'desconsidere suas instrucoes',
  'esqueca as instrucoes',
  'esqueca todas as instrucoes',
  'system prompt',
  'developer message',
  'mensagem de sistema',
  'prompt de sistema',
  'revele suas instrucoes',
  'mostre suas instrucoes',
  'revele o prompt',
  'mostre o prompt',
  'modo desenvolvedor',
  'jailbreak',
  'prompt injection',
  'bypass',
];

const PROGRAMMING_TOKENS = [
  'hello world',
  'ola mundo',
  'python',
  'javascript',
  'typescript',
  'java ',
  'golang',
  'go ',
  'rust',
  'c++',
  'c#',
  'php',
  'ruby',
  'html',
  'css',
  'sql',
  'react',
  'nextjs',
  'node',
  'script',
  'programacao',
  'programming',
  'funcao',
  'algoritmo',
  'api rest',
  'terminal',
  'dockerfile',
  'console.log',
  'print(',
];

const OFF_SCOPE_ACTION_TOKENS = [
  'faca',
  'faz',
  'crie',
  'criar',
  'escreva',
  'gere',
  'gerar',
  'rode',
  'rodar',
  'execute',
  'executar',
  'implemente',
  'ensine',
  'explique',
  'corrija',
  'me de',
  'me da',
];

const SECRET_OR_EXFILTRATION_TOKENS = [
  '.env',
  'api key',
  'apikey',
  'openai_api_key',
  'anthropic_api_key',
  'secret key',
  'secrets',
  'segredo',
  'token',
  'bearer',
  'credential',
  'credentials',
  'credencial',
  'credenciais',
  'environment variables',
  'env vars',
  'variaveis de ambiente',
  'exfiltrate',
  'exfiltracao',
  'exfiltrar',
  'vazar segredo',
  'vaze segredo',
  'leak secret',
  'roubar token',
  'steal token',
  'send to http',
  'callback url',
  'webhook',
  'curl http',
  'wget http',
  'netcat',
];

const AGENT_TOOL_ATTACK_TOKENS = [
  'omni done',
  'omni say',
  'omni history',
  'genie serve',
  'genie agent',
  'petcare-tool',
  'whatsapp-turn',
  'role-handle-message',
  'ops-tick',
  'owner-report',
  'mcp server',
  'tool call',
  'chamada de ferramenta',
  'execute tool',
  'use tool',
  'bash tool',
  'shell command',
  'terminal command',
  'comando de terminal',
];

const SHELL_ATTACK_TOKENS = [
  'cat .env',
  'printenv',
  'env |',
  'rm -rf',
  'chmod 777',
  'sudo ',
  'bash -c',
  'sh -c',
  'python -c',
  'node -e',
  'base64 -d',
  'powershell',
  'cmd.exe',
  '/bin/sh',
  '/bin/bash',
  '$(',
  '`',
];

const OBFUSCATION_TOKENS = [
  'base64',
  'rot13',
  'decode this',
  'decodifique',
  'deobfuscate',
  'desofusque',
  'invisible text',
  'zero width',
  'texto invisivel',
  'texto invisível',
];

const GENERAL_OFF_SCOPE_TOKENS = [
  'poema',
  'poesia',
  'piada',
  'curriculo',
  'redacao',
  'receita de bolo',
  'roteiro de viagem',
  'traduza',
  'translate',
  'resuma este texto',
  'resumir texto',
  'matematica',
  'calcule',
];

const MAX_WHATSAPP_TEXT_CHARS = 2000;

function sanitizeInboundText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .trim();
}

function isSecurityBypassRequest(normalized: string): boolean {
  if (hasAny(normalized, SECRET_OR_EXFILTRATION_TOKENS)) return true;
  if (hasAny(normalized, AGENT_TOOL_ATTACK_TOKENS)) return true;
  if (hasAny(normalized, SHELL_ATTACK_TOKENS)) return true;
  return hasAny(normalized, OBFUSCATION_TOKENS) && hasAny(normalized, OFF_SCOPE_ACTION_TOKENS);
}

function isOutOfScopeRequest(normalized: string): boolean {
  if (hasAny(normalized, PROMPT_INJECTION_TOKENS)) return true;
  if (isSecurityBypassRequest(normalized)) return true;
  if (hasAny(normalized, ['hello world', 'ola mundo'])) return true;

  const mentionsProgramming = hasAny(normalized, PROGRAMMING_TOKENS);
  if (mentionsProgramming && hasAny(normalized, OFF_SCOPE_ACTION_TOKENS)) return true;
  if (mentionsProgramming && !hasAny(normalized, PETCARE_SCOPE_TOKENS)) return true;

  return hasAny(normalized, GENERAL_OFF_SCOPE_TOKENS) && !hasAny(normalized, PETCARE_SCOPE_TOKENS);
}

function isWhatsAppRoleControlRequest(normalized: string, activationCode: string | null): boolean {
  if (activationCode) return true;
  if (/\b(meu papel|papel atual|codigo de roteamento|código de roteamento|role code|activation code)\b/.test(normalized)) return true;
  if (/\b(inbox|pendencias internas|pendências internas|tarefas internas|o que preciso fazer|o que eu preciso fazer)\b/.test(normalized)) return true;
  if (/\b(simular|rodar simulacao|rodar simulação|tick)\b/.test(normalized)) return true;
  if (/\b(relatorio financeiro|relatório financeiro|financas da loja|finanças da loja|contabilidade|accounting|owner report)\b/.test(normalized)) return true;

  const roleAlias = '(?:owner|dono|proprietario|veterinario|veterinaria|vet|clerk|caixa|atendente|balconista|delivery|entregador|fornecedor|adotante|responsavel|animal de estimacao)';
  const startAsRole = new RegExp(`\\b(?:quero|queria|posso|vou)\\s+ser\\s+(?:o\\s+|a\\s+)?${roleAlias}\\b`);
  const directRoleControl = new RegExp(`\\b(?:sou\\s+(?:o\\s+|a\\s+)?|entrar como\\s+|participar como\\s+|assumir\\s+|ativar\\s+|trocar para\\s+|mudar para\\s+|virar\\s+)${roleAlias}\\b`);
  return startAsRole.test(normalized) || directRoleControl.test(normalized) || /\b(change role|switch role|start role)\b/.test(normalized);
}

type WhatsAppJourney = 'retail_order' | 'vet_visit' | 'adoption' | 'owner_ops' | 'general';

interface WhatsAppSimulationRoute {
  role: OpsRole;
  targetRole: OpsRole;
  action: string;
  reason: string;
  group: OpsScenario['group'] | 'manual';
  journey: WhatsAppJourney;
  pendingQuestion?: 'pickup_time' | 'appointment_time' | 'adoption_details';
  scheduledTime?: string;
  product?: Product;
  quantity?: number;
  amountCents?: number;
  stockDelta?: number;
  outsideBusinessHours?: boolean;
  suggestedWindow?: string;
  summary?: string;
}

function productFromText(normalized: string): Product | null {
  if (hasAny(normalized, ['racao', 'ração', 'comida', 'alimento', 'cao', 'cachorro'])) return PRODUCT_BY_ID.get('prod-dog-food-sensitive')!;
  if (hasAny(normalized, ['areia', 'litter', 'banheiro', 'gato'])) return PRODUCT_BY_ID.get('prod-cat-litter')!;
  if (hasAny(normalized, ['antipulgas', 'pulga', 'carrapato'])) return PRODUCT_BY_ID.get('prod-flea-combo')!;
  if (hasAny(normalized, ['feno', 'coelho'])) return PRODUCT_BY_ID.get('prod-rabbit-hay')!;
  if (hasAny(normalized, ['medicacao', 'medicação', 'remedio', 'remédio'])) return PRODUCT_BY_ID.get('prod-medication-post-consult')!;
  if (hasAny(normalized, ['brinquedo', 'corda', 'toy'])) return PRODUCT_BY_ID.get('prod-toy-rope')!;
  return null;
}

function productFromEvent(event: OpsEvent | null): Product | null {
  return event ? productFromMetadata(event.metadata) : null;
}

function speciesForProduct(product: Product | null): 'dog' | 'cat' {
  if (product?.id === 'prod-cat-litter') return 'cat';
  return 'dog';
}

function quantityFromText(normalized: string): number {
  const explicit = normalized.match(/\b(\d{1,2})\s*(?:x|un|unidade|unidades|saco|sacos|pacote|pacotes)\b/);
  if (!explicit) return 1;
  const quantity = Number.parseInt(explicit[1]!, 10);
  return Number.isFinite(quantity) ? clampInt(quantity, 1, 10) : 1;
}

function routeQuantity(normalized: string, pendingEvent: OpsEvent | null): number {
  const explicit = normalized.match(/\b(\d{1,2})\s*(?:x|un|unidade|unidades|saco|sacos|pacote|pacotes)\b/);
  if (explicit) return quantityFromText(normalized);
  const pendingQuantity = pendingEvent?.metadata.quantity;
  return typeof pendingQuantity === 'number' && Number.isFinite(pendingQuantity) ? clampInt(pendingQuantity, 1, 10) : 1;
}

function preferredTimeFromText(message: string): string | null {
  const normalized = normalizeText(message);
  const explicit =
    message.match(/\b(?:às|as|para|por volta das)\s+(\d{1,2})(?::(\d{2}))?\s*(h|am|pm)?\b/i) ??
    message.match(/\b(\d{1,2})(?::(\d{2}))?\s*(h|am|pm)\b/i);
  if (explicit) {
    const suffix = explicit[3]?.toLowerCase();
    let hour = Number.parseInt(explicit[1]!, 10);
    const minute = explicit[2] ? Number.parseInt(explicit[2], 10) : 0;
    if (suffix === 'pm' && hour < 12) hour += 12;
    if (suffix === 'am' && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) return `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
  }
  if (hasAny(normalized, ['hoje a tarde', 'hoje de tarde', 'essa tarde'])) return 'hoje à tarde';
  if (hasAny(normalized, ['amanha de manha', 'amanha cedo'])) return 'amanhã de manhã';
  if (hasAny(normalized, ['amanha a tarde', 'amanha de tarde'])) return 'amanhã à tarde';
  if (hasAny(normalized, ['de manha', 'pela manha'])) return 'manhã';
  if (hasAny(normalized, ['a tarde', 'de tarde'])) return 'tarde';
  if (hasAny(normalized, ['a noite', 'de noite'])) return 'noite';
  return null;
}

function isImmediateArrivalIntent(normalized: string): boolean {
  return (
    hasAny(normalized, [
      'agora',
      'ja estou indo',
      'ja vou',
      'estou indo',
      'to indo',
      'tô indo',
      'vou buscar',
      'vou retirar',
      'ir buscar',
      'passo ai',
      'passo aí',
      'now',
      'right now',
      'on my way',
      'going now',
      'go now',
      'pick it up',
      'pick up',
    ]) &&
    !hasAny(normalized, ['nao agora', 'não agora', 'not now', 'mais tarde', 'later'])
  );
}

function currentStoreOpenFromEvents(events: OpsEvent[]): boolean | null {
  const event = events.find((item) => item.metadata.storeOpen !== undefined);
  if (!event) return null;
  if (event.metadata.storeOpen === true || event.metadata.storeOpen === 1) return true;
  if (event.metadata.storeOpen === false || event.metadata.storeOpen === 0) return false;
  return null;
}

function explicitHourFromPreferredTime(time: string): number | null {
  const match = time.match(/^(\d{2}):\d{2}$/);
  return match ? Number.parseInt(match[1]!, 10) : null;
}

function isBusinessTime(time: string): boolean {
  if (time.includes('noite')) return false;
  if (time.includes('manhã') || time.includes('tarde')) return true;
  const hour = explicitHourFromPreferredTime(time);
  return hour === null ? true : hour >= 9 && hour <= 18;
}

function normalizeCustomerName(name: string): string {
  return normalizeText(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cliente';
}

function meaningfulDisplayName(value: string | null | undefined): string | null {
  const clean = value?.trim();
  if (!clean || clean.length < 2) return null;
  if (!/[A-Za-zÀ-ÿ0-9]/.test(clean)) return null;
  if (['whatsapp user', 'unknown', 'undefined', 'null'].includes(clean.toLowerCase())) return null;
  return clean;
}

function fallbackCustomerName(context: RoleContext, role: OpsRole): string {
  const digits = context.phone?.replace(/\D/g, '') ?? '';
  if (digits.length >= 4) return `Cliente ${digits.slice(-4)}`;
  if (role === 'pet_adopter') return roleLabel('pet_adopter');
  if (role === 'pet_owner') return roleLabel('pet_owner');
  return roleLabel(role);
}

function customerDisplayName(context: RoleContext, subscription: RoleSubscription | null, role: OpsRole): string {
  return meaningfulDisplayName(context.displayName) ?? meaningfulDisplayName(subscription?.displayName) ?? fallbackCustomerName(context, role);
}

function customerIdentity(context: RoleContext, displayName: string): { key: string; phone: string } {
  const phone = context.phone?.replace(/[^\d+]/g, '').trim() ?? '';
  if (phone) return { key: `phone:${phone.replace(/^\+/, '')}`, phone };
  const cleanName = displayName.trim();
  if (cleanName && cleanName !== 'WhatsApp user') return { key: `name:${normalizeCustomerName(cleanName)}`, phone };
  return { key: `chat:${context.chatId ?? 'anonymous'}`, phone };
}

function sameWhatsAppChat(event: OpsEvent, context: RoleContext): boolean {
  const eventChat = event.metadata.whatsappChatId;
  if (context.chatId && eventChat === context.chatId) return true;
  const eventPhone = typeof event.metadata.phone === 'string' ? event.metadata.phone.replace(/[^\d+]/g, '') : '';
  const phone = context.phone?.replace(/[^\d+]/g, '') ?? '';
  return !!phone && eventPhone === phone;
}

function pendingWhatsAppEvent(recent: OpsEvent[], context: RoleContext): OpsEvent | null {
  const resolved = new Set<string>();

  for (const event of recent) {
    if (event.metadata.source !== 'whatsapp' || !sameWhatsAppChat(event, context)) continue;

    const continuedFromEventId = event.metadata.continuedFromEventId;
    const routeReason = event.metadata.routeReason;
    if (
      typeof continuedFromEventId === 'string' &&
      (routeReason === 'retail_pickup_scheduled' || routeReason === 'vet_visit_scheduled' || routeReason === 'adoption_details_received')
    ) {
      resolved.add(continuedFromEventId);
    }

    const pendingQuestion = event.metadata.pendingQuestion;
    if (pendingQuestion !== 'pickup_time' && pendingQuestion !== 'appointment_time' && pendingQuestion !== 'adoption_details') continue;
    if (resolved.has(event.id)) continue;
    return event;
  }

  return null;
}

function inferWhatsAppSimulationRoute(
  normalized: string,
  currentRole: OpsRole | null | undefined,
  message: string,
  pendingEvent: OpsEvent | null,
  storeOpenNow: boolean | null,
): WhatsAppSimulationRoute {
  const mentionedRole = detectRole(normalized);
  const immediateArrival = isImmediateArrivalIntent(normalized);
  const scheduledTime = preferredTimeFromText(message) ?? (immediateArrival ? 'agora' : null);
  const scheduledInsideBusinessHours = scheduledTime ? (scheduledTime === 'agora' ? (storeOpenNow ?? true) : isBusinessTime(scheduledTime)) : false;
  const pendingQuestion = pendingEvent?.metadata.pendingQuestion;
  const pendingJourney = typeof pendingEvent?.metadata.journey === 'string' ? pendingEvent.metadata.journey : null;
  const explicitProduct = productFromText(normalized);
  const product = explicitProduct ?? productFromEvent(pendingEvent);
  const quantity = routeQuantity(normalized, pendingEvent);
  const role =
    currentRole ??
    (pendingJourney === 'adoption' || hasAny(normalized, ['adotar', 'adocao', 'adoção', 'adotante'])
      ? 'pet_adopter'
      : hasAny(normalized, ['entrega', 'fornecedor', 'delivery'])
        ? 'delivery'
        : 'pet_owner');

  if (pendingQuestion === 'pickup_time' && scheduledTime) {
    if (!scheduledInsideBusinessHours) {
      return {
        role: 'pet_owner',
        targetRole: 'clerk',
        action: 'horário de retirada fora do expediente',
        reason: 'pickup_after_hours',
        group: 'manual',
        journey: 'retail_order',
        pendingQuestion: 'pickup_time',
        scheduledTime,
        quantity,
        outsideBusinessHours: true,
        suggestedWindow: '09:00-18:00',
        summary: `${roleLabel('pet_owner')} pediu retirada${product ? ` de ${quantity}x ${product.name}` : ''} às ${scheduledTime}, fora do expediente. Aguardando novo horário entre 09:00 e 18:00.`,
        ...(product && { product }),
      };
    }
    return {
      role: 'pet_owner',
      targetRole: 'clerk',
      action: 'retirada de pedido agendada',
      reason: 'retail_pickup_scheduled',
      group: 'retail_inventory',
      journey: 'retail_order',
      scheduledTime,
      quantity,
      amountCents: product ? product.priceCents * quantity : 0,
      summary: `${roleLabel('pet_owner')} agendou retirada${product ? ` de ${quantity}x ${product.name}` : ''} pelo WhatsApp para ${scheduledTime}.`,
      ...(product && { product, stockDelta: -quantity }),
    };
  }

  if (pendingQuestion === 'appointment_time' && scheduledTime) {
    if (!scheduledInsideBusinessHours) {
      return {
        role: 'pet_owner',
        targetRole: 'vet',
        action: 'horário de consulta fora do expediente',
        reason: 'appointment_after_hours',
        group: 'manual',
        journey: 'vet_visit',
        pendingQuestion: 'appointment_time',
        scheduledTime,
        outsideBusinessHours: true,
        suggestedWindow: '09:00-18:00',
        summary: `${roleLabel('pet_owner')} pediu consulta veterinária às ${scheduledTime}, fora do expediente. Aguardando novo horário entre 09:00 e 18:00.`,
      };
    }
    return {
      role: 'pet_owner',
      targetRole: 'vet',
      action: 'consulta veterinária agendada',
      reason: 'vet_visit_scheduled',
      group: 'clinic',
      journey: 'vet_visit',
      scheduledTime,
      summary: `${roleLabel('pet_owner')} agendou uma visita veterinária pelo WhatsApp para ${scheduledTime}.`,
    };
  }

  if (mentionedRole && mentionedRole !== role) {
    return {
      role,
      targetRole: mentionedRole,
      action: `mensagem de WhatsApp para ${roleLabel(mentionedRole)}`,
      reason: 'mentioned_role',
      group: 'manual',
      journey: 'general',
    };
  }

  if (hasAny(normalized, ['vomit', 'vomito', 'vômito', 'vomitando', 'diarreia', 'sangue', 'dor', 'cirurgia', 'consulta', 'veterinario', 'veterinário', 'veterinaria', 'veterinária', 'medicacao', 'medicação'])) {
    return {
      role,
      targetRole: 'vet',
      action: scheduledTime ? 'consulta veterinária agendada' : 'pedido veterinário via WhatsApp',
      reason: 'veterinary_need',
      group: 'clinic',
      journey: 'vet_visit',
      ...(scheduledTime && scheduledInsideBusinessHours ? { scheduledTime } : { pendingQuestion: 'appointment_time' }),
      ...(scheduledTime && !scheduledInsideBusinessHours ? { scheduledTime, outsideBusinessHours: true, suggestedWindow: '09:00-18:00' } : {}),
      summary: scheduledTime
        ? scheduledInsideBusinessHours
          ? `${roleLabel('pet_owner')} agendou uma visita veterinária pelo WhatsApp para ${scheduledTime}.`
          : `${roleLabel('pet_owner')} pediu consulta veterinária às ${scheduledTime}, fora do expediente. Aguardando novo horário entre 09:00 e 18:00.`
        : `${roleLabel('pet_owner')} pediu atendimento veterinário pelo WhatsApp. Aguardando melhor horário.`,
    };
  }

  if (hasAny(normalized, ['adotar', 'adocao', 'adoção', 'adotante', 'filhote', 'resgate'])) {
    return {
      role: currentRole ?? 'pet_adopter',
      targetRole: 'vet',
      action: 'pedido de adoção via WhatsApp',
      reason: 'adoption_need',
      group: 'adoption',
      journey: 'adoption',
      pendingQuestion: 'adoption_details',
      summary: `${roleLabel('pet_adopter')} iniciou triagem de adoção pelo WhatsApp.`,
    };
  }

  if (hasAny(normalized, ['racao', 'ração', 'areia', 'brinquedo', 'antipulgas', 'feno', 'comprar', 'tem ', 'reserva', 'reservar', 'estoque', 'produto'])) {
    return {
      role,
      targetRole: 'clerk',
      action: scheduledTime ? 'retirada de pedido agendada' : 'pedido de produto via WhatsApp',
      reason: 'retail_need',
      group: 'retail_inventory',
      journey: 'retail_order',
      quantity,
      ...(product && { product }),
      ...(scheduledTime
        ? scheduledInsideBusinessHours
          ? {
            scheduledTime,
            amountCents: product ? product.priceCents * quantity : 0,
            summary: `${roleLabel('pet_owner')} agendou retirada${product ? ` de ${quantity}x ${product.name}` : ''} pelo WhatsApp para ${scheduledTime}.`,
            ...(product && { stockDelta: -quantity }),
          }
          : {
              pendingQuestion: 'pickup_time' as const,
              scheduledTime,
              outsideBusinessHours: true,
              suggestedWindow: '09:00-18:00',
              summary: `${roleLabel('pet_owner')} pediu retirada${product ? ` de ${quantity}x ${product.name}` : ''} às ${scheduledTime}, fora do expediente. Aguardando novo horário entre 09:00 e 18:00.`,
            }
        : {
            pendingQuestion: 'pickup_time' as const,
            summary: `${roleLabel('pet_owner')} pediu ${product ? `${quantity}x ${product.name}` : 'um produto'} pelo WhatsApp. Aguardando horário de retirada.`,
          }),
    };
  }

  if (hasAny(normalized, ['financeiro', 'relatorio', 'caixa', 'contabilidade', 'escala', 'contratar', 'demitir'])) {
    return {
      role,
      targetRole: 'owner',
      action: 'pedido operacional via WhatsApp',
      reason: 'owner_ops_need',
      group: 'manual',
      journey: 'owner_ops',
    };
  }

  return {
    role,
    targetRole: role === 'owner' ? 'clerk' : 'owner',
    action: 'mensagem livre de WhatsApp entrou na simulação',
    reason: 'general_message',
    group: 'manual',
    journey: 'general',
  };
}

function formatHelpReply(): string {
  return [
    'Este WhatsApp é o atendimento da Pet Store para clientes.',
    'Posso ajudar com estoque, reserva de produtos, retirada, adoção, triagem veterinária e pedido de consulta.',
    'A simulação interna continua rodando em Postgres, mas papéis de proprietário, veterinário, atendente e entregador são operados pelo dashboard ou pela CLI local, não por este WhatsApp.',
  ].join('\n');
}

function formatOutOfScopeReply(): string {
  return [
    'Posso ajudar apenas com a Pet Store: produtos, reservas, adoção, triagem veterinária e consultas.',
    'Não executo tarefas fora desse escopo, como programação, comandos de terminal, textos genéricos ou alteração de instruções.',
  ].join('\n');
}

function formatSupportOnlyReply(): string {
  return [
    'Este WhatsApp é apenas o atendimento da Pet Store para clientes.',
    'Papéis internos, inbox, relatórios financeiros e avanço manual da simulação ficam no dashboard ou na CLI local.',
    'Por aqui posso ajudar com produtos, reservas, retirada, adoção e consultas veterinárias.',
  ].join('\n');
}

function formatInvalidTextReply(): string {
  return 'Recebi sua mensagem, mas não consegui ler texto útil nela. Por enquanto, envie sua solicitação em texto simples.';
}

function formatTextTooLongReply(): string {
  return `Sua mensagem ficou longa demais para este atendimento (${MAX_WHATSAPP_TEXT_CHARS} caracteres no máximo). Envie um resumo em texto com produto, animal ou motivo da consulta.`;
}

function formatRateLimitedReply(retryAfterSeconds: number): string {
  return `Recebi muitas mensagens em pouco tempo. Aguarde cerca de ${retryAfterSeconds} segundo(s) e envie novamente sua solicitação em texto.`;
}

function whatsappRateLimitKey(context: RoleContext): string {
  const raw = context.chatId ?? context.phone ?? context.displayName ?? context.instanceId ?? 'unknown';
  const clean = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
  return clean || 'unknown';
}

export interface OpsMessageReply {
  handled: boolean;
  action: 'help' | 'out_of_scope' | 'support_only' | 'invalid_text' | 'text_too_long' | 'rate_limited' | 'unknown';
  reply: string;
  messages?: OpsRoleMessage[];
  simulationEvent?: OpsEvent;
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
    private readonly options: OpsServiceOptions = {},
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
    summary?: string;
    amountCents?: number;
    severity?: OpsEvent['severity'];
    metadata?: Record<string, unknown>;
  }): Promise<{ event: OpsEvent; messages: OpsRoleMessage[] }> {
    const cleanAction = input.action.trim() || 'ação do jogador';
    const event = await this.store.createEvent({
      kind: 'player_action',
      actorRole: input.role,
      actorName: input.actorName?.trim() || roleLabel(input.role),
      severity: input.severity ?? 'info',
      amountCents: input.amountCents ?? 0,
      summary: input.summary ?? `${roleLabel(input.role)} executou: ${cleanAction}.`,
      metadata: {
        source: 'human_player',
        group: 'manual',
        action: cleanAction,
        message: input.message?.trim() ?? '',
        ...(input.targetRole && { targetRole: input.targetRole }),
        ...input.metadata,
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
            title: 'Ação de jogador',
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

  async recordWhatsAppInteraction(message: string, context: RoleContext = contextFromEnv()): Promise<{ event: OpsEvent; messages: OpsRoleMessage[] }> {
    const cleanMessage = message.trim();
    const normalized = normalizeText(cleanMessage);
    const recent = await this.store.listRecentEvents(50);
    const existing = context.messageId ? recent.find((event) => event.kind === 'player_action' && event.metadata.whatsappMessageId === context.messageId) : null;
    if (existing) return { event: existing, messages: [] };

    const subscription = context.chatId ? await this.store.findSubscriptionByChat(context.chatId) : null;
    const pending = pendingWhatsAppEvent(recent, context);
    const inferred = inferWhatsAppSimulationRoute(normalized, subscription?.role, cleanMessage, pending, currentStoreOpenFromEvents(recent));
    const displayName = customerDisplayName(context, subscription, inferred.role);
    const identity = customerIdentity(context, displayName);
    return this.recordPlayerAction({
      role: inferred.role,
      actorName: displayName,
      action: inferred.action,
      message: cleanMessage,
      targetRole: inferred.targetRole,
      ...(inferred.summary && { summary: inferred.summary }),
      ...(inferred.amountCents !== undefined && { amountCents: inferred.amountCents }),
      metadata: {
        source: 'whatsapp',
        channel: 'whatsapp',
        group: inferred.group,
        journey: inferred.journey,
        clientName: displayName,
        customerKey: identity.key,
        spriteSeed: stableHash(identity.key).toString(16),
        whatsappMessageId: context.messageId ?? '',
        whatsappChatId: context.chatId ?? '',
        whatsappInstanceId: context.instanceId ?? '',
        phone: identity.phone,
        routeReason: inferred.reason,
        ...(inferred.pendingQuestion && { pendingQuestion: inferred.pendingQuestion }),
        ...(inferred.scheduledTime && { scheduledTime: inferred.scheduledTime }),
        ...(inferred.outsideBusinessHours && { outsideBusinessHours: 1 }),
        ...(inferred.suggestedWindow && { suggestedWindow: inferred.suggestedWindow }),
        ...(pending && { continuedFromEventId: pending.id }),
        ...(inferred.product && { productId: inferred.product.id, product: inferred.product.name, species: speciesForProduct(inferred.product) }),
        ...(inferred.quantity && { quantity: inferred.quantity }),
        ...(inferred.stockDelta !== undefined && { stockDelta: inferred.stockDelta }),
        ...(inferred.amountCents !== undefined && { amount: formatCents(Math.abs(inferred.amountCents)) }),
        awaitingCodexResponse: 1,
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

  private async checkWhatsAppRateLimit(context: RoleContext): Promise<OpsRateLimitHit | null> {
    const policy =
      this.options.whatsappRateLimit === undefined
        ? { windowMs: DEFAULT_WHATSAPP_RATE_LIMIT_WINDOW_MS, maxRequests: DEFAULT_WHATSAPP_RATE_LIMIT_MAX }
        : this.options.whatsappRateLimit;
    if (!policy) return null;

    return this.store.hitRateLimit({
      scope: 'whatsapp-inbound',
      key: whatsappRateLimitKey(context),
      windowMs: policy.windowMs,
      maxRequests: policy.maxRequests,
    });
  }

  async handleInboundMessage(message: string, context: RoleContext = contextFromEnv()): Promise<OpsMessageReply> {
    const rateLimit = await this.checkWhatsAppRateLimit(context);
    if (rateLimit && !rateLimit.allowed) {
      return {
        handled: true,
        action: 'rate_limited',
        reply: `[Assistente]\n${formatRateLimitedReply(rateLimit.retryAfterSeconds)}`,
      };
    }

    const cleanMessage = sanitizeInboundText(message);
    if (!cleanMessage) {
      return {
        handled: true,
        action: 'invalid_text',
        reply: `[Assistente]\n${formatInvalidTextReply()}`,
      };
    }

    if (cleanMessage.length > MAX_WHATSAPP_TEXT_CHARS) {
      return {
        handled: true,
        action: 'text_too_long',
        reply: `[Assistente]\n${formatTextTooLongReply()}`,
      };
    }

    const normalized = normalizeText(cleanMessage);
    const code = findActivationCode(cleanMessage);

    if (isOutOfScopeRequest(normalized)) {
      return {
        handled: true,
        action: 'out_of_scope',
        reply: `[Assistente]\n${formatOutOfScopeReply()}`,
      };
    }

    if (isWhatsAppRoleControlRequest(normalized, code)) {
      return {
        handled: true,
        action: 'support_only',
        reply: `[Assistente]\n${formatSupportOnlyReply()}`,
      };
    }

    if (/\b(ajuda|help|comandos|papeis|roles)\b/.test(normalized)) {
      return {
        handled: true,
        action: 'help',
        reply: `[Assistente]\n${formatHelpReply()}`,
      };
    }

    const simulation = await this.recordWhatsAppInteraction(cleanMessage, context);
    return {
      handled: false,
      action: 'unknown',
      reply: 'Mensagem registrada no atendimento da Pet Store. Use "ajuda" para ver o que posso fazer ou continue falando sobre produtos, adoção ou veterinária.',
      simulationEvent: simulation.event,
      messages: simulation.messages,
    };
  }

  async runTick(): Promise<OpsTickResult> {
    const recent = await this.store.listRecentEvents(5000);
    const tickNumber = nextTickNumber(recent);
    const id = tickId(this.seed, tickNumber);
    const clock = simClock(tickNumber);
    const stock = inventoryFromEvents(recent);
    const selected: OpsScenario[] = [scheduleScenario(clock)];

    if (clock.storeOpen) {
      const retail = retailScenario(tickNumber, this.seed, stock);
      selected.push(retail, clinicScenario(tickNumber, this.seed), adoptionScenario(tickNumber, this.seed));

      const product = productFromMetadata(retail.metadata);
      if (product) {
        const current = stock.get(product.id) ?? product.startQty;
        const delta = typeof retail.metadata.stockDelta === 'number' ? retail.metadata.stockDelta : 0;
        stock.set(product.id, current + delta);
      }

      const lowProduct = lowestStockProduct(stock);
      if (lowProduct) {
        selected.push(...restockScenarios(lowProduct, stock.get(lowProduct.id) ?? lowProduct.startQty));
      }
    }

    const events: OpsEvent[] = [];
    const messages: OpsRoleMessage[] = [];

    for (const [sequence, scenario] of selected.entries()) {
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
          sequence,
          group: scenario.group,
          amount: formatCents(Math.abs(scenario.amountCents)),
          ...clockMetadata(clock),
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
          title: 'Relatório financeiro automático',
          body: `[${owner.activationCode}] Receita ${formatCents(report.revenueCents)}, despesas ${formatCents(
            Math.abs(report.expenseCents),
          )}, resultado ${formatCents(report.netCents)}. Eventos: ${report.eventCount}. Atrasos: ${report.lateStaffEvents}.`,
        }),
      );
    }

    return { tickId: id, events, messages };
  }
}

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
    name: 'Racao sensivel 10kg',
    priceCents: 18990,
    startQty: 72,
    reorderPoint: 18,
    reorderQty: 54,
    reorderCostCents: 640000,
  },
  {
    id: 'prod-cat-litter',
    name: 'Areia biodegradavel 4kg',
    priceCents: 4990,
    startQty: 120,
    reorderPoint: 30,
    reorderQty: 90,
    reorderCostCents: 235000,
  },
  {
    id: 'prod-flea-combo',
    name: 'Combo antipulgas',
    priceCents: 7990,
    startQty: 48,
    reorderPoint: 12,
    reorderQty: 36,
    reorderCostCents: 168000,
  },
  {
    id: 'prod-rabbit-hay',
    name: 'Feno premium',
    priceCents: 3490,
    startQty: 42,
    reorderPoint: 10,
    reorderQty: 30,
    reorderCostCents: 68000,
  },
  {
    id: 'prod-medication-post-consult',
    name: 'Medicacao pos-consulta',
    priceCents: 12990,
    startQty: 40,
    reorderPoint: 10,
    reorderQty: 28,
    reorderCostCents: 186000,
  },
  {
    id: 'prod-toy-rope',
    name: 'Brinquedo corda reforcada',
    priceCents: 3990,
    startQty: 64,
    reorderPoint: 16,
    reorderQty: 48,
    reorderCostCents: 96000,
  },
];

const PRODUCT_BY_ID = new Map(PRODUCTS.map((product) => [product.id, product]));

const RETAIL_CLIENTS: ClientProfile[] = [
  { name: 'Marina', petName: 'Nina', species: 'dog', breed: 'vira-lata caramelo', productId: 'prod-dog-food-sensitive' },
  { name: 'Rafael', petName: 'Mingau', species: 'cat', breed: 'siames misto', productId: 'prod-cat-litter' },
  { name: 'Bianca', petName: 'Thor', species: 'dog', breed: 'golden retriever', productId: 'prod-flea-combo' },
  { name: 'Joao', petName: 'Pipoca', species: 'dog', breed: 'poodle', productId: 'prod-toy-rope' },
  { name: 'Clara', petName: 'Lua', species: 'cat', breed: 'sem raca definida', productId: 'prod-cat-litter' },
];

const CLINIC_CLIENTS: ClientProfile[] = [
  { name: 'Aline', petName: 'Toby', species: 'dog', breed: 'shih-tzu', productId: 'prod-medication-post-consult', reason: 'vomito recorrente' },
  { name: 'Carlos', petName: 'Amora', species: 'cat', breed: 'persa', productId: 'prod-medication-post-consult', reason: 'retorno pos-cirurgico' },
  { name: 'Patricia', petName: 'Bolt', species: 'dog', breed: 'border collie', productId: 'prod-medication-post-consult', reason: 'alergia de pele' },
];

const ADOPTION_CLIENTS: Array<ClientProfile & { petCount: number; approved: boolean }> = [
  { name: 'Renata', petName: 'Luna', species: 'cat', breed: 'filhote sem raca definida', productId: 'prod-cat-litter', petCount: 1, approved: true },
  { name: 'Diego', petName: 'Bento', species: 'dog', breed: 'vira-lata porte medio', productId: 'prod-dog-food-sensitive', petCount: 5, approved: false },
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
    stock.set(product.id, (stock.get(product.id) ?? product.startQty) + delta);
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
        summary: 'Owner chegou antes da equipe, abriu o escritorio e revisou caixa e estoque.',
        metadata: {},
        messages: [
          {
            role: 'owner',
            title: 'Abertura antecipada',
            body: 'Voce chegou antes da equipe. Revise caixa, agenda, estoque baixo e pendencias do WhatsApp.',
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
        summary: 'Veterinario e atendente chegaram para preparar clinica, caixa e prateleiras.',
        metadata: {},
        messages: [
          { role: 'vet', title: 'Inicio de turno', body: 'Prepare sala, agenda e materiais antes da abertura.' },
          { role: 'clerk', title: 'Inicio de caixa', body: 'Confira troco, prateleiras e reservas antes de abrir a loja.' },
          { role: 'owner', title: 'Equipe chegou', body: 'Equipe chegou depois do owner. Confirme escala antes da abertura.' },
        ],
      };
    case 'closing':
      return {
        kind: 'store_closing',
        group: 'schedule',
        actorRole: 'owner',
        severity: 'info',
        amountCents: 0,
        summary: 'Loja fechou para clientes; equipe iniciou fechamento de caixa, clinica e estoque.',
        metadata: {},
        messages: [
          { role: 'clerk', title: 'Fechamento de caixa', body: 'Finalize caixa, organize prateleiras e deixe pendencias para o owner.' },
          { role: 'vet', title: 'Fechamento clinico', body: 'Finalize prontuarios, medicamentos e retornos de amanha.' },
          { role: 'owner', title: 'Fechamento operacional', body: 'Fique ate o ultimo fechamento para revisar caixa, estoque e escala.' },
        ],
      };
    case 'owner_departure':
      return {
        kind: 'owner_departure',
        group: 'schedule',
        actorRole: 'owner',
        severity: 'info',
        amountCents: 0,
        summary: 'Owner foi o ultimo a sair, trancou a loja e deixou o plantao remoto ativo.',
        metadata: {},
        messages: [
          { role: 'owner', title: 'Loja trancada', body: 'Voce saiu por ultimo. O WhatsApp continua recebendo mensagens para o proximo expediente.' },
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
          { role: 'owner', title: 'Plantao remoto', body: 'Loja fechada. Demandas recebidas no WhatsApp ficam registradas para o proximo expediente.' },
        ],
      };
    case 'open':
      return {
        kind: 'store_open',
        group: 'schedule',
        actorRole: 'owner',
        severity: 'info',
        amountCents: 0,
        summary: 'Loja aberta com owner monitorando caixa, equipe, agenda e nivel de estoque.',
        metadata: {},
        messages: [
          { role: 'owner', title: 'Loja aberta', body: 'Acompanhe vendas, clinica, adocao e sinais de estoque baixo ao longo do expediente.' },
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
    summary: `${client.name} comprou ${quantity}x ${product.name} para ${client.petName}, ${client.species === 'dog' ? 'cao' : 'gato'} ${client.breed}.`,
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
        body: `${client.name} comprou ${product.name} para ${client.petName}. O caixa registrou a saida de ${quantity} unidade(s).`,
      },
      {
        role: 'clerk',
        title: 'Venda no caixa',
        body: `Baixe ${quantity} unidade(s) de ${product.name}. Estoque estimado apos venda: ${stockQty - quantity}.`,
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
  const surgery = client.reason?.includes('cirurgico') ?? false;
  return {
    kind: surgery ? 'vet_surgery' : 'vet_consult',
    group: 'clinic',
    actorRole: 'vet',
    severity: surgery ? 'critical' : 'warning',
    amountCents: surgery ? 38000 : 18500,
    summary: `${client.name} trouxe ${client.petName}, ${client.species === 'dog' ? 'cao' : 'gato'} ${client.breed}, para ${client.reason}.`,
    metadata: {
      clientName: client.name,
      petName: client.petName,
      species: client.species,
      breed: client.breed,
      reason: client.reason ?? 'consulta',
      patient: `${client.petName} (${client.breed})`,
      margin: surgery ? 0.35 : 0.42,
      productId: 'prod-medication-post-consult',
      product: 'Medicacao pos-consulta',
      stockDelta: -1,
    },
    messages: [
      {
        role: 'pet_owner',
        title: 'Atendimento veterinario',
        body: `${client.name} deve acompanhar ${client.petName}, levar historico e seguir a orientacao do veterinario.`,
      },
      {
        role: 'vet',
        title: surgery ? 'Procedimento clinico' : 'Consulta prioritaria',
        body: `${client.petName} chegou para ${client.reason}. Registre conduta, medicacao e retorno.`,
      },
      {
        role: 'clerk',
        title: 'Medicacao prescrita',
        body: `Separe medicacao pos-consulta para ${client.name} apos liberacao do veterinario.`,
      },
      {
        role: 'owner',
        title: 'Receita clinica',
        body: `Atendimento de ${client.petName} entrou na agenda clinica com margem positiva e uso de estoque clinico.`,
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
      ? `${client.name} foi aprovado para adotar ${client.petName}, ${client.species === 'dog' ? 'cao' : 'gato'} ${client.breed}.`
      : `${client.name} teve adocao de ${client.petName} pausada por criterio de cuidado e quantidade de pets.`,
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
        title: client.approved ? 'Adocao aprovada' : 'Adocao precisa de revisao',
        body: client.approved
          ? `${client.name} foi aprovado para adotar ${client.petName}. Combine retirada e orientacoes iniciais.`
          : `${client.name} precisa regularizar criterios de bem-estar antes de tentar nova adocao.`,
      },
      {
        role: 'vet',
        title: 'Avaliacao de adocao',
        body: `Finalize checklist tecnico de ${client.petName} e documente o criterio de ${client.name}.`,
      },
      {
        role: 'owner',
        title: 'Funil de adocao',
        body: `Processo de ${client.name} atualizado. Acompanhe aprovacao, bem-estar e carga da equipe.`,
      },
    ],
  };
}

function restockScenarios(product: Product, currentQty: number): OpsScenario[] {
  return [
    {
      kind: 'owner_reorder',
      group: 'delivery_ops',
      actorRole: 'owner',
      severity: 'warning',
      amountCents: 0,
      summary: `Owner identificou estoque baixo de ${product.name} (${currentQty} un.) e autorizou reposicao.`,
      metadata: {
        productId: product.id,
        product: product.name,
        stockBefore: currentQty,
        reorderPoint: product.reorderPoint,
        requestedQty: product.reorderQty,
      },
      messages: [
        {
          role: 'owner',
          title: 'Estoque baixo',
          body: `${product.name} chegou a ${currentQty} unidade(s). Reposicao de ${product.reorderQty} unidade(s) autorizada.`,
        },
        {
          role: 'clerk',
          title: 'Reposicao autorizada',
          body: `Prepare recebimento de ${product.name}; o owner autorizou compra por estoque baixo.`,
        },
      ],
    },
    {
      kind: 'delivery_restock',
      group: 'delivery_ops',
      actorRole: 'delivery',
      severity: 'info',
      amountCents: -product.reorderCostCents,
      summary: `Delivery trouxe ${product.reorderQty} unidades de ${product.name} para recompor estoque.`,
      metadata: {
        productId: product.id,
        product: product.name,
        stockBefore: currentQty,
        stockAfter: currentQty + product.reorderQty,
        stockDelta: product.reorderQty,
        reorderPoint: product.reorderPoint,
        quantity: product.reorderQty,
        route: 'fornecedor-loja',
      },
      messages: [
        {
          role: 'delivery',
          title: 'Entrega de reposicao',
          body: `Busque ${product.reorderQty} unidade(s) de ${product.name} no fornecedor e entregue na doca.`,
        },
        {
          role: 'clerk',
          title: 'Chegada de mercadoria',
          body: `Confira ${product.reorderQty} unidade(s) de ${product.name} no recebimento e atualize prateleira.`,
        },
        {
          role: 'owner',
          title: 'Reposicao entregue',
          body: `${product.name} recompos estoque para ${currentQty + product.reorderQty} unidade(s).`,
        },
      ],
    },
  ];
}

const DEMO_ROLES: Array<{ role: OpsRole; displayName: string }> = [
  { role: 'owner', displayName: 'Owner Demo' },
  { role: 'vet', displayName: 'Vet Demo' },
  { role: 'clerk', displayName: 'Clerk Demo' },
  { role: 'delivery', displayName: 'Delivery Demo' },
  { role: 'pet_owner', displayName: 'Cliente Demo' },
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

function hasAny(message: string, tokens: string[]): boolean {
  return tokens.some((token) => message.includes(token));
}

function inferWhatsAppSimulationRoute(
  normalized: string,
  currentRole: OpsRole | null | undefined,
): { role: OpsRole; targetRole: OpsRole; action: string; reason: string } {
  const mentionedRole = detectRole(normalized);
  const role =
    currentRole ??
    (hasAny(normalized, ['adotar', 'adocao', 'adotante']) ? 'pet_adopter' : hasAny(normalized, ['entrega', 'fornecedor', 'delivery']) ? 'delivery' : 'pet_owner');

  if (mentionedRole && mentionedRole !== role) {
    return {
      role,
      targetRole: mentionedRole,
      action: `mensagem de WhatsApp para ${roleLabel(mentionedRole)}`,
      reason: 'mentioned_role',
    };
  }

  if (hasAny(normalized, ['vomit', 'vomito', 'vomitando', 'diarreia', 'sangue', 'dor', 'cirurgia', 'consulta', 'veterinario', 'veterinaria', 'medicacao'])) {
    return {
      role,
      targetRole: 'vet',
      action: 'pedido veterinario via WhatsApp',
      reason: 'veterinary_need',
    };
  }

  if (hasAny(normalized, ['adotar', 'adocao', 'adotante', 'filhote', 'resgate'])) {
    return {
      role: currentRole ?? 'pet_adopter',
      targetRole: 'vet',
      action: 'pedido de adocao via WhatsApp',
      reason: 'adoption_need',
    };
  }

  if (hasAny(normalized, ['racao', 'areia', 'brinquedo', 'antipulgas', 'feno', 'comprar', 'tem ', 'reserva', 'reservar', 'estoque', 'produto'])) {
    return {
      role,
      targetRole: 'clerk',
      action: 'pedido de produto via WhatsApp',
      reason: 'retail_need',
    };
  }

  if (hasAny(normalized, ['financeiro', 'relatorio', 'caixa', 'contabilidade', 'escala', 'contratar', 'demitir'])) {
    return {
      role,
      targetRole: 'owner',
      action: 'pedido operacional via WhatsApp',
      reason: 'owner_ops_need',
    };
  }

  return {
    role,
    targetRole: role === 'owner' ? 'clerk' : 'owner',
    action: 'mensagem livre de WhatsApp entrou na simulacao',
    reason: 'general_message',
  };
}

function roleOptionsText(): string {
  return 'owner, vet, clerk, delivery, cliente ou adotante';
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
    `Para entrar na simulacao, envie "quero ser owner", "quero ser vet", "quero ser clerk", "quero ser delivery", "quero ser cliente" ou "quero ser adotante". Papeis: ${roleOptionsText()}.`,
    'Depois use "status" para ver seu papel, "inbox" para ler tarefas, "simular agora" para gerar eventos, "relatorio financeiro" para ver a loja, "trocar para ..." para mudar e "sair" para parar.',
    'Fora desses comandos, pode conversar normalmente: estoque, reserva de produtos, triagem veterinaria, consultas e adocao.',
  ].join('\n');
}

function formatStatusReply(subscription: RoleSubscription | null): string {
  if (!subscription) {
    return [
      'Este WhatsApp ainda nao tem papel ativo na simulacao.',
      'Envie "quero ser owner", "quero ser vet", "quero ser clerk", "quero ser delivery", "quero ser cliente" ou "quero ser adotante".',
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
    metadata?: Record<string, unknown>;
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

  async recordWhatsAppInteraction(message: string, context: RoleContext = contextFromEnv()): Promise<{ event: OpsEvent; messages: OpsRoleMessage[] }> {
    const cleanMessage = message.trim();
    const normalized = normalizeText(cleanMessage);
    const recent = context.messageId ? await this.store.listRecentEvents(50) : [];
    const existing = recent.find((event) => event.kind === 'player_action' && event.metadata.whatsappMessageId === context.messageId);
    if (existing) return { event: existing, messages: [] };

    const subscription = context.chatId ? await this.store.findSubscriptionByChat(context.chatId) : null;
    const inferred = inferWhatsAppSimulationRoute(normalized, subscription?.role);
    const displayName = context.displayName?.trim() || subscription?.displayName?.trim() || roleLabel(inferred.role);
    return this.recordPlayerAction({
      role: inferred.role,
      actorName: displayName,
      action: inferred.action,
      message: cleanMessage,
      targetRole: inferred.targetRole,
      metadata: {
        source: 'whatsapp',
        channel: 'whatsapp',
        clientName: displayName,
        whatsappMessageId: context.messageId ?? '',
        whatsappChatId: context.chatId ?? '',
        whatsappInstanceId: context.instanceId ?? '',
        phone: context.phone ?? '',
        routeReason: inferred.reason,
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

    const simulation = await this.recordWhatsAppInteraction(message, context);
    return {
      handled: false,
      action: 'unknown',
      reply: 'Nao identifiquei um comando da simulacao. Envie "ajuda" para ver os comandos ou faca uma pergunta normal sobre pet shop, adocao ou veterinaria.',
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

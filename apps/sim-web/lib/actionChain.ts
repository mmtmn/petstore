export type Role = 'owner' | 'vet' | 'clerk' | 'delivery' | 'pet_owner' | 'pet_adopter';
export type EventGroup = 'schedule' | 'retail_inventory' | 'clinic' | 'adoption' | 'delivery_ops' | 'manual';

export interface NullableString {
  String: string;
  Valid: boolean;
}

export interface Actor {
  id: string;
  role: Role;
  name: string;
  sprite: Role;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  status: string;
}

export interface EventItem {
  id: string;
  kind: string;
  actorRole?: NullableString;
  severity: string;
  amountCents: number;
  summary: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface SimClock {
  day: number;
  hour: number;
  minute: number;
  label: string;
  phase: string;
  storeOpen: boolean;
}

export interface SimState {
  events: EventItem[];
  actors: Actor[];
  clock: SimClock;
  generatedAt: string;
}

export interface ActionStep {
  id: string;
  group: EventGroup;
  kind: string;
  title: string;
  summary: string;
  event: EventItem;
  actorRole: Role | undefined;
  targetRole: Role | undefined;
}

export interface ActionChain {
  key: string;
  storageKey: string;
  label: string;
  steps: ActionStep[];
  totalMs: number;
  autoAdvance: boolean;
}

export const STEP_MS = 6200;
export const END_PAUSE_MS = 1200;
const WHATSAPP_HIGHLIGHT_MS = 45_000;

export const roles: Role[] = ['owner', 'vet', 'clerk', 'delivery', 'pet_owner', 'pet_adopter'];

const groupOrder: Record<EventGroup, number> = {
  schedule: 0,
  retail_inventory: 1,
  delivery_ops: 2,
  clinic: 3,
  adoption: 4,
  manual: 5,
};

export function eventGroup(event: EventItem): EventGroup {
  const group = event.metadata.group;
  if (group === 'schedule' || group === 'retail_inventory' || group === 'clinic' || group === 'adoption' || group === 'delivery_ops') {
    return group;
  }
  return 'manual';
}

function eventSequence(event: EventItem): number {
  const sequence = event.metadata.sequence;
  return typeof sequence === 'number' ? sequence : groupOrder[eventGroup(event)];
}

function eventTickId(event: EventItem): string | null {
  const tickId = event.metadata.tickId;
  return typeof tickId === 'string' ? tickId : null;
}

function eventTickLabel(event: EventItem): string {
  const tickNumber = event.metadata.tickNumber;
  if (typeof tickNumber === 'number') return `tick ${tickNumber}`;
  return event.kind === 'player_action' ? 'ação humana' : 'evento manual';
}

function eventCreatedEpoch(event: EventItem | undefined): number {
  if (!event) return Number.NEGATIVE_INFINITY;
  const epoch = Date.parse(event.createdAt);
  return Number.isFinite(epoch) ? epoch : Number.NEGATIVE_INFINITY;
}

function isActionableWhatsAppEvent(event: EventItem): boolean {
  if (event.kind !== 'player_action' || event.metadata.source !== 'whatsapp') return false;

  const journey = event.metadata.journey;
  const pendingQuestion = event.metadata.pendingQuestion;
  const routeReason = event.metadata.routeReason;
  if (journey === 'retail_order' || journey === 'vet_visit' || journey === 'adoption') return true;
  if (pendingQuestion === 'pickup_time' || pendingQuestion === 'appointment_time' || pendingQuestion === 'adoption_details') return true;
  return (
    routeReason === 'retail_need' ||
    routeReason === 'retail_pickup_scheduled' ||
    routeReason === 'pickup_after_hours' ||
    routeReason === 'veterinary_need' ||
    routeReason === 'vet_visit_scheduled' ||
    routeReason === 'appointment_after_hours' ||
    routeReason === 'adoption_need'
  );
}

function eventActorRole(event: EventItem): Role | undefined {
  const role = event.actorRole?.Valid ? event.actorRole.String : undefined;
  return roles.includes(role as Role) ? (role as Role) : undefined;
}

function eventTargetRole(event: EventItem): Role | undefined {
  const role = event.metadata.targetRole;
  return roles.includes(role as Role) ? (role as Role) : undefined;
}

function chainTitle(event: EventItem): string {
  if (event.metadata.source === 'whatsapp') {
    if (event.metadata.outsideBusinessHours) return 'WhatsApp: fora do expediente';
    if (event.metadata.journey === 'retail_order') return event.metadata.scheduledTime ? 'WhatsApp: retirada agendada' : 'WhatsApp: pedido de produto';
    if (event.metadata.journey === 'vet_visit') return event.metadata.scheduledTime ? 'WhatsApp: consulta agendada' : 'WhatsApp: pedido veterinário';
    if (event.metadata.journey === 'adoption') return 'WhatsApp: triagem de adoção';
    return 'WhatsApp interagiu com a loja';
  }
  switch (eventGroup(event)) {
    case 'schedule':
      if (event.kind === 'owner_arrival') return 'Proprietário abre a loja';
      if (event.kind === 'staff_arrival') return 'Equipe chega';
      if (event.kind === 'store_closing') return 'Fechamento';
      if (event.kind === 'owner_departure') return 'Proprietário sai por último';
      if (event.kind === 'store_closed') return 'Loja fechada';
      return 'Loja aberta';
    case 'delivery_ops':
      if (event.kind === 'owner_reorder') return 'Proprietário autoriza reposição';
      if (event.kind === 'delivery_restock') return 'Entrega de estoque';
      if (event.kind === 'staff_schedule_risk') return 'Proprietário ajusta escala';
      if (event.kind === 'delivery_late') return 'Entrega atrasada';
      return 'Entrega no estoque';
    case 'retail_inventory':
      if (event.kind === 'inventory_shrinkage') return 'Conferência de estoque';
      return 'Compra no caixa';
    case 'clinic':
      if (event.kind === 'vet_surgery') return 'Procedimento veterinário';
      return 'Consulta veterinária';
    case 'adoption':
      if (event.kind === 'adoption_approved') return 'Adoção aprovada';
      if (event.kind === 'adopter_rejected') return 'Adoção pausada';
      return 'Triagem de adoção';
    case 'manual':
      if (event.metadata.source === 'whatsapp') return 'WhatsApp interagiu com a loja';
      return 'Interação humana';
  }
}

export function buildActionChain(state: SimState | null): ActionChain {
  if (!state?.events.length) {
    return { key: 'empty', storageKey: 'empty', label: 'aguardando eventos', steps: [], totalMs: STEP_MS, autoAdvance: false };
  }

  const fallbackLatest = state.events[0]!;
  const latestTickEvent = state.events.find((event) => eventTickId(event));
  const recentWhatsAppEvent = state.events.find((event) => {
    if (!isActionableWhatsAppEvent(event)) return false;
    const ageMs = Date.now() - Date.parse(event.createdAt);
    return Number.isFinite(ageMs) && ageMs < WHATSAPP_HIGHLIGHT_MS;
  });
  const latest =
    recentWhatsAppEvent && eventCreatedEpoch(recentWhatsAppEvent) >= eventCreatedEpoch(latestTickEvent)
      ? recentWhatsAppEvent
      : latestTickEvent ?? fallbackLatest;
  const latestTick = eventTickId(latest);
  const selected = latestTick ? state.events.filter((event) => eventTickId(event) === latestTick) : [latest];
  const steps = selected
    .map<ActionStep>((event) => ({
      id: event.id,
      group: eventGroup(event),
      kind: event.kind,
      title: chainTitle(event),
      summary: event.summary,
      event,
      actorRole: eventActorRole(event),
      targetRole: eventTargetRole(event),
    }))
    .sort((left, right) => eventSequence(left.event) - eventSequence(right.event));

  const key = latestTick ?? `event-${latest.id}`;
  const storageKey = `${key}:${steps.map((step) => step.id).join(':')}`;
  return {
    key,
    storageKey,
    label: latestTick ?? eventTickLabel(latest),
    steps,
    totalMs: Math.max(1, steps.length) * STEP_MS + END_PAUSE_MS,
    autoAdvance: true,
  };
}

'use client';

import { useEffect, useRef } from 'react';

type Role = 'owner' | 'vet' | 'clerk' | 'delivery' | 'pet_owner' | 'pet_adopter';
type EventGroup = 'schedule' | 'retail_inventory' | 'clinic' | 'adoption' | 'delivery_ops' | 'manual';
type PetKind = 'dog' | 'cat';

interface NullableString {
  String: string;
  Valid: boolean;
}

interface Actor {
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

interface EventItem {
  id: string;
  kind: string;
  actorRole?: NullableString;
  severity: string;
  amountCents: number;
  summary: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

interface SimState {
  events: EventItem[];
  actors: Actor[];
  clock: SimClock;
  generatedAt: string;
}

interface SimClock {
  day: number;
  hour: number;
  minute: number;
  label: string;
  phase: string;
  storeOpen: boolean;
}

interface RuntimeActor {
  x: number;
  y: number;
  previousX: number;
  previousY: number;
}

interface DrawableActor {
  actor: Actor;
  runtime: RuntimeActor;
  point: Point;
}

interface ActionStep {
  id: string;
  group: EventGroup;
  kind: string;
  title: string;
  summary: string;
  event: EventItem;
  actorRole?: Role;
  targetRole?: Role;
}

interface ActionChain {
  key: string;
  storageKey: string;
  label: string;
  steps: ActionStep[];
  totalMs: number;
  autoAdvance: boolean;
}

type Point = { x: number; y: number };

const WORLD_WIDTH = 960;
const WORLD_HEIGHT = 540;
const CANVAS_LABEL_PADDING = 12;
const STEP_MS = 5200;
const END_PAUSE_MS = 900;
const TAU = Math.PI * 2;
const CHAIN_START_STORAGE_KEY = 'petcare.sim.chainStart.v1';

const roles: Role[] = ['owner', 'vet', 'clerk', 'delivery', 'pet_owner', 'pet_adopter'];

const roleLabels: Record<Role, string> = {
  owner: 'Proprietário',
  vet: 'Veterinário',
  clerk: 'Atendente',
  delivery: 'Entregador',
  pet_owner: 'Responsável',
  pet_adopter: 'Adotante',
};

const roleHome: Record<Role, Point> = {
  owner: { x: 346, y: 222 },
  vet: { x: 604, y: 286 },
  clerk: { x: 330, y: 400 },
  delivery: { x: 118, y: 424 },
  pet_owner: { x: 1010, y: 430 },
  pet_adopter: { x: 1010, y: 318 },
};

const zones = {
  outsideLeft: { x: 56, y: 462 },
  roadToDoor: { x: 500, y: 462 },
  roadRight: { x: 900, y: 430 },
  truckApproach: { x: 118, y: 462 },
  curbside: { x: 486, y: 432 },
  receiving: { x: 548, y: 386 },
  entrance: { x: 500, y: 430 },
  lobby: { x: 502, y: 386 },
  centralHall: { x: 502, y: 318 },
  shopAisle: { x: 386, y: 404 },
  officeDoor: { x: 392, y: 252 },
  ownerDesk: { x: 346, y: 222 },
  counter: { x: 330, y: 400 },
  retailShelf: { x: 416, y: 398 },
  stockAisle: { x: 620, y: 386 },
  stock: { x: 654, y: 386 },
  clinicDoor: { x: 532, y: 306 },
  examTable: { x: 604, y: 286 },
  adoptionDoor: { x: 858, y: 306 },
  adoptionDesk: { x: 760, y: 198 },
  adoptionPen: { x: 790, y: 284 },
  exitRight: { x: 1010, y: 430 },
};

const groupOrder: Record<EventGroup, number> = {
  schedule: 0,
  retail_inventory: 1,
  delivery_ops: 2,
  clinic: 3,
  adoption: 4,
  manual: 5,
};

type ActorPalette = { shirt: string; pants: string; hair: string; accent: string };

const roleColors: Record<Role, ActorPalette> = {
  owner: { shirt: '#dcae38', pants: '#35475f', hair: '#3b2b22', accent: '#fffdfa' },
  vet: { shirt: '#f6f7f5', pants: '#4f6f8f', hair: '#242936', accent: '#74b9d8' },
  clerk: { shirt: '#62b8aa', pants: '#414b60', hair: '#9f6b29', accent: '#f2c057' },
  delivery: { shirt: '#4f66c1', pants: '#30394f', hair: '#2c2a2b', accent: '#d68b3d' },
  pet_owner: { shirt: '#df7c47', pants: '#4a3d57', hair: '#c88d35', accent: '#78b6cf' },
  pet_adopter: { shirt: '#9c6ac0', pants: '#364a62', hair: '#1f2430', accent: '#f0d36a' },
};

const customerPalettes: ActorPalette[] = [
  { shirt: '#df7c47', pants: '#4a3d57', hair: '#c88d35', accent: '#78b6cf' },
  { shirt: '#6dc0d5', pants: '#3b4964', hair: '#2f2823', accent: '#f2c057' },
  { shirt: '#7eb489', pants: '#4a3d57', hair: '#6b4329', accent: '#fffdfa' },
  { shirt: '#d46d8f', pants: '#35475f', hair: '#1f2430', accent: '#f6d79c' },
  { shirt: '#b48a4d', pants: '#414b60', hair: '#9f6b29', accent: '#8ecae6' },
];

const adoptablePets: Array<{ name: string; kind: PetKind; point: Point }> = [
  { name: 'Luna', kind: 'cat', point: { x: 760, y: 262 } },
  { name: 'Bento', kind: 'dog', point: { x: 826, y: 270 } },
  { name: 'Milo', kind: 'cat', point: { x: 804, y: 222 } },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function smooth(value: number): number {
  const next = clamp(value, 0, 1);
  return next * next * (3 - 2 * next);
}

function lerp(start: number, end: number, amount: number): number {
  return start + (end - start) * amount;
}

function mixPoint(start: Point, end: Point, amount: number): Point {
  const next = smooth(amount);
  return { x: lerp(start.x, end.x, next), y: lerp(start.y, end.y, next) };
}

function walkRoute(points: Point[], amount: number): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0]!;

  const distances = points.slice(1).map((point, index) => {
    const previous = points[index]!;
    return Math.max(1, Math.hypot(point.x - previous.x, point.y - previous.y));
  });
  const total = distances.reduce((sum, distance) => sum + distance, 0);
  let traveled = clamp(amount, 0, 1) * total;

  for (let index = 0; index < distances.length; index += 1) {
    const distance = distances[index]!;
    if (traveled <= distance) return mixPoint(points[index]!, points[index + 1]!, traveled / distance);
    traveled -= distance;
  }

  return points[points.length - 1]!;
}

function reverseRoute(points: Point[]): Point[] {
  return [...points].reverse();
}

function routeFromRightToEntrance(): Point[] {
  return [zones.exitRight, zones.roadRight, zones.entrance];
}

function routeFromHomeToLobby(role: Role, destination: Point): Point[] {
  if (role === 'owner') return [roleHome.owner, zones.officeDoor, zones.centralHall, destination];
  if (role === 'vet') return [roleHome.vet, zones.clinicDoor, zones.centralHall, destination];
  if (role === 'clerk') return [roleHome.clerk, zones.shopAisle, zones.lobby, destination];
  if (role === 'delivery') return [zones.truckApproach, zones.curbside, zones.entrance, zones.lobby, destination];
  if (role === 'pet_adopter') return [zones.exitRight, zones.adoptionDoor, zones.centralHall, destination];
  return [zones.exitRight, zones.roadRight, zones.entrance, zones.lobby, destination];
}

function labelBox(x: number, y: number, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const safeWidth = Math.min(width, WORLD_WIDTH - CANVAS_LABEL_PADDING * 2);
  return {
    x: clamp(x, CANVAS_LABEL_PADDING, WORLD_WIDTH - safeWidth - CANVAS_LABEL_PADDING),
    y: clamp(y, CANVAS_LABEL_PADDING, WORLD_HEIGHT - height - CANVAS_LABEL_PADDING),
    width: safeWidth,
    height,
  };
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function resolveActorOverlap(actors: Actor[], positions: Record<string, RuntimeActor>, step: ActionStep | null, deliveryDriving: boolean): DrawableActor[] {
  const drawable = actors.flatMap((actor): DrawableActor[] => {
    const runtime = positions[actor.id];
    if (!runtime || !actorVisible(actor, step) || (actor.role === 'delivery' && deliveryDriving)) return [];
    return [{ actor, runtime, point: { x: runtime.x, y: runtime.y } }];
  });

  for (let pass = 0; pass < 5; pass += 1) {
    for (let leftIndex = 0; leftIndex < drawable.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < drawable.length; rightIndex += 1) {
        const left = drawable[leftIndex];
        const right = drawable[rightIndex];
        const dx = right.point.x - left.point.x;
        const dy = right.point.y - left.point.y;
        const normalizedX = dx / 46;
        const normalizedY = dy / 34;
        const distance = Math.hypot(normalizedX, normalizedY);
        if (distance >= 1) continue;

        const fallbackAngle = ((hashString(`${left.actor.role}:${right.actor.role}`) % 360) / 360) * TAU;
        const angle = distance > 0.001 ? Math.atan2(dy / 34, dx / 46) : fallbackAngle;
        const push = (1 - distance) * 12 + 2;
        const pushX = Math.cos(angle) * push;
        const pushY = Math.sin(angle) * push * 0.72;
        left.point.x -= pushX;
        left.point.y -= pushY;
        right.point.x += pushX;
        right.point.y += pushY;
      }
    }
  }

  return drawable.map((item) => ({
    ...item,
    point: {
      x: clamp(item.point.x, 34, WORLD_WIDTH - 34),
      y: clamp(item.point.y, 92, WORLD_HEIGHT - 42),
    },
  }));
}

function eventGroup(event: EventItem): EventGroup {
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

function eventActorRole(event: EventItem): Role | undefined {
  const role = event.actorRole?.Valid ? event.actorRole.String : undefined;
  return roles.includes(role as Role) ? (role as Role) : undefined;
}

function eventTargetRole(event: EventItem): Role | undefined {
  const role = event.metadata.targetRole;
  return roles.includes(role as Role) ? (role as Role) : undefined;
}

function metadataText(event: EventItem | undefined, key: string): string | null {
  const value = event?.metadata[key];
  return typeof value === 'string' && value.trim() ? value : null;
}

function metadataPetKind(event: EventItem | undefined): PetKind {
  const species = metadataText(event, 'species');
  if (species === 'cat') return 'cat';
  if (species === 'dog') return 'dog';
  const petName = metadataText(event, 'petName');
  if (petName) return adoptablePets.find((pet) => pet.name === petName)?.kind ?? (hashString(petName) % 3 === 0 ? 'cat' : 'dog');
  const seed = metadataText(event, 'clientName') ?? event?.id ?? 'animal';
  return hashString(seed) % 4 === 0 ? 'cat' : 'dog';
}

function actorLabel(actor: Actor, step: ActionStep | null): string {
  if (actor.role === 'pet_owner') return metadataText(step?.event, 'clientName') ?? 'Responsável';
  if (actor.role === 'pet_adopter') return metadataText(step?.event, 'clientName') ?? 'Adotante';
  return roleLabels[actor.role];
}

function actorPalette(actor: Actor, event: EventItem | undefined): ActorPalette {
  if (actor.role !== 'pet_owner' && actor.role !== 'pet_adopter') return roleColors[actor.role];
  const seed = metadataText(event, 'spriteSeed') ?? metadataText(event, 'customerKey') ?? metadataText(event, 'clientName') ?? actor.id;
  return customerPalettes[hashString(seed) % customerPalettes.length]!;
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

function buildActionChain(state: SimState | null): ActionChain {
  if (!state?.events.length) {
    return { key: 'empty', storageKey: 'empty', label: 'aguardando eventos', steps: [], totalMs: STEP_MS, autoAdvance: false };
  }

  const recentWhatsAppEvent = state.events.find((event) => {
    if (event.kind !== 'player_action' || event.metadata.source !== 'whatsapp') return false;
    const ageMs = Date.now() - Date.parse(event.createdAt);
    return Number.isFinite(ageMs) && ageMs < 45_000;
  });
  const latest = recentWhatsAppEvent ?? state.events[0];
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
    autoAdvance: steps.every((step) => step.event.kind !== 'player_action'),
  };
}

function chainCreatedAtEpoch(chain: ActionChain): number | null {
  const epochs = chain.steps
    .map((step) => Date.parse(step.event.createdAt))
    .filter((epoch) => Number.isFinite(epoch));
  if (epochs.length === 0) return null;
  return Math.min(...epochs);
}

function readStoredChainStart(storageKey: string): number | null {
  try {
    const raw = window.localStorage.getItem(CHAIN_START_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { storageKey?: unknown; startedAtEpoch?: unknown };
    if (parsed.storageKey !== storageKey || typeof parsed.startedAtEpoch !== 'number') return null;
    return Number.isFinite(parsed.startedAtEpoch) ? parsed.startedAtEpoch : null;
  } catch {
    return null;
  }
}

function writeStoredChainStart(storageKey: string, startedAtEpoch: number): void {
  try {
    window.localStorage.setItem(CHAIN_START_STORAGE_KEY, JSON.stringify({ storageKey, startedAtEpoch }));
  } catch {
    // localStorage may be unavailable in private modes; the event timestamp fallback still works.
  }
}

function chainStartedAtPerformance(chain: ActionChain, now: number): number {
  const nowEpoch = Date.now();
  const fallbackEpoch = chainCreatedAtEpoch(chain) ?? nowEpoch;
  const storedEpoch = readStoredChainStart(chain.storageKey);
  const startedAtEpoch = storedEpoch ?? fallbackEpoch;
  writeStoredChainStart(chain.storageKey, startedAtEpoch);
  return now - Math.max(0, nowEpoch - startedAtEpoch);
}

function actorsForState(state: SimState | null): Actor[] {
  const byRole = new Map<Role, Actor>();
  for (const actor of state?.actors ?? []) {
    if (roles.includes(actor.role) && !byRole.has(actor.role)) {
      byRole.set(actor.role, actor);
    }
  }

  return roles.map((role) => {
    const existing = byRole.get(role);
    if (existing) return existing;
    return {
      id: `npc-${role}`,
      role,
      name: roleLabels[role],
      sprite: role,
      x: 0,
      y: 0,
      targetX: 0,
      targetY: 0,
      status: 'npc',
    };
  });
}

function setupCanvas(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D): void {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.floor(WORLD_WIDTH * ratio);
  const height = Math.floor(WORLD_HEIGHT * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.imageSmoothingEnabled = false;
}

function drawPixelRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  stroke = '#202733',
  lineWidth = 4,
): void {
  context.fillStyle = fill;
  context.fillRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
  context.strokeStyle = stroke;
  context.lineWidth = lineWidth;
  context.strokeRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
}

function drawLabel(context: CanvasRenderingContext2D, label: string, x: number, y: number, width?: number): void {
  const box = labelBox(x, y, width ?? Math.max(50, label.length * 8 + 16), 22);
  context.fillStyle = '#fffdfa';
  context.strokeStyle = '#202733';
  context.lineWidth = 3;
  context.fillRect(Math.round(box.x), Math.round(box.y), box.width, 22);
  context.strokeRect(Math.round(box.x), Math.round(box.y), box.width, 22);
  context.fillStyle = '#202733';
  context.font = '11px ui-monospace, monospace';
  context.fillText(label, Math.round(box.x + 8), Math.round(box.y + 15), box.width - 14);
}

function drawTinyLabel(context: CanvasRenderingContext2D, label: string, x: number, y: number, width?: number): void {
  const box = labelBox(x, y, width ?? Math.max(42, label.length * 7 + 12), 18);
  context.fillStyle = '#fffdfa';
  context.strokeStyle = '#202733';
  context.lineWidth = 3;
  context.fillRect(Math.round(box.x), Math.round(box.y), box.width, 18);
  context.strokeRect(Math.round(box.x), Math.round(box.y), box.width, 18);
  context.fillStyle = '#202733';
  context.font = '10px ui-monospace, monospace';
  context.fillText(label, Math.round(box.x + 7), Math.round(box.y + 13), box.width - 12);
}

function drawRoom(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  label: string,
): void {
  context.fillStyle = fill;
  context.fillRect(x, y, width, height);
  context.strokeStyle = '#202733';
  context.lineWidth = 4;
  context.strokeRect(x, y, width, height);
  drawTinyLabel(context, label, x + 10, y + 10);
}

function drawShelf(context: CanvasRenderingContext2D, x: number, y: number): void {
  drawPixelRect(context, x, y, 78, 54, '#8f5f37', '#202733', 3);
  context.fillStyle = '#f2c057';
  context.fillRect(x + 10, y + 10, 14, 15);
  context.fillStyle = '#7eb489';
  context.fillRect(x + 30, y + 10, 14, 15);
  context.fillStyle = '#b56d8f';
  context.fillRect(x + 50, y + 10, 14, 15);
  context.fillStyle = '#f6d79c';
  context.fillRect(x + 12, y + 34, 46, 10);
}

function drawMap(context: CanvasRenderingContext2D, now: number, clock: SimClock | null): void {
  const closed = clock ? !clock.storeOpen : false;
  const night = clock ? clock.hour >= 20 || clock.hour < 7 : false;
  context.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  context.fillStyle = night ? '#314b55' : '#76b86d';
  context.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  for (let y = 0; y < WORLD_HEIGHT; y += 32) {
    for (let x = 0; x < WORLD_WIDTH; x += 32) {
      context.fillStyle = (x / 32 + y / 32) % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(18,84,50,0.06)';
      context.fillRect(x, y, 32, 32);
    }
  }

  drawPixelRect(context, 0, 426, WORLD_WIDTH, 76, '#676d75');
  context.fillStyle = '#d9d1bd';
  context.fillRect(470, 426, 60, 54);
  context.fillStyle = '#f5f1df';
  for (let x = 14; x < WORLD_WIDTH; x += 60) {
    context.fillRect(x, 462, 32, 5);
  }

  context.fillStyle = '#543446';
  context.beginPath();
  context.moveTo(112, 74);
  context.lineTo(498, 28);
  context.lineTo(878, 74);
  context.closePath();
  context.fill();
  context.strokeStyle = '#202733';
  context.lineWidth = 5;
  context.stroke();

  drawPixelRect(context, 112, 74, 766, 354, closed ? '#b9aa82' : '#d8ba75');
  context.fillStyle = '#f0d58d';
  for (let x = 132; x < 856; x += 42) {
    context.fillRect(x, 94, 3, 314);
  }
  for (let y = 96; y < 412; y += 42) {
    context.fillRect(128, y, 732, 3);
  }

  drawRoom(context, 136, 106, 246, 142, '#d47754', 'Escritório');
  drawRoom(context, 136, 268, 300, 136, '#dfad45', 'Loja');
  drawRoom(context, 466, 106, 216, 186, '#6c9dcc', 'Clínica');
  drawRoom(context, 704, 106, 150, 186, '#9c77bd', 'Adoção');
  drawRoom(context, 466, 312, 388, 92, '#b7a56e', 'Estoque');

  drawPixelRect(context, 470, 386, 60, 42, closed ? '#9b8d76' : '#d9e4ee');
  context.fillStyle = closed ? '#6f747b' : '#8ecae6';
  context.fillRect(478, 394, 20, 34);
  context.fillRect(502, 394, 20, 34);
  context.strokeStyle = '#202733';
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(500, 392);
  context.lineTo(500, 428);
  context.stroke();
  drawTinyLabel(context, 'Entrada', 464, 362, 74);

  context.fillStyle = '#202733';
  context.font = '20px ui-monospace, monospace';
  context.fillText('PETCARE', 430, 64);

  drawPixelRect(context, 236, 190, 84, 48, '#7c4d36', '#202733', 3);
  drawPixelRect(context, 250, 138, 86, 24, '#f5f1df', '#202733', 3);
  drawPixelRect(context, 256, 330, 110, 42, '#734d36', '#202733', 3);
  drawPixelRect(context, 270, 374, 72, 24, '#f6d79c', '#202733', 3);
  drawShelf(context, 382, 330);
  drawPixelRect(context, 546, 198, 100, 52, '#f6f0df', '#202733', 3);
  drawPixelRect(context, 532, 260, 76, 26, '#83bfd5', '#202733', 3);
  drawPixelRect(context, 724, 140, 94, 38, '#f5f1df', '#202733', 3);
  drawPixelRect(context, 720, 226, 106, 48, '#7a5b94', '#202733', 3);
  drawPixelRect(context, 690, 332, 120, 36, '#8f5f37', '#202733', 3);
  drawPixelRect(context, 814, 332, 30, 30, '#d68b3d', '#202733', 3);
  drawPixelRect(context, 758, 372, 30, 25, '#d68b3d', '#202733', 3);

  const blink = Math.floor(now / 360) % 2 === 0;
  context.fillStyle = closed ? '#6f747b' : blink ? '#f2c057' : '#ffe7a1';
  context.fillRect(578, 210, 12, 12);
  context.fillRect(304, 342, 12, 12);
  context.fillRect(782, 240, 12, 12);

  drawLabel(context, closed ? 'FECHADO' : 'ABERTO', 520, 48, 78);

  if (night) {
    context.fillStyle = 'rgba(17, 25, 45, 0.34)';
    context.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    context.fillStyle = '#f5f1df';
    context.beginPath();
    context.arc(896, 44, 22, 0, TAU);
    context.fill();
  }
}

function drawTruck(context: CanvasRenderingContext2D, x: number, y: number, packages: boolean, driverVisible: boolean): void {
  context.fillStyle = 'rgba(32,39,51,0.25)';
  context.fillRect(x - 44, y + 25, 116, 10);
  drawPixelRect(context, x - 42, y - 18, 78, 38, '#4f66c1', '#202733', 4);
  drawPixelRect(context, x + 32, y - 8, 38, 28, '#d9e4ee', '#202733', 4);
  context.fillStyle = '#8ecae6';
  context.fillRect(x + 40, y - 1, 18, 12);
  if (driverVisible) {
    context.fillStyle = '#eec39a';
    context.fillRect(x + 45, y - 5, 10, 10);
    context.fillStyle = '#2c2a2b';
    context.fillRect(x + 44, y - 8, 12, 4);
  }
  context.fillStyle = '#d68b3d';
  if (packages) {
    context.fillRect(x - 28, y - 8, 18, 18);
    context.fillRect(x - 6, y - 12, 18, 22);
  }
  context.fillStyle = '#202733';
  context.beginPath();
  context.arc(x - 20, y + 22, 10, 0, TAU);
  context.arc(x + 48, y + 22, 10, 0, TAU);
  context.fill();
  context.fillStyle = '#f5f1df';
  context.beginPath();
  context.arc(x - 20, y + 22, 4, 0, TAU);
  context.arc(x + 48, y + 22, 4, 0, TAU);
  context.fill();
}

function truckPosition(step: ActionStep | null, progress: number): Point {
  if (step?.kind !== 'delivery_restock') {
    return { x: 126, y: 462 };
  }
  if (progress < 0.32) {
    return mixPoint({ x: -54, y: 462 }, zones.truckApproach, progress / 0.32);
  }
  if (progress < 0.78) return zones.truckApproach;
  return mixPoint(zones.truckApproach, { x: -54, y: 462 }, (progress - 0.78) / 0.22);
}

function roleTarget(role: Role, step: ActionStep | null, progress: number, now: number): Point {
  if (!step) {
    return idlePoint(roleHome[role], role, now);
  }

  if (step.group === 'schedule') {
    const home =
      role === 'pet_owner' || role === 'pet_adopter' ? { x: 1000, y: roleHome[role].y } : role === 'delivery' ? { x: -90, y: 462 } : { x: 52, y: 462 };
    if (step.kind === 'owner_arrival') {
      if (role === 'owner') return walkRoute([zones.outsideLeft, zones.roadToDoor, zones.entrance, zones.lobby, zones.centralHall, zones.officeDoor, zones.ownerDesk], progress);
      return home;
    }
    if (step.kind === 'staff_arrival') {
      if (role === 'owner') return idlePoint(zones.ownerDesk, role, now);
      if (role === 'vet') return walkRoute([zones.outsideLeft, zones.roadToDoor, zones.entrance, zones.lobby, zones.centralHall, zones.clinicDoor, zones.examTable], progress);
      if (role === 'clerk') return walkRoute([zones.outsideLeft, zones.roadToDoor, zones.entrance, zones.lobby, zones.shopAisle, zones.counter], progress);
      return home;
    }
    if (step.kind === 'store_open') {
      if (role === 'owner') return idlePoint(zones.ownerDesk, role, now);
      if (role === 'vet') return idlePoint(zones.examTable, role, now);
      if (role === 'clerk') return idlePoint(zones.counter, role, now);
      return home;
    }
    if (step.kind === 'store_closing') {
      if (role === 'owner') return idlePoint(zones.ownerDesk, role, now);
      if (role === 'vet') return walkRoute(reverseRoute([zones.outsideLeft, zones.roadToDoor, zones.entrance, zones.lobby, zones.centralHall, zones.clinicDoor, zones.examTable]), progress);
      if (role === 'clerk') return walkRoute(reverseRoute([zones.outsideLeft, zones.roadToDoor, zones.entrance, zones.lobby, zones.shopAisle, zones.counter]), progress);
      return home;
    }
    if (step.kind === 'owner_departure') {
      if (role === 'owner') return walkRoute(reverseRoute([zones.outsideLeft, zones.roadToDoor, zones.entrance, zones.lobby, zones.centralHall, zones.officeDoor, zones.ownerDesk]), progress);
      return home;
    }
    return home;
  }

  if (step.group === 'delivery_ops') {
    if (role === 'delivery') {
      if (step.kind === 'owner_reorder') return { x: -80, y: 462 };
      if (progress < 0.35) return truckPosition(step, progress);
      if (progress < 0.52) return walkRoute([zones.truckApproach, zones.curbside], (progress - 0.35) / 0.17);
      if (progress < 0.76) return walkRoute([zones.curbside, zones.entrance, zones.lobby, zones.receiving, zones.stock], (progress - 0.52) / 0.24);
      if (progress < 0.88) return walkRoute(reverseRoute([zones.truckApproach, zones.curbside, zones.entrance, zones.lobby, zones.receiving, zones.stock]), (progress - 0.76) / 0.12);
      return truckPosition(step, progress);
    }
    if (role === 'owner') {
      if (step.kind === 'owner_reorder') return walkRoute([zones.ownerDesk, zones.officeDoor, zones.centralHall, zones.lobby, zones.receiving, zones.stock], progress);
      return progress < 0.48 ? idlePoint(zones.ownerDesk, role, now) : walkRoute([zones.ownerDesk, zones.officeDoor, zones.centralHall, zones.lobby, zones.receiving], (progress - 0.48) / 0.52);
    }
    if (role === 'clerk') {
      if (step.kind === 'owner_reorder') return idlePoint(zones.stock, role, now);
      return progress < 0.42 ? idlePoint(zones.counter, role, now) : walkRoute([zones.counter, zones.shopAisle, zones.lobby, zones.receiving, zones.stock], (progress - 0.42) / 0.58);
    }
    if (role === 'pet_owner' || role === 'pet_adopter') {
      return { x: 1000, y: roleHome[role].y };
    }
    if (role === 'vet') {
      return idlePoint(zones.examTable, role, now);
    }
    return idlePoint(roleHome[role], role, now);
  }

  if (step.group === 'retail_inventory') {
    if (role === 'pet_owner') {
      if (progress < 0.34) return walkRoute(routeFromRightToEntrance(), progress / 0.34);
      if (progress < 0.68) return walkRoute([zones.entrance, zones.lobby, zones.shopAisle, zones.retailShelf], (progress - 0.34) / 0.34);
      return walkRoute([zones.retailShelf, zones.shopAisle, zones.counter], (progress - 0.68) / 0.32);
    }
    if (role === 'clerk') {
      if (progress < 0.55) return walkRoute([zones.counter, zones.shopAisle, zones.retailShelf], progress / 0.55);
      return walkRoute([zones.retailShelf, zones.shopAisle, zones.counter], (progress - 0.55) / 0.45);
    }
    if (role === 'owner') return idlePoint(zones.ownerDesk, role, now);
    if (role === 'vet') return idlePoint(zones.examTable, role, now);
    if (role === 'pet_adopter') return { x: 1000, y: roleHome[role].y };
    if (role === 'delivery') return { x: -80, y: 462 };
    return idlePoint(roleHome[role], role, now);
  }

  if (step.group === 'clinic') {
    if (role === 'pet_owner') {
      if (progress < 0.22) return walkRoute(routeFromRightToEntrance(), progress / 0.22);
      if (progress < 0.54) return walkRoute([zones.entrance, zones.lobby, zones.centralHall, zones.clinicDoor], (progress - 0.22) / 0.32);
      return walkRoute([zones.clinicDoor, zones.examTable], (progress - 0.54) / 0.46);
    }
    if (role === 'vet') return progress < 0.3 ? idlePoint(zones.examTable, role, now) : walkRoute([zones.examTable, { x: 640, y: 286 }], (progress - 0.3) / 0.7);
    if (role === 'owner') return idlePoint(zones.ownerDesk, role, now);
    if (role === 'clerk') return idlePoint(zones.counter, role, now);
    if (role === 'pet_adopter') return { x: 1000, y: roleHome[role].y };
    if (role === 'delivery') return { x: -80, y: 462 };
    return idlePoint(roleHome[role], role, now);
  }

  if (step.group === 'adoption') {
    if (role === 'pet_adopter') {
      if (progress < 0.42) return walkRoute([zones.exitRight, zones.roadRight, zones.adoptionDoor, zones.adoptionDesk], progress / 0.42);
      return walkRoute([zones.adoptionDesk, zones.adoptionDoor, zones.adoptionPen], (progress - 0.42) / 0.58);
    }
    if (role === 'vet') return walkRoute([zones.examTable, zones.clinicDoor, zones.centralHall, zones.adoptionDoor, zones.adoptionDesk], progress);
    if (role === 'owner' && step.kind === 'adopter_rejected') return walkRoute([zones.ownerDesk, zones.officeDoor, zones.centralHall, zones.adoptionDoor, zones.adoptionDesk], progress);
    if (role === 'owner') return idlePoint(zones.ownerDesk, role, now);
    if (role === 'clerk') return idlePoint(zones.counter, role, now);
    if (role === 'pet_owner') return { x: 1000, y: roleHome[role].y };
    if (role === 'delivery') return { x: -80, y: 462 };
    return idlePoint(roleHome[role], role, now);
  }

  if (step.group === 'manual') {
    const actorRole = step.actorRole ?? 'owner';
    const targetRole = step.targetRole ?? 'owner';
    if (role === actorRole) return walkRoute(routeFromHomeToLobby(role, { x: zones.lobby.x - 26, y: zones.lobby.y }), progress);
    if (role === targetRole) return walkRoute(routeFromHomeToLobby(role, { x: zones.lobby.x + 26, y: zones.lobby.y }), progress);
    return idlePoint(roleHome[role], role, now);
  }

  return idlePoint(roleHome[role], role, now);
}

function idlePoint(point: Point, role: Role, now: number): Point {
  const phase = (hashString(role) % 1000) / 1000;
  return {
    x: point.x + Math.sin(now * 0.0011 + phase * TAU) * 3,
    y: point.y + Math.cos(now * 0.0013 + phase * TAU) * 2,
  };
}

function petTarget(step: ActionStep | null, progress: number, kind: PetKind): Point {
  if (!step) {
    return kind === 'cat' ? { x: 780, y: 254 } : { x: 390, y: 366 };
  }
  if (step.group === 'retail_inventory') {
    const owner = roleTarget('pet_owner', step, progress, 0);
    return { x: owner.x + 22, y: owner.y + 8 };
  }
  if (step.group === 'clinic') {
    const owner = roleTarget('pet_owner', step, progress, 0);
    return progress < 0.55 ? { x: owner.x + 20, y: owner.y + 10 } : { x: 596, y: 232 };
  }
  if (step.group === 'adoption') {
    return progress < 0.66 ? { x: 788, y: 250 } : mixPoint({ x: 788, y: 250 }, { x: 744, y: 260 }, (progress - 0.66) / 0.34);
  }
  return kind === 'cat' ? { x: 790, y: 254 } : { x: 390, y: 366 };
}

function petColors(kind: PetKind, label?: string): { body: string; dark: string; light: string; accent: string } {
  const seed = hashString(`${kind}:${label ?? ''}`) % 4;
  if (kind === 'cat') {
    const palettes = [
      { body: '#626072', dark: '#3c3a47', light: '#8f8a9e', accent: '#f0d36a' },
      { body: '#d7a46d', dark: '#80563a', light: '#f1c28d', accent: '#fffdfa' },
      { body: '#f5f1df', dark: '#6b5d56', light: '#ded7c6', accent: '#d94f45' },
      { body: '#3f4657', dark: '#202733', light: '#6d7484', accent: '#8ecae6' },
    ];
    return palettes[seed]!;
  }
  const palettes = [
    { body: '#c98c54', dark: '#815332', light: '#e7c07f', accent: '#d94f45' },
    { body: '#e8d3a0', dark: '#7b6145', light: '#fff0bd', accent: '#4f66c1' },
    { body: '#6b5d56', dark: '#302a28', light: '#b19b8c', accent: '#d94f45' },
    { body: '#f5f1df', dark: '#5b4a3f', light: '#fffdfa', accent: '#2d7d70' },
  ];
  return palettes[seed]!;
}

function drawDog(context: CanvasRenderingContext2D, now: number, label?: string): void {
  const step = Math.sin(now * 0.006) > 0 ? 1 : 0;
  const colors = petColors('dog', label);
  context.fillStyle = 'rgba(32,39,51,0.2)';
  context.fillRect(-22, 13, 50, 8);
  context.fillStyle = colors.body;
  context.fillRect(-18, -2, 32, 18);
  context.fillRect(9, -14, 20, 18);
  context.fillStyle = colors.light;
  context.fillRect(-8, 3, 14, 8);
  context.fillStyle = colors.dark;
  context.fillRect(10, -19, 8, 10);
  context.fillRect(24, -18, 8, 10);
  context.fillRect(-25, 0, 10, 5);
  context.fillRect(-23, -6, 7, 6);
  context.fillStyle = '#202733';
  context.fillRect(23, -7, 3, 3);
  context.fillRect(28, 0, 5, 3);
  context.fillRect(-12, 14, 4, 8 + step);
  context.fillRect(8, 14, 4, 8 - step);
  context.fillStyle = colors.accent;
  context.fillRect(8, 5, 19, 3);
}

function drawCat(context: CanvasRenderingContext2D, now: number, label?: string): void {
  const step = Math.sin(now * 0.007) > 0 ? 1 : 0;
  const colors = petColors('cat', label);
  context.fillStyle = 'rgba(32,39,51,0.18)';
  context.fillRect(-19, 12, 40, 7);
  context.fillStyle = colors.body;
  context.fillRect(-16, 0, 28, 14);
  context.fillRect(7, -12, 17, 17);
  context.fillStyle = colors.dark;
  context.beginPath();
  context.moveTo(9, -12);
  context.lineTo(13, -24);
  context.lineTo(18, -12);
  context.moveTo(18, -12);
  context.lineTo(23, -23);
  context.lineTo(25, -10);
  context.fill();
  context.fillStyle = colors.light;
  context.fillRect(-7, 4, 12, 6);
  context.strokeStyle = colors.dark;
  context.lineWidth = 4;
  context.beginPath();
  context.moveTo(-17, 2);
  context.bezierCurveTo(-30, -8, -22, -24, -8, -18);
  context.stroke();
  context.fillStyle = '#202733';
  context.fillRect(19, -6, 3, 3);
  context.fillRect(24, 0, 4, 2);
  context.fillRect(-10, 13, 4, 7 + step);
  context.fillRect(6, 13, 4, 7 - step);
  context.strokeStyle = '#202733';
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(24, -1);
  context.lineTo(34, -5);
  context.moveTo(24, 2);
  context.lineTo(34, 2);
  context.moveTo(24, 5);
  context.lineTo(33, 8);
  context.stroke();
}

function drawPet(context: CanvasRenderingContext2D, kind: PetKind, point: Point, now: number, scale = 1, label?: string): void {
  const x = Math.round(point.x);
  const y = Math.round(point.y);

  context.save();
  context.translate(x, y);
  context.scale(scale, scale);
  if (kind === 'cat') drawCat(context, now + x, label);
  else drawDog(context, now + x, label);
  context.restore();

  if (label) {
    drawLabel(context, label, x - Math.max(42, label.length * 4), y + 22, Math.max(56, label.length * 8 + 14));
  }
}

function runtimeForRole(actors: Actor[], positions: Record<string, RuntimeActor>, role: Role): RuntimeActor | null {
  const actor = actors.find((item) => item.role === role);
  return actor ? positions[actor.id] ?? null : null;
}

function companionPetPoint(step: ActionStep | null, progress: number, owner: RuntimeActor | null, kind: PetKind): Point | null {
  if (!step) return null;
  if (step.group === 'retail_inventory' || step.group === 'clinic') {
    if (!owner || progress < 0.08 || owner.x > WORLD_WIDTH + 10) return null;
    return { x: owner.x + 24, y: Math.min(owner.y + 10, 418) };
  }
  if (step.group === 'adoption') {
    return petTarget(step, progress, kind);
  }
  return null;
}

function adoptedPetNames(state: SimState | null): Set<string> {
  const adopted = new Set<string>();
  for (const event of state?.events ?? []) {
    if (event.kind !== 'adoption_approved' && event.metadata.journey !== 'adoption') continue;
    const approved = event.metadata.approved;
    if (approved === 0 || approved === false) continue;
    const petName = metadataText(event, 'petName');
    if (petName) adopted.add(petName);
  }
  return adopted;
}

function drawAdoptionPets(context: CanvasRenderingContext2D, state: SimState | null, now: number, activeStep: ActionStep | null): void {
  const adopted = adoptedPetNames(state);
  const activePetName = metadataText(activeStep?.event, 'petName');
  for (const pet of adoptablePets) {
    if (adopted.has(pet.name) || activePetName === pet.name) continue;
    drawPet(context, pet.kind, pet.point, now, 0.82, pet.name);
  }
}

function drawPackage(context: CanvasRenderingContext2D, x: number, y: number): void {
  drawPixelRect(context, x - 12, y - 12, 24, 22, '#d68b3d', '#202733', 3);
  context.strokeStyle = '#9a5b2c';
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(x, y - 12);
  context.lineTo(x, y + 10);
  context.moveTo(x - 12, y - 2);
  context.lineTo(x + 12, y - 2);
  context.stroke();
}

function direction(runtime: RuntimeActor): number {
  const deltaX = runtime.x - runtime.previousX;
  return Math.abs(deltaX) < 0.3 ? 1 : deltaX < 0 ? -1 : 1;
}

function drawActor(
  context: CanvasRenderingContext2D,
  actor: Actor,
  runtime: RuntimeActor,
  now: number,
  carryingPackage: boolean,
  label: string,
  event?: EventItem,
): void {
  const colors = actorPalette(actor, event);
  const x = Math.round(runtime.x);
  const y = Math.round(runtime.y);
  const face = direction(runtime);
  const walk = Math.hypot(runtime.x - runtime.previousX, runtime.y - runtime.previousY) > 0.12 ? Math.sin(now * 0.012) : 0;

  context.fillStyle = 'rgba(32,39,51,0.23)';
  context.beginPath();
  context.ellipse(x, y + 5, 20, 8, 0, 0, TAU);
  context.fill();

  context.fillStyle = colors.pants;
  context.fillRect(x - 10, y - 26, 8, 25 + walk * 3);
  context.fillRect(x + 3, y - 26, 8, 25 - walk * 3);
  context.fillStyle = '#202733';
  context.fillRect(x - 13, y - 1 + walk * 3, 13, 5);
  context.fillRect(x + 2, y - 1 - walk * 3, 13, 5);

  context.fillStyle = colors.shirt;
  context.fillRect(x - 15, y - 55, 30, 30);
  context.fillStyle = colors.accent;
  context.fillRect(x - 10, y - 50, 20, 6);
  context.strokeStyle = '#202733';
  context.lineWidth = 3;
  context.strokeRect(x - 15, y - 55, 30, 30);

  context.fillStyle = '#eec39a';
  context.fillRect(x - 22, y - 50, 7, 21);
  context.fillRect(x + 15, y - 50, 7, 21);
  context.fillStyle = '#eec39a';
  context.fillRect(x - 12, y - 78, 24, 24);
  context.fillStyle = colors.hair;
  context.fillRect(x - 13, y - 82, 26, 9);
  context.fillRect(x - 14, y - 74, 6, 12);
  context.fillRect(x + 8, y - 74, 6, 12);
  context.fillStyle = '#202733';
  context.fillRect(x - 5 + face * 2, y - 67, 3, 3);
  context.fillRect(x + 5 + face * 2, y - 67, 3, 3);
  context.fillRect(x - 4, y - 58, 8, 2);

  if (actor.role === 'delivery') {
    context.fillStyle = '#f2c057';
    context.fillRect(x - 13, y - 84, 26, 5);
    if (carryingPackage) drawPackage(context, x + face * 24, y - 36);
  }
  if (actor.role === 'vet') {
    context.strokeStyle = '#4f6f8f';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(x, y - 42, 11, 0.1, Math.PI - 0.1);
    context.stroke();
    context.fillStyle = '#d94f45';
    context.fillRect(x + 6, y - 49, 8, 3);
    context.fillRect(x + 9, y - 52, 3, 8);
  }
  if (actor.role === 'clerk') {
    drawPixelRect(context, x + 18, y - 43, 16, 12, '#202733', '#202733', 2);
    context.fillStyle = '#8ecae6';
    context.fillRect(x + 21, y - 40, 8, 4);
  }
  if (actor.role === 'owner') {
    drawPixelRect(context, x + 18, y - 52, 16, 22, '#f5f1df', '#202733', 2);
    context.fillStyle = '#202733';
    context.fillRect(x + 22, y - 45, 8, 2);
    context.fillRect(x + 22, y - 39, 7, 2);
  }
  if (actor.role === 'pet_owner') {
    context.strokeStyle = '#202733';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(x - 18, y - 35);
    context.lineTo(x - 34, y - 12);
    context.stroke();
  }
  if (actor.role === 'pet_adopter') {
    drawPixelRect(context, x + 18, y - 48, 16, 18, '#fffdfa', '#202733', 2);
    context.fillStyle = '#d94f45';
    context.fillRect(x + 23, y - 42, 6, 6);
  }

  const labelText = truncateText(label, 20);
  const labelWidth = Math.min(176, Math.max(52, labelText.length * 8 + 16));
  const actorLabelBox = labelBox(x - labelWidth / 2, y - 102, labelWidth, 22);
  context.fillStyle = '#fffdfa';
  context.strokeStyle = '#202733';
  context.lineWidth = 3;
  context.fillRect(Math.round(actorLabelBox.x), Math.round(actorLabelBox.y), actorLabelBox.width, actorLabelBox.height);
  context.strokeRect(Math.round(actorLabelBox.x), Math.round(actorLabelBox.y), actorLabelBox.width, actorLabelBox.height);
  context.fillStyle = '#202733';
  context.font = '11px ui-monospace, monospace';
  context.textAlign = 'center';
  context.fillText(labelText, Math.round(actorLabelBox.x + actorLabelBox.width / 2), Math.round(actorLabelBox.y + 15), actorLabelBox.width - 10);
  context.textAlign = 'left';
}

function drawNarration(context: CanvasRenderingContext2D, _chain: ActionChain, step: ActionStep | null, progress: number, clock: SimClock | null): void {
  const title = truncateText(step ? step.title : 'Aguardando simulação', 42);
  const summary = truncateText(step ? step.summary : 'O simulador carrega os eventos persistidos no Postgres.', 58);
  const barWidth = 360;
  context.fillStyle = '#fffdfa';
  context.strokeStyle = '#202733';
  context.lineWidth = 4;
  context.fillRect(292, 18, 376, 62);
  context.strokeRect(292, 18, 376, 62);
  context.fillStyle = '#56657c';
  context.font = '11px ui-monospace, monospace';
  context.fillText(clock ? `dia ${clock.day} ${clock.label} ${clock.storeOpen ? 'aberto' : 'fechado'}` : 'aguardando eventos', 310, 38, 340);
  context.fillStyle = '#202733';
  context.font = '14px ui-monospace, monospace';
  context.fillText(title, 310, 56, 340);
  context.font = '10px ui-monospace, monospace';
  context.fillText(summary, 310, 72, 340);
  context.fillStyle = '#d9d1bd';
  context.fillRect(292, 84, 376, 9);
  context.fillStyle = '#2d7d70';
  context.fillRect(292, 84, Math.max(8, barWidth * progress), 9);
}

function currentStep(chain: ActionChain, elapsed: number): { step: ActionStep | null; index: number; progress: number; done: boolean } {
  if (chain.steps.length === 0) {
    return { step: null, index: 0, progress: 0, done: false };
  }
  const index = clamp(Math.floor(elapsed / STEP_MS), 0, chain.steps.length - 1);
  const stepElapsed = elapsed - index * STEP_MS;
  return {
    step: chain.steps[index],
    index,
    progress: clamp(stepElapsed / (STEP_MS - 700), 0, 1),
    done: elapsed >= chain.totalMs,
  };
}

function actorVisible(actor: Actor, step: ActionStep | null): boolean {
  if (!step) return actor.role !== 'delivery';
  if (step.group === 'schedule') {
    if (step.kind === 'store_closed') return false;
    if (step.kind === 'owner_arrival' || step.kind === 'owner_departure') return actor.role === 'owner';
    if (step.kind === 'staff_arrival' || step.kind === 'store_open' || step.kind === 'store_closing') {
      return actor.role === 'owner' || actor.role === 'vet' || actor.role === 'clerk';
    }
  }
  if (step.group === 'delivery_ops') {
    if (step.kind === 'owner_reorder') return actor.role === 'owner' || actor.role === 'clerk';
    if (step.kind === 'delivery_restock') return actor.role === 'owner' || actor.role === 'clerk' || actor.role === 'delivery' || actor.role === 'vet';
  }
  if (step.group === 'retail_inventory') return actor.role === 'owner' || actor.role === 'clerk' || actor.role === 'pet_owner' || actor.role === 'vet';
  if (step.group === 'clinic') return actor.role === 'owner' || actor.role === 'vet' || actor.role === 'clerk' || actor.role === 'pet_owner';
  if (step.group === 'adoption') return actor.role === 'owner' || actor.role === 'vet' || actor.role === 'clerk' || actor.role === 'pet_adopter';
  if (step.group === 'manual') {
    const actorRole = step.actorRole ?? 'owner';
    const targetRole = step.targetRole ?? 'owner';
    return actor.role === actorRole || actor.role === targetRole || actor.role === 'owner';
  }
  return true;
}

function drawScene(
  context: CanvasRenderingContext2D,
  state: SimState | null,
  positions: Record<string, RuntimeActor>,
  chain: ActionChain,
  chainElapsed: number,
  now: number,
): { done: boolean } {
  const active = currentStep(chain, chainElapsed);
  drawMap(context, now, state?.clock ?? null);
  drawAdoptionPets(context, state, now, active.step);

  const deliveryDriving = active.step?.kind === 'delivery_restock' && (active.progress < 0.35 || active.progress > 0.88);
  if (active.step?.kind === 'delivery_restock') {
    const truck = truckPosition(active.step, active.progress);
    drawTruck(context, truck.x, truck.y, active.progress < 0.66, deliveryDriving);
  }

  if (active.step?.group !== 'retail_inventory' && active.step?.group !== 'clinic' && active.step?.group !== 'adoption' && (active.step?.group !== 'schedule' || active.step.kind === 'store_open')) {
    drawPet(context, 'cat', { x: 790, y: 254 }, now);
    drawPet(context, 'dog', { x: 390, y: 366 }, now);
  }

  if (active.step?.group === 'delivery_ops' && active.progress > 0.78) {
    drawPackage(context, zones.stock.x + 34, zones.stock.y - 6);
    drawPackage(context, zones.stock.x + 62, zones.stock.y - 4);
  }

  const visibleIds = new Set<string>();
  const actors = actorsForState(state);
  for (const actor of actors) {
    visibleIds.add(actor.id);
    const target = roleTarget(actor.role, active.step, active.progress, now);
    if (!positions[actor.id]) {
      const home = roleHome[actor.role];
      positions[actor.id] = { x: home.x, y: home.y, previousX: home.x, previousY: home.y };
    }

    const runtime = positions[actor.id];
    runtime.previousX = runtime.x;
    runtime.previousY = runtime.y;
    runtime.x = target.x;
    runtime.y = target.y;
  }

  for (const id of Object.keys(positions)) {
    if (!visibleIds.has(id)) delete positions[id];
  }

  const drawableActors = resolveActorOverlap(actors, positions, active.step, deliveryDriving);
  const ownerDrawable = drawableActors.find((item) => item.actor.role === 'pet_owner');
  const ownerRuntime = ownerDrawable
    ? { ...ownerDrawable.runtime, x: ownerDrawable.point.x, y: ownerDrawable.point.y }
    : runtimeForRole(actors, positions, 'pet_owner');
  const activePetKind = metadataPetKind(active.step?.event);
  const activePetName = metadataText(active.step?.event, 'petName') ?? undefined;
  const activePetPoint = companionPetPoint(active.step, active.progress, ownerRuntime, activePetKind);
  if (activePetPoint) {
    drawPet(context, activePetKind, activePetPoint, now, 1, activePetName);
  }

  drawableActors
    .sort((left, right) => left.point.y - right.point.y)
    .forEach(({ actor, runtime, point }) => {
      const carryingPackage = active.step?.kind === 'delivery_restock' && actor.role === 'delivery' && active.progress > 0.55 && active.progress < 0.78;
      drawActor(context, actor, { ...runtime, x: point.x, y: point.y }, now, carryingPackage, actorLabel(actor, active.step), active.step?.event);
    });

  const chainProgress = chain.totalMs > 0 ? clamp(chainElapsed / chain.totalMs, 0, 1) : 0;
  drawNarration(context, chain, active.step, chainProgress, state?.clock ?? null);
  return { done: active.done };
}

export function SimulationCanvas({
  state,
  onCycleComplete,
}: {
  state: SimState | null;
  onCycleComplete?: (chainKey: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<SimState | null>(state);
  const completeRef = useRef<typeof onCycleComplete>(onCycleComplete);
  const positionsRef = useRef<Record<string, RuntimeActor>>({});
  const chainRef = useRef<{ key: string; startedAt: number; completedKey: string | null }>({
    key: '',
    startedAt: 0,
    completedKey: null,
  });

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    completeRef.current = onCycleComplete;
  }, [onCycleComplete]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return undefined;

    let frame = 0;

    const render = (now: number) => {
      setupCanvas(canvas, context);

      const chain = buildActionChain(stateRef.current);
      if (chain.storageKey !== chainRef.current.key) {
        chainRef.current = { key: chain.storageKey, startedAt: chainStartedAtPerformance(chain, now), completedKey: null };
      }
      const elapsed = now - chainRef.current.startedAt;
      const result = drawScene(context, stateRef.current, positionsRef.current, chain, elapsed, now);

      if (result.done && chain.autoAdvance && chain.steps.length > 0 && chainRef.current.completedKey !== chain.storageKey) {
        chainRef.current.completedKey = chain.storageKey;
        window.setTimeout(() => completeRef.current?.(chain.key), 0);
      }

      frame = window.requestAnimationFrame(render);
    };

    frame = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return <canvas ref={canvasRef} className="sim-canvas" width={WORLD_WIDTH} height={WORLD_HEIGHT} />;
}

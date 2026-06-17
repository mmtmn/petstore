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
  label: string;
  steps: ActionStep[];
  totalMs: number;
  autoAdvance: boolean;
}

type Point = { x: number; y: number };

const WORLD_WIDTH = 960;
const WORLD_HEIGHT = 540;
const STEP_MS = 5200;
const END_PAUSE_MS = 900;
const TAU = Math.PI * 2;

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
  owner: { x: 326, y: 173 },
  vet: { x: 610, y: 210 },
  clerk: { x: 326, y: 352 },
  delivery: { x: 100, y: 417 },
  pet_owner: { x: 900, y: 430 },
  pet_adopter: { x: 892, y: 310 },
};

const zones = {
  outsideLeft: { x: 60, y: 420 },
  truckApproach: { x: 126, y: 462 },
  dockOutside: { x: 174, y: 392 },
  dockInside: { x: 244, y: 392 },
  entrance: { x: 474, y: 430 },
  lobby: { x: 454, y: 346 },
  ownerDesk: { x: 326, y: 173 },
  counter: { x: 332, y: 337 },
  retailShelf: { x: 408, y: 355 },
  stock: { x: 734, y: 365 },
  clinicDoor: { x: 548, y: 306 },
  examTable: { x: 620, y: 221 },
  adoptionDesk: { x: 762, y: 180 },
  adoptionPen: { x: 790, y: 260 },
  exitRight: { x: 900, y: 430 },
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
  { name: 'Luna', kind: 'cat', point: { x: 776, y: 252 } },
  { name: 'Bento', kind: 'dog', point: { x: 820, y: 258 } },
  { name: 'Milo', kind: 'cat', point: { x: 804, y: 220 } },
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

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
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
  return metadataText(event, 'species') === 'cat' ? 'cat' : 'dog';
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
    return { key: 'empty', label: 'aguardando eventos', steps: [], totalMs: STEP_MS, autoAdvance: false };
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
  return {
    key,
    label: latestTick ?? eventTickLabel(latest),
    steps,
    totalMs: Math.max(1, steps.length) * STEP_MS + END_PAUSE_MS,
    autoAdvance: steps.every((step) => step.event.kind !== 'player_action'),
  };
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
  const labelWidth = width ?? Math.max(50, label.length * 8 + 16);
  context.fillStyle = '#fffdfa';
  context.strokeStyle = '#202733';
  context.lineWidth = 3;
  context.fillRect(Math.round(x), Math.round(y), labelWidth, 22);
  context.strokeRect(Math.round(x), Math.round(y), labelWidth, 22);
  context.fillStyle = '#202733';
  context.font = '11px ui-monospace, monospace';
  context.fillText(label, Math.round(x + 8), Math.round(y + 15));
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
  drawLabel(context, label, x + 10, y + 10);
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
  drawPixelRect(context, 42, 0, 86, 426, '#6f747b');
  context.fillStyle = '#d9d1bd';
  context.fillRect(128, 398, 86, 28);
  context.fillRect(454, 426, 46, 50);
  context.fillStyle = '#f5f1df';
  for (let x = 14; x < WORLD_WIDTH; x += 60) {
    context.fillRect(x, 462, 32, 5);
  }

  context.fillStyle = '#543446';
  context.beginPath();
  context.moveTo(170, 70);
  context.lineTo(520, 26);
  context.lineTo(860, 70);
  context.closePath();
  context.fill();
  context.strokeStyle = '#202733';
  context.lineWidth = 5;
  context.stroke();

  drawPixelRect(context, 170, 70, 690, 358, closed ? '#b9aa82' : '#d8ba75');
  context.fillStyle = '#f0d58d';
  for (let x = 188; x < 842; x += 42) {
    context.fillRect(x, 90, 3, 318);
  }
  for (let y = 92; y < 414; y += 42) {
    context.fillRect(186, y, 656, 3);
  }

  drawRoom(context, 190, 96, 190, 132, '#d47754', 'Escritorio');
  drawRoom(context, 190, 244, 250, 164, '#dfad45', 'Loja / caixa');
  drawRoom(context, 456, 96, 210, 205, '#6c9dcc', 'Clinica');
  drawRoom(context, 680, 96, 160, 205, '#9c77bd', 'Adoção');
  drawRoom(context, 456, 316, 384, 92, '#b7a56e', 'Estoque');

  drawPixelRect(context, 118, 356, 96, 70, '#b8ad75');
  drawLabel(context, 'Doca', 138, 334);
  drawPixelRect(context, 470, 390, 46, 38, '#f1dfb7');

  context.fillStyle = '#202733';
  context.font = '20px ui-monospace, monospace';
  context.fillText('PETCARE', 430, 64);

  drawPixelRect(context, 286, 145, 58, 46, '#7c4d36', '#202733', 3);
  drawPixelRect(context, 298, 120, 64, 20, '#f5f1df', '#202733', 3);
  drawPixelRect(context, 278, 290, 92, 44, '#734d36', '#202733', 3);
  drawPixelRect(context, 286, 336, 70, 36, '#f6d79c', '#202733', 3);
  drawShelf(context, 374, 326);
  drawPixelRect(context, 530, 186, 94, 48, '#f6f0df', '#202733', 3);
  drawPixelRect(context, 548, 246, 64, 28, '#83bfd5', '#202733', 3);
  drawPixelRect(context, 708, 134, 92, 38, '#f5f1df', '#202733', 3);
  drawPixelRect(context, 716, 226, 92, 44, '#7a5b94', '#202733', 3);
  drawPixelRect(context, 686, 334, 118, 34, '#8f5f37', '#202733', 3);
  drawPixelRect(context, 798, 334, 30, 30, '#d68b3d', '#202733', 3);
  drawPixelRect(context, 760, 374, 30, 25, '#d68b3d', '#202733', 3);

  const blink = Math.floor(now / 360) % 2 === 0;
  context.fillStyle = closed ? '#6f747b' : blink ? '#f2c057' : '#ffe7a1';
  context.fillRect(556, 197, 12, 12);
  context.fillRect(308, 302, 12, 12);
  context.fillRect(774, 240, 12, 12);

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
      if (role === 'owner') return mixPoint({ x: 52, y: 462 }, zones.ownerDesk, progress);
      return home;
    }
    if (step.kind === 'staff_arrival') {
      if (role === 'owner') return idlePoint(zones.ownerDesk, role, now);
      if (role === 'vet') return mixPoint({ x: 52, y: 462 }, zones.examTable, progress);
      if (role === 'clerk') return mixPoint({ x: 52, y: 462 }, zones.counter, progress);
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
      if (role === 'vet') return mixPoint(zones.examTable, { x: 52, y: 462 }, progress);
      if (role === 'clerk') return mixPoint(zones.counter, { x: 52, y: 462 }, progress);
      return home;
    }
    if (step.kind === 'owner_departure') {
      if (role === 'owner') return mixPoint(zones.ownerDesk, { x: 52, y: 462 }, progress);
      return home;
    }
    return home;
  }

  if (step.group === 'delivery_ops') {
    if (role === 'delivery') {
      if (step.kind === 'owner_reorder') return { x: -80, y: 462 };
      if (progress < 0.35) return truckPosition(step, progress);
      if (progress < 0.55) return mixPoint(zones.truckApproach, zones.dockOutside, (progress - 0.35) / 0.2);
      if (progress < 0.76) return mixPoint(zones.dockOutside, zones.stock, (progress - 0.55) / 0.21);
      if (progress < 0.88) return mixPoint(zones.stock, zones.truckApproach, (progress - 0.76) / 0.12);
      return truckPosition(step, progress);
    }
    if (role === 'owner') {
      if (step.kind === 'owner_reorder') return mixPoint(zones.ownerDesk, zones.stock, progress);
      return progress < 0.48 ? idlePoint(zones.ownerDesk, role, now) : mixPoint(zones.ownerDesk, zones.dockInside, (progress - 0.48) / 0.52);
    }
    if (role === 'clerk') {
      if (step.kind === 'owner_reorder') return idlePoint(zones.stock, role, now);
      return progress < 0.42 ? idlePoint(zones.counter, role, now) : idlePoint(zones.stock, role, now);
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
      if (progress < 0.34) return mixPoint(zones.exitRight, zones.entrance, progress / 0.34);
      if (progress < 0.68) return mixPoint(zones.entrance, zones.retailShelf, (progress - 0.34) / 0.34);
      return mixPoint(zones.retailShelf, zones.counter, (progress - 0.68) / 0.32);
    }
    if (role === 'clerk') return progress < 0.55 ? idlePoint(zones.retailShelf, role, now) : idlePoint(zones.counter, role, now);
    if (role === 'owner') return idlePoint(zones.ownerDesk, role, now);
    if (role === 'vet') return idlePoint(zones.examTable, role, now);
    if (role === 'pet_adopter') return { x: 1000, y: roleHome[role].y };
    if (role === 'delivery') return { x: -80, y: 462 };
    return idlePoint(roleHome[role], role, now);
  }

  if (step.group === 'clinic') {
    if (role === 'pet_owner') {
      if (progress < 0.42) return mixPoint(zones.entrance, zones.clinicDoor, progress / 0.42);
      return mixPoint(zones.clinicDoor, zones.examTable, (progress - 0.42) / 0.58);
    }
    if (role === 'vet') return progress < 0.3 ? idlePoint(zones.examTable, role, now) : mixPoint(zones.examTable, { x: 586, y: 246 }, (progress - 0.3) / 0.7);
    if (role === 'owner') return idlePoint(zones.ownerDesk, role, now);
    if (role === 'clerk') return idlePoint(zones.counter, role, now);
    if (role === 'pet_adopter') return { x: 1000, y: roleHome[role].y };
    if (role === 'delivery') return { x: -80, y: 462 };
    return idlePoint(roleHome[role], role, now);
  }

  if (step.group === 'adoption') {
    if (role === 'pet_adopter') {
      if (progress < 0.42) return mixPoint(zones.exitRight, zones.adoptionDesk, progress / 0.42);
      return mixPoint(zones.adoptionDesk, zones.adoptionPen, (progress - 0.42) / 0.58);
    }
    if (role === 'vet') return mixPoint(zones.examTable, zones.adoptionDesk, progress);
    if (role === 'owner' && step.kind === 'adopter_rejected') return mixPoint(zones.ownerDesk, zones.adoptionDesk, progress);
    if (role === 'owner') return idlePoint(zones.ownerDesk, role, now);
    if (role === 'clerk') return idlePoint(zones.counter, role, now);
    if (role === 'pet_owner') return { x: 1000, y: roleHome[role].y };
    if (role === 'delivery') return { x: -80, y: 462 };
    return idlePoint(roleHome[role], role, now);
  }

  if (step.group === 'manual') {
    const actorRole = step.actorRole ?? 'owner';
    const targetRole = step.targetRole ?? 'owner';
    if (role === actorRole) return mixPoint(roleHome[role], { x: zones.lobby.x - 24, y: zones.lobby.y }, progress);
    if (role === targetRole) return mixPoint(roleHome[role], { x: zones.lobby.x + 24, y: zones.lobby.y }, progress);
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
    return kind === 'cat' ? { x: 780, y: 254 } : { x: 834, y: 448 };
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
  return kind === 'cat' ? { x: 790, y: 254 } : { x: 826, y: 448 };
}

function drawPet(context: CanvasRenderingContext2D, kind: PetKind, point: Point, now: number, scale = 1, label?: string): void {
  const x = Math.round(point.x);
  const y = Math.round(point.y);
  const step = Math.sin(now * 0.006 + x) > 0 ? 1 : 0;
  const body = kind === 'dog' ? '#c98c54' : '#626072';
  const dark = kind === 'dog' ? '#815332' : '#3c3a47';
  const light = kind === 'dog' ? '#e7c07f' : '#8a8798';

  context.save();
  context.translate(x, y);
  context.scale(scale, scale);
  context.fillStyle = 'rgba(32,39,51,0.2)';
  context.fillRect(-18, 13, 42, 8);
  context.fillStyle = body;
  context.fillRect(-16, -2, 30, 17);
  context.fillRect(8, -11, 18, 17);
  context.fillStyle = light;
  context.fillRect(-8, 3, 13, 8);
  context.fillStyle = dark;
  context.fillRect(11, -18, 7, 9);
  context.fillRect(22, -16, 7, 9);
  context.fillRect(-22, 1, 9, 5);
  context.fillStyle = '#202733';
  context.fillRect(20, -5, 3, 3);
  context.fillRect(25, 1, 4, 3);
  context.fillRect(-10, 14, 4, 8 + step);
  context.fillRect(7, 14, 4, 8 - step);
  context.fillStyle = '#d94f45';
  context.fillRect(8, 6, 18, 3);
  context.restore();

  if (label) {
    drawLabel(context, label, x - Math.max(42, label.length * 4), y + 22, Math.max(56, label.length * 8 + 14));
  }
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

  const labelWidth = Math.max(48, label.length * 8 + 14);
  context.fillStyle = '#fffdfa';
  context.strokeStyle = '#202733';
  context.lineWidth = 3;
  context.fillRect(x - labelWidth / 2, y - 102, labelWidth, 22);
  context.strokeRect(x - labelWidth / 2, y - 102, labelWidth, 22);
  context.fillStyle = '#202733';
  context.font = '11px ui-monospace, monospace';
  context.textAlign = 'center';
  context.fillText(label, x, y - 87);
  context.textAlign = 'left';
}

function drawNarration(context: CanvasRenderingContext2D, chain: ActionChain, step: ActionStep | null, progress: number, clock: SimClock | null): void {
  const title = step ? step.title : 'Aguardando simulação';
  const summary = step ? step.summary : 'O simulador carrega os eventos persistidos no Postgres.';
  const barWidth = 360;
  context.fillStyle = '#fffdfa';
  context.strokeStyle = '#202733';
  context.lineWidth = 4;
  context.fillRect(292, 18, 376, 62);
  context.strokeRect(292, 18, 376, 62);
  context.fillStyle = '#56657c';
  context.font = '11px ui-monospace, monospace';
  context.fillText(clock ? `dia ${clock.day} ${clock.label} ${clock.storeOpen ? 'aberto' : 'fechado'} | ${chain.label}` : chain.label, 310, 38);
  context.fillStyle = '#202733';
  context.font = '14px ui-monospace, monospace';
  context.fillText(title, 310, 56);
  context.font = '10px ui-monospace, monospace';
  context.fillText(summary.slice(0, 58), 310, 72);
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
  deltaSeconds: number,
): { done: boolean } {
  const active = currentStep(chain, chainElapsed);
  drawMap(context, now, state?.clock ?? null);
  drawAdoptionPets(context, state, now, active.step);

  const deliveryDriving = active.step?.kind === 'delivery_restock' && (active.progress < 0.35 || active.progress > 0.88);
  if (active.step?.kind === 'delivery_restock') {
    const truck = truckPosition(active.step, active.progress);
    drawTruck(context, truck.x, truck.y, active.progress < 0.66, deliveryDriving);
  }

  const activePetKind = metadataPetKind(active.step?.event);
  const activePetName = metadataText(active.step?.event, 'petName') ?? undefined;
  if (active.step?.group === 'adoption') {
    drawPet(context, activePetKind, petTarget(active.step, active.progress, activePetKind), now, 1, activePetName);
  } else if (active.step?.group === 'retail_inventory' || active.step?.group === 'clinic') {
    drawPet(context, activePetKind, petTarget(active.step, active.progress, activePetKind), now, 1, activePetName);
  } else if (active.step?.group !== 'schedule' || active.step.kind === 'store_open') {
    drawPet(context, 'cat', { x: 790, y: 254 }, now);
    drawPet(context, 'dog', { x: 834, y: 448 }, now);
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
    const follow = Math.min(1, deltaSeconds * 3.2);
    runtime.x += (target.x - runtime.x) * follow;
    runtime.y += (target.y - runtime.y) * follow;
  }

  for (const id of Object.keys(positions)) {
    if (!visibleIds.has(id)) delete positions[id];
  }

  actors
    .sort((left, right) => (positions[left.id]?.y ?? 0) - (positions[right.id]?.y ?? 0))
    .forEach((actor) => {
      const runtime = positions[actor.id];
      if (!runtime) return;
      if (!actorVisible(actor, active.step)) return;
      if (actor.role === 'delivery' && deliveryDriving) return;
      const carryingPackage = active.step?.kind === 'delivery_restock' && actor.role === 'delivery' && active.progress > 0.55 && active.progress < 0.78;
      drawActor(context, actor, runtime, now, carryingPackage, actorLabel(actor, active.step), active.step?.event);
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
    let last = performance.now();

    const render = (now: number) => {
      const deltaSeconds = Math.min((now - last) / 1000, 0.08);
      last = now;
      setupCanvas(canvas, context);

      const chain = buildActionChain(stateRef.current);
      if (chain.key !== chainRef.current.key) {
        chainRef.current = { key: chain.key, startedAt: now, completedKey: null };
      }
      const elapsed = now - chainRef.current.startedAt;
      const result = drawScene(context, stateRef.current, positionsRef.current, chain, elapsed, now, deltaSeconds);

      if (result.done && chain.autoAdvance && chain.steps.length > 0 && chainRef.current.completedKey !== chain.key) {
        chainRef.current.completedKey = chain.key;
        window.setTimeout(() => completeRef.current?.(chain.key), 0);
      }

      frame = window.requestAnimationFrame(render);
    };

    frame = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return <canvas ref={canvasRef} className="sim-canvas" width={WORLD_WIDTH} height={WORLD_HEIGHT} />;
}

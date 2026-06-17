'use client';

import { useEffect, useRef } from 'react';

type Role = 'owner' | 'vet' | 'clerk' | 'delivery' | 'pet_owner' | 'pet_adopter';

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
  severity: string;
  amountCents: number;
  summary: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

interface SimState {
  events: EventItem[];
  actors: Actor[];
  generatedAt: string;
}

interface RuntimeActor {
  x: number;
  y: number;
  previousX: number;
  previousY: number;
}

type Point = { x: number; y: number };

const WORLD_WIDTH = 960;
const WORLD_HEIGHT = 540;
const FRAME_SIZE = 64;
const WALK_FRAMES = 9;
const TAU = Math.PI * 2;

const roleLabels: Record<Role, string> = {
  owner: 'Owner',
  vet: 'Vet',
  clerk: 'Clerk',
  delivery: 'Delivery',
  pet_owner: 'Tutor',
  pet_adopter: 'Adotante',
};

const spriteUrls: Record<Role, string> = {
  owner: '/assets/hero/Thiago/walk.png',
  vet: '/assets/hero/Sayuri/walk.png',
  clerk: '/assets/hero/Shelby/walk.png',
  delivery: '/assets/hero/Thiago/walk.png',
  pet_owner: '/assets/hero/Shelby/walk.png',
  pet_adopter: '/assets/hero/Sayuri/walk.png',
};

const activityAnchors: Record<string, Point> = {
  retail_inventory: { x: 320, y: 374 },
  clinic: { x: 568, y: 260 },
  adoption: { x: 732, y: 130 },
  delivery_ops: { x: 112, y: 430 },
  manual: { x: 246, y: 172 },
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function gridToWorld(gridX: number, gridY: number): Point {
  return {
    x: clamp(54 + gridX * 29, 42, WORLD_WIDTH - 42),
    y: clamp(70 + gridY * 28, 82, WORLD_HEIGHT - 42),
  };
}

function eventGroup(event: EventItem): string {
  const group = event.metadata.group;
  return typeof group === 'string' ? group : 'manual';
}

function actorTarget(actor: Actor, now: number): Point {
  const start = gridToWorld(actor.x, actor.y);
  const target = gridToWorld(actor.targetX, actor.targetY);
  const phase = (hashString(`${actor.id}:${actor.role}`) % 1000) / 1000;
  const shuttle = (Math.sin(now * 0.00055 + phase * TAU) + 1) / 2;
  const mix = 0.18 + shuttle * 0.76;
  const wobbleX = Math.sin(now * 0.0013 + phase * TAU) * 10;
  const wobbleY = Math.cos(now * 0.0011 + phase * TAU) * 7;

  return {
    x: start.x + (target.x - start.x) * mix + wobbleX,
    y: start.y + (target.y - start.y) * mix + wobbleY,
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Unable to load ${src}`));
    image.src = src;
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
): void {
  context.fillStyle = fill;
  context.fillRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
  context.strokeStyle = stroke;
  context.lineWidth = 4;
  context.strokeRect(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
}

function drawBuilding(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  body: string,
  roof: string,
  label: string,
): void {
  drawPixelRect(context, x, y, width, height, body);

  context.fillStyle = roof;
  context.beginPath();
  context.moveTo(x - 12, y + 4);
  context.lineTo(x + width / 2, y - 40);
  context.lineTo(x + width + 12, y + 4);
  context.closePath();
  context.fill();
  context.strokeStyle = '#202733';
  context.lineWidth = 4;
  context.stroke();

  drawPixelRect(context, x + 20, y + 34, 38, 44, '#f6d79c');
  drawPixelRect(context, x + width - 64, y + 30, 34, 28, '#8ecae6');

  context.fillStyle = '#fffdfa';
  context.strokeStyle = '#202733';
  context.lineWidth = 3;
  context.fillRect(x + 18, y - 22, label.length * 9 + 18, 24);
  context.strokeRect(x + 18, y - 22, label.length * 9 + 18, 24);
  context.fillStyle = '#202733';
  context.font = '12px ui-monospace, monospace';
  context.fillText(label, x + 27, y - 6);
}

function drawMap(context: CanvasRenderingContext2D, now: number): void {
  context.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  context.fillStyle = '#73b66d';
  context.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  for (let y = 0; y < WORLD_HEIGHT; y += 32) {
    for (let x = 0; x < WORLD_WIDTH; x += 32) {
      context.fillStyle = (x / 32 + y / 32) % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(18,84,50,0.06)';
      context.fillRect(x, y, 32, 32);
    }
  }

  drawPixelRect(context, 42, 0, 94, WORLD_HEIGHT, '#6d7178');
  drawPixelRect(context, 0, 418, WORLD_WIDTH, 82, '#656a73');

  context.fillStyle = '#d2b46d';
  context.fillRect(176, 128, 590, 300);
  context.strokeStyle = '#202733';
  context.lineWidth = 4;
  context.strokeRect(176, 128, 590, 300);
  context.fillStyle = 'rgba(255,255,255,0.14)';
  for (let x = 188; x < 748; x += 42) {
    context.fillRect(x, 138, 3, 280);
  }
  for (let y = 142; y < 410; y += 42) {
    context.fillRect(188, y, 558, 3);
  }

  drawBuilding(context, 216, 166, 156, 116, '#ce7150', '#7d3937', 'Office');
  drawBuilding(context, 452, 226, 188, 128, '#5f91c6', '#2e4d73', 'Clinica');
  drawBuilding(context, 654, 72, 172, 112, '#9b78bd', '#68426f', 'Adocao');
  drawBuilding(context, 228, 316, 198, 100, '#d9a548', '#8d5330', 'Loja');
  drawPixelRect(context, 70, 388, 116, 72, '#b0a36b');

  context.fillStyle = '#202733';
  context.font = '12px ui-monospace, monospace';
  context.fillText('Doca', 104, 382);

  const blink = Math.floor(now / 360) % 2 === 0;
  context.fillStyle = blink ? '#f2c057' : '#ffe7a1';
  context.fillRect(478, 258, 18, 18);
  context.fillRect(320, 346, 18, 18);
}

function drawPet(context: CanvasRenderingContext2D, kind: 'dog' | 'cat', x: number, y: number, now: number): void {
  const step = Math.sin(now * 0.006 + x) > 0 ? 1 : 0;
  const body = kind === 'dog' ? '#c58b55' : '#646071';
  const ear = kind === 'dog' ? '#8b5937' : '#423f4c';

  context.fillStyle = 'rgba(32,39,51,0.18)';
  context.fillRect(x - 15, y + 13, 36, 8);
  context.fillStyle = body;
  context.fillRect(x - 12, y, 28, 16);
  context.fillRect(x + 10, y - 6, 16, 14);
  context.fillStyle = ear;
  context.fillRect(x + 13, y - 12, 7, 8);
  context.fillRect(x + 21, y - 10, 7, 8);
  context.fillStyle = '#202733';
  context.fillRect(x + 20, y - 1, 3, 3);
  context.fillRect(x - 8, y + 14, 4, 8 + step);
  context.fillRect(x + 8, y + 14, 4, 8 - step);
  context.fillRect(x - 18, y + 3, 8, 4);
}

function drawActivityPulse(context: CanvasRenderingContext2D, event: EventItem, index: number, now: number): void {
  const anchor = activityAnchors[eventGroup(event)] ?? activityAnchors.manual;
  const radius = 10 + ((now / 35 + index * 9) % 24);
  context.strokeStyle = event.severity === 'critical' ? '#bd3e3b' : event.severity === 'warning' ? '#c78328' : '#2d7d70';
  context.lineWidth = 3;
  context.globalAlpha = 0.75 - radius / 48;
  context.beginPath();
  context.arc(anchor.x + index * 12, anchor.y - index * 7, radius, 0, TAU);
  context.stroke();
  context.globalAlpha = 1;
}

function directionRow(deltaX: number, deltaY: number): number {
  if (Math.abs(deltaX) > Math.abs(deltaY)) {
    return deltaX < 0 ? 1 : 3;
  }
  return deltaY < 0 ? 0 : 2;
}

function drawFallbackActor(context: CanvasRenderingContext2D, actor: Actor, x: number, y: number): void {
  const colors: Record<Role, string> = {
    owner: '#e1b437',
    vet: '#f5f7f8',
    clerk: '#62b9ae',
    delivery: '#5363bd',
    pet_owner: '#dd7947',
    pet_adopter: '#a06ac0',
  };
  drawPixelRect(context, x - 12, y - 40, 24, 34, colors[actor.role]);
  drawPixelRect(context, x - 10, y - 56, 20, 18, '#f0c99d');
}

function drawActor(
  context: CanvasRenderingContext2D,
  actor: Actor,
  runtime: RuntimeActor,
  image: HTMLImageElement | undefined,
  now: number,
): void {
  const deltaX = runtime.x - runtime.previousX;
  const deltaY = runtime.y - runtime.previousY;
  const speed = Math.hypot(deltaX, deltaY);
  const row = directionRow(deltaX, deltaY);
  const frame = speed > 0.08 ? Math.floor(now / 120 + (hashString(actor.id) % 5)) % WALK_FRAMES : 0;
  const x = Math.round(runtime.x);
  const y = Math.round(runtime.y);

  context.fillStyle = 'rgba(32,39,51,0.22)';
  context.beginPath();
  context.ellipse(x, y - 4, 22, 9, 0, 0, TAU);
  context.fill();

  if (image) {
    context.drawImage(
      image,
      frame * FRAME_SIZE,
      row * FRAME_SIZE,
      FRAME_SIZE,
      FRAME_SIZE,
      x - 32,
      y - 62,
      FRAME_SIZE,
      FRAME_SIZE,
    );
  } else {
    drawFallbackActor(context, actor, x, y);
  }

  const label = roleLabels[actor.role];
  const labelWidth = Math.max(48, label.length * 8 + 14);
  context.fillStyle = '#fffdfa';
  context.strokeStyle = '#202733';
  context.lineWidth = 3;
  context.fillRect(x - labelWidth / 2, y - 78, labelWidth, 22);
  context.strokeRect(x - labelWidth / 2, y - 78, labelWidth, 22);
  context.fillStyle = '#202733';
  context.font = '11px ui-monospace, monospace';
  context.textAlign = 'center';
  context.fillText(label, x, y - 63);
  context.textAlign = 'left';
}

function drawEmptyState(context: CanvasRenderingContext2D): void {
  context.fillStyle = '#fffdfa';
  context.strokeStyle = '#202733';
  context.lineWidth = 4;
  context.fillRect(308, 224, 344, 80);
  context.strokeRect(308, 224, 344, 80);
  context.fillStyle = '#202733';
  context.font = '15px ui-monospace, monospace';
  context.textAlign = 'center';
  context.fillText('Aguardando dados da simulacao', 480, 270);
  context.textAlign = 'left';
}

function drawScene(
  context: CanvasRenderingContext2D,
  state: SimState | null,
  sprites: Partial<Record<Role, HTMLImageElement>>,
  positions: Record<string, RuntimeActor>,
  now: number,
  deltaSeconds: number,
): void {
  drawMap(context, now);

  drawPet(context, 'cat', 720 + Math.sin(now * 0.0018) * 22, 218 + Math.cos(now * 0.0012) * 12, now);
  drawPet(context, 'dog', 820 + Math.sin(now * 0.0015 + 2) * 28, 356 + Math.cos(now * 0.001) * 9, now);

  if (!state) {
    drawEmptyState(context);
    return;
  }

  state.events.slice(0, 6).forEach((event, index) => drawActivityPulse(context, event, index, now));

  const visibleIds = new Set<string>();
  for (const actor of state.actors) {
    visibleIds.add(actor.id);
    const desired = actorTarget(actor, now);
    const existing = positions[actor.id];
    if (!existing) {
      const start = gridToWorld(actor.x, actor.y);
      positions[actor.id] = {
        x: start.x,
        y: start.y,
        previousX: start.x,
        previousY: start.y,
      };
    }

    const runtime = positions[actor.id];
    runtime.previousX = runtime.x;
    runtime.previousY = runtime.y;
    const follow = Math.min(1, deltaSeconds * 2.4);
    runtime.x += (desired.x - runtime.x) * follow;
    runtime.y += (desired.y - runtime.y) * follow;
  }

  for (const id of Object.keys(positions)) {
    if (!visibleIds.has(id)) {
      delete positions[id];
    }
  }

  [...state.actors]
    .sort((left, right) => (positions[left.id]?.y ?? 0) - (positions[right.id]?.y ?? 0))
    .forEach((actor) => {
      const runtime = positions[actor.id];
      if (!runtime) return;
      drawActor(context, actor, runtime, sprites[actor.sprite], now);
    });
}

export function SimulationCanvas({ state }: { state: SimState | null }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<SimState | null>(state);
  const spritesRef = useRef<Partial<Record<Role, HTMLImageElement>>>({});
  const positionsRef = useRef<Record<string, RuntimeActor>>({});

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      (Object.entries(spriteUrls) as [Role, string][]).map(async ([role, src]) => {
        const image = await loadImage(src);
        if (!cancelled) {
          spritesRef.current[role] = image;
        }
      }),
    ).catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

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
      drawScene(context, stateRef.current, spritesRef.current, positionsRef.current, now, deltaSeconds);
      frame = window.requestAnimationFrame(render);
    };

    frame = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return <canvas ref={canvasRef} className="sim-canvas" width={WORLD_WIDTH} height={WORLD_HEIGHT} />;
}

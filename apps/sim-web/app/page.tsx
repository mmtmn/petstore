'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';

type Role = 'owner' | 'vet' | 'clerk' | 'delivery' | 'pet_owner' | 'pet_adopter';

interface Report {
  revenueCents: number;
  expenseCents: number;
  netCents: number;
  eventCount: number;
  lateStaffEvents: number;
  openMessages: number;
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

interface MessageItem {
  id: string;
  role: Role;
  title: string;
  body: string;
  status: string;
  createdAt: string;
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

interface InventoryItem {
  id: string;
  name: string;
  stockQty: number;
  priceCents: number;
}

interface SimState {
  report: Report;
  events: EventItem[];
  messages: MessageItem[];
  actors: Actor[];
  inventory: InventoryItem[];
  generatedAt: string;
}

const API_URL = process.env.NEXT_PUBLIC_SIM_API_URL ?? 'http://localhost:8790';
const roles: Role[] = ['owner', 'vet', 'clerk', 'delivery', 'pet_owner', 'pet_adopter'];

const labels: Record<Role, string> = {
  owner: 'Owner',
  vet: 'Vet',
  clerk: 'Clerk',
  delivery: 'Delivery',
  pet_owner: 'Tutor',
  pet_adopter: 'Adotante',
};

const zoneLabels = [
  { label: 'Adocao', x: 68, y: 12 },
  { label: 'Clinica', x: 48, y: 42 },
  { label: 'Loja', x: 21, y: 62 },
  { label: 'Doca', x: 5, y: 72 },
  { label: 'Casa', x: 82, y: 72 },
];

function money(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}

function roleLabel(role: Role): string {
  return labels[role];
}

function eventGroup(event: EventItem): string {
  const group = event.metadata.group;
  return typeof group === 'string' ? group.replace('_', '/') : 'manual';
}

async function post(path: string, body?: unknown): Promise<void> {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(await response.text());
}

export default function Home() {
  const [state, setState] = useState<SimState | null>(null);
  const [selectedRole, setSelectedRole] = useState<Role>('owner');
  const [message, setMessage] = useState('');
  const [targetRole, setTargetRole] = useState<Role>('clerk');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const response = await fetch(`${API_URL}/api/state?limit=40`, { cache: 'no-store' });
    if (!response.ok) throw new Error(await response.text());
    setState((await response.json()) as SimState);
  }

  useEffect(() => {
    load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    const timer = window.setInterval(() => {
      load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    }, 2500);
    return () => window.clearInterval(timer);
  }, []);

  const latestMessages = useMemo(() => state?.messages.slice(0, 10) ?? [], [state]);

  async function runCommand(command: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await command();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runCommand(() =>
      post('/api/action', {
        role: selectedRole,
        actorName: roleLabel(selectedRole),
        action: message || 'interagir com a simulacao',
        targetRole,
        message,
      }),
    );
    setMessage('');
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">PetCare deterministic ops</p>
          <h1>Simulacao viva da loja</h1>
        </div>
        <div className="actions">
          <button disabled={busy} onClick={() => runCommand(() => post('/api/demo-roles'))}>
            Seed roles
          </button>
          <button disabled={busy} onClick={() => runCommand(() => post('/api/tick'))}>
            Next tick
          </button>
        </div>
      </section>

      {error && <p className="error">{error}</p>}

      <section className="dashboard">
        <div className="stage" aria-label="PetCare simulation map">
          <div className="floor" />
          {zoneLabels.map((zone) => (
            <span key={zone.label} className="zone-label" style={{ left: `${zone.x}%`, top: `${zone.y}%` }}>
              {zone.label}
            </span>
          ))}
          <div className="building shop" />
          <div className="building clinic" />
          <div className="building adoption" />
          <div className="road horizontal" />
          <div className="road vertical" />
          <div className="pixel-pet dog" />
          <div className="pixel-pet cat" />
          {(state?.actors ?? []).map((actor) => (
            <div
              key={actor.id}
              className={`actor ${actor.sprite}`}
              title={`${roleLabel(actor.role)}: ${actor.status}`}
              style={{
                left: `${actor.targetX * 3}%`,
                top: `${actor.targetY * 4}%`,
              }}
            >
              <span />
            </div>
          ))}
        </div>

        <aside className="side">
          <div className="panel finance">
            <p className="eyebrow">Caixa</p>
            <strong>{state ? money(state.report.netCents) : '...'}</strong>
            <span>Receita {state ? money(state.report.revenueCents) : '...'}</span>
            <span>Despesas {state ? money(Math.abs(state.report.expenseCents)) : '...'}</span>
          </div>

          <form className="panel control" onSubmit={submitAction}>
            <p className="eyebrow">Entrar no jogo</p>
            <div className="roles">
              {roles.map((role) => (
                <button
                  type="button"
                  key={role}
                  className={selectedRole === role ? 'selected' : ''}
                  onClick={() => setSelectedRole(role)}
                >
                  {roleLabel(role)}
                </button>
              ))}
            </div>
            <label>
              Mensagem para
              <select value={targetRole} onChange={(event) => setTargetRole(event.target.value as Role)}>
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {roleLabel(role)}
                  </option>
                ))}
              </select>
            </label>
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Ex: aprovar entrega de medicamentos e avisar o caixa"
            />
            <button disabled={busy} type="submit">
              Agir como {roleLabel(selectedRole)}
            </button>
          </form>
        </aside>
      </section>

      <section className="columns">
        <div className="panel">
          <p className="eyebrow">Interacoes</p>
          <div className="feed">
            {(state?.events ?? []).slice(0, 12).map((event) => (
              <article key={event.id}>
                <span>{eventGroup(event)}</span>
                <strong>{event.summary}</strong>
                <small>{money(event.amountCents)}</small>
              </article>
            ))}
          </div>
        </div>
        <div className="panel">
          <p className="eyebrow">Mensagens</p>
          <div className="feed">
            {latestMessages.map((item) => (
              <article key={item.id}>
                <span>{roleLabel(item.role)}</span>
                <strong>{item.title}</strong>
                <small>{item.status}</small>
              </article>
            ))}
          </div>
        </div>
        <div className="panel">
          <p className="eyebrow">Inventario</p>
          <div className="inventory">
            {(state?.inventory ?? []).map((item) => (
              <div key={item.id}>
                <span>{item.stockQty}</span>
                <strong>{item.name}</strong>
                <small>{money(item.priceCents)}</small>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}

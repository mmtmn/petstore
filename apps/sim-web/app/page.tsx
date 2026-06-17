'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { SimulationCanvas } from '../components/SimulationCanvas';

type Role = 'owner' | 'vet' | 'clerk' | 'delivery' | 'pet_owner' | 'pet_adopter';
type Theme = 'light' | 'dark';

interface NullableString {
  String: string;
  Valid: boolean;
}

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
  actorRole?: NullableString;
  actorName?: NullableString;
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

interface SubscriptionItem {
  id: string;
  role: Role;
  displayName: string;
  status: string;
  activationCode: string;
  updatedAt: string;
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
  subscriptions: SubscriptionItem[];
  actors: Actor[];
  inventory: InventoryItem[];
  clock: {
    day: number;
    hour: number;
    minute: number;
    label: string;
    phase: string;
    storeOpen: boolean;
  };
  generatedAt: string;
}

const API_URL = process.env.NEXT_PUBLIC_SIM_API_URL ?? (process.env.NODE_ENV === 'production' ? '/sim-api' : 'http://localhost:8790');
const roles: Role[] = ['owner', 'vet', 'clerk', 'delivery', 'pet_owner', 'pet_adopter'];

const labels: Record<Role, string> = {
  owner: 'Proprietário',
  vet: 'Veterinário',
  clerk: 'Atendente',
  delivery: 'Entregador',
  pet_owner: 'Responsável',
  pet_adopter: 'Adotante',
};

const profileInfo: Record<Role, { title: string; schedule: string; focus: string; notes: string[] }> = {
  owner: {
    title: 'Operação e caixa',
    schedule: 'Chega 07:00, abre antes da equipe e sai por último depois das 20:00.',
    focus: 'Relatórios, finanças, escala, contratação, demissão e negociação com fornecedores.',
    notes: ['Recebe alertas de estoque baixo.', 'Acompanha todas as ações humanas e do WhatsApp.', 'Mantém a loja em operação mesmo quando está fechada para clientes.'],
  },
  vet: {
    title: 'Clínica veterinária',
    schedule: 'Chega 08:00, atende de 09:00 a 18:00 e fecha prontuários no fim do dia.',
    focus: 'Consultas, triagem, medicação, cirurgia, retornos e avaliação de adoção.',
    notes: ['Pedidos fora do horário ficam pendentes.', 'Aprova adotantes quando os critérios fazem sentido.', 'Usa estoque clínico quando há consulta.'],
  },
  clerk: {
    title: 'Loja e caixa',
    schedule: 'Chega 08:00, opera caixa durante o expediente e fecha vendas às 19:00.',
    focus: 'Vendas, reservas, prateleiras, inventário e retirada de pedidos.',
    notes: ['Recebe pedidos de WhatsApp com produto e horário.', 'Atualiza baixa de estoque quando a retirada é confirmada.', 'Ajuda no recebimento de entregas.'],
  },
  delivery: {
    title: 'Fornecedor e entrega',
    schedule: 'Entra sob demanda quando o proprietário autoriza reposição por estoque baixo.',
    focus: 'Negocia entrega, dirige até a loja, descarrega pacotes e pode atrasar.',
    notes: ['Não aparece quando não há entrega ativa.', 'Reposição só acontece após consumo real de estoque.', 'Custos entram no caixa da loja.'],
  },
  pet_owner: {
    title: 'Responsável pelo animal de estimação',
    schedule: 'Aparece durante compras, retiradas agendadas ou visitas veterinárias.',
    focus: 'Compra produtos, agenda consulta e acompanha o próprio animal de estimação.',
    notes: ['WhatsApp cria uma identidade estável por telefone.', 'Horários fora do expediente ficam pendentes.', 'O mesmo cliente mantém a mesma aparência no mapa.'],
  },
  pet_adopter: {
    title: 'Adotante',
    schedule: 'Participa de triagem e visita a área de adoção quando há processo ativo.',
    focus: 'Escolhe um animal de estimação, passa por avaliação do veterinário e recebe aprovação ou recusa.',
    notes: ['Animais ficam visíveis até serem adotados.', 'Critérios consideram quantidade de animais de estimação e histórico de cuidado.', 'Processos aprovados geram receita simbólica de adoção.'],
  },
};

function money(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}

function roleLabel(role: Role): string {
  return labels[role];
}

function displayNameForRole(rawName: string | undefined, role: Role): string {
  const clean = rawName?.replace(/\s+Demo$/i, '').trim();
  if (!clean) return roleLabel(role);
  if (role === 'pet_owner' && /^(tutor|cliente|pet owner|responsável|responsavel)$/i.test(clean)) return 'Responsável';
  if (role === 'owner' && /^owner$/i.test(clean)) return 'Proprietário';
  if (role === 'vet' && /^vet$/i.test(clean)) return 'Veterinário';
  if (role === 'clerk' && /^clerk$/i.test(clean)) return 'Atendente';
  if (role === 'delivery' && /^delivery$/i.test(clean)) return 'Entregador';
  return clean;
}

function messageBody(body: string): string {
  return body.replace(/^\[[^\]]+\]\s*/, '').trim();
}

function roleFromMetadata(value: unknown): Role | null {
  return roles.includes(value as Role) ? (value as Role) : null;
}

function roleFromEvent(event: EventItem): Role | null {
  const role = event.actorRole?.Valid ? event.actorRole.String : null;
  return roles.includes(role as Role) ? (role as Role) : null;
}

function eventMatchesRole(event: EventItem, role: Role): boolean {
  return roleFromEvent(event) === role || roleFromMetadata(event.metadata.targetRole) === role || taskRolesForEvent(event).includes(role);
}

function eventGroup(event: EventItem): string {
  const group = event.metadata.group;
  if (group === 'manual') return 'interação humana';
  if (group === 'retail_inventory') return 'loja e estoque';
  if (group === 'clinic') return 'clínica';
  if (group === 'adoption') return 'adoção';
  if (group === 'delivery_ops') return 'entrega';
  if (group === 'schedule') return 'rotina';
  return 'manual';
}

function statusText(status: string): string {
  if (status === 'manual') return 'interação humana';
  if (status === 'retail_inventory') return 'loja e estoque';
  if (status === 'clinic') return 'clínica';
  if (status === 'adoption') return 'adoção';
  if (status === 'delivery_ops') return 'entrega';
  if (status === 'schedule') return 'rotina';
  return status || 'sem atividade recente';
}

function scheduleState(role: Role, state: SimState | null): string {
  if (!state) return 'sincronizando';
  const hour = state.clock.hour;
  if (role === 'owner') {
    if (hour >= 7 && hour <= 20) return 'na loja';
    return 'plantão remoto';
  }
  if (role === 'vet' || role === 'clerk') {
    if (hour >= 8 && hour <= 19) return 'em turno';
    return 'fora de turno';
  }
  if (role === 'delivery') return 'sob demanda';
  if (role === 'pet_owner') return 'cliente rotativo';
  return 'triagem sob demanda';
}

function eventTime(value: string): string {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function taskRolesForEvent(event: EventItem): Role[] {
  const group = event.metadata.group;
  if (group === 'retail_inventory') return ['clerk', 'owner'];
  if (group === 'clinic') return ['vet', 'clerk'];
  if (group === 'adoption') return ['vet', 'pet_adopter'];
  if (group === 'delivery_ops') return event.kind === 'delivery_restock' ? ['delivery', 'clerk'] : ['owner', 'clerk'];
  if (group === 'manual') return [roleFromMetadata(event.metadata.targetRole) ?? roleFromEvent(event) ?? 'owner'];
  if (event.kind === 'staff_arrival') return ['owner', 'vet', 'clerk'];
  return [roleFromEvent(event) ?? 'owner'];
}

function metadataText(event: EventItem, key: string): string | null {
  const value = event.metadata[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function metadataNumber(event: EventItem, key: string): number | null {
  const value = event.metadata[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function taskTitleForEvent(event: EventItem, role: Role): string {
  const product = metadataText(event, 'product');
  const petName = metadataText(event, 'petName');
  const clientName = metadataText(event, 'clientName');

  if (event.metadata.group === 'retail_inventory') {
    if (role === 'clerk') return product ? `Registrar venda de ${product}` : 'Registrar venda no caixa';
    return 'Acompanhar receita e estoque';
  }
  if (event.metadata.group === 'clinic') {
    if (role === 'vet') return petName ? `Atender ${petName}` : 'Atendimento clínico';
    return 'Separar medicação prescrita';
  }
  if (event.metadata.group === 'adoption') {
    if (role === 'vet') return petName ? `Avaliar adoção de ${petName}` : 'Avaliação de adoção';
    return clientName ? `Retorno para ${clientName}` : 'Retorno de adoção';
  }
  if (event.metadata.group === 'delivery_ops') {
    if (role === 'delivery') return product ? `Entregar ${product}` : 'Entrega de reposição';
    if (role === 'clerk') return product ? `Receber ${product}` : 'Receber mercadoria';
    return 'Autorizar reposição';
  }
  if (event.metadata.group === 'manual') return 'Interação pelo WhatsApp';
  if (event.metadata.group === 'schedule') {
    if (event.kind === 'owner_arrival') return 'Abertura do proprietário';
    if (event.kind === 'staff_arrival') return role === 'owner' ? 'Conferir chegada da equipe' : 'Preparar início de turno';
    if (event.kind === 'store_closing') return 'Fechamento operacional';
    if (event.kind === 'owner_departure') return 'Ativar plantão remoto';
    if (event.kind === 'store_closed') return 'Plantão de WhatsApp';
    if (event.kind === 'store_open') return 'Monitorar operação aberta';
  }
  return statusText(String(event.metadata.group ?? 'schedule'));
}

function taskBodyForEvent(event: EventItem, role: Role): string {
  const product = metadataText(event, 'product');
  const quantity = metadataNumber(event, 'quantity');
  const stockAfter = metadataNumber(event, 'stockAfter');

  if (event.metadata.group === 'retail_inventory' && role === 'clerk' && product) {
    return stockAfter === null
      ? `Finalize a baixa de ${product} e confira o pagamento.`
      : `Finalize a baixa de ${quantity ?? 1}x ${product}. Estoque estimado: ${stockAfter}.`;
  }
  if (event.metadata.group === 'delivery_ops' && product) {
    return quantity === null ? `Acompanhe a reposição de ${product}.` : `Acompanhe ${quantity} unidade(s) de ${product} até a conferência.`;
  }
  return event.summary;
}

function tasksFromEvents(events: EventItem[]): MessageItem[] {
  const seen = new Set<string>();
  const tasks: MessageItem[] = [];

  for (const event of events) {
    for (const role of taskRolesForEvent(event)) {
      const title = taskTitleForEvent(event, role);
      const body = taskBodyForEvent(event, role);
      const key = `${role}:${title}:${body}`;
      if (seen.has(key)) continue;
      seen.add(key);
      tasks.push({
        id: `${event.id}:${role}`,
        role,
        title,
        body,
        status: 'derived',
        createdAt: event.createdAt,
      });
    }
  }

  return tasks;
}

async function post(path: string, body?: unknown): Promise<void> {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(await response.text());
}

function normalizeState(raw: Partial<SimState> | null): SimState {
  return {
    report: raw?.report ?? {
      revenueCents: 0,
      expenseCents: 0,
      netCents: 0,
      eventCount: 0,
      lateStaffEvents: 0,
      openMessages: 0,
    },
    events: Array.isArray(raw?.events) ? raw.events : [],
    messages: Array.isArray(raw?.messages) ? raw.messages : [],
    subscriptions: Array.isArray(raw?.subscriptions) ? raw.subscriptions : [],
    actors: Array.isArray(raw?.actors) ? raw.actors : [],
    inventory: Array.isArray(raw?.inventory) ? raw.inventory : [],
    clock: raw?.clock ?? {
      day: 1,
      hour: 7,
      minute: 0,
      label: '07:00',
      phase: 'sincronizando',
      storeOpen: false,
    },
    generatedAt: raw?.generatedAt ?? new Date(0).toISOString(),
  };
}

export default function Home() {
  const [state, setState] = useState<SimState | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<Role | null>(null);
  const [theme, setTheme] = useState<Theme>('light');
  const [error, setError] = useState<string | null>(null);
  const autoAdvanceRef = useRef({ key: '', inFlight: false });

  async function load() {
    const response = await fetch(`${API_URL}/api/state?limit=40`, { cache: 'no-store' });
    if (!response.ok) throw new Error(await response.text());
    setState(normalizeState((await response.json()) as Partial<SimState> | null));
  }

  useEffect(() => {
    load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    const timer = window.setInterval(() => {
      load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const storedTheme = window.localStorage.getItem('petstore.theme');
    const preferredTheme: Theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    const nextTheme: Theme = storedTheme === 'dark' || storedTheme === 'light' ? storedTheme : preferredTheme;
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
  }, []);

  function changeTheme(nextTheme: Theme) {
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem('petstore.theme', nextTheme);
  }

  const latestMessages = useMemo(() => {
    const seen = new Set<string>();
    return (state?.messages ?? [])
      .filter((item) => {
        const key = `${item.role}:${item.title}:${messageBody(item.body)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 10);
  }, [state]);

  const latestTasks = useMemo(() => {
    const seen = new Set<string>();
    return [...latestMessages, ...tasksFromEvents(state?.events ?? [])]
      .filter((item) => {
        const key = `${item.role}:${item.title}:${messageBody(item.body)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 12);
  }, [latestMessages, state]);

  const selectedActor = useMemo(() => state?.actors.find((actor) => actor.role === selectedProfile) ?? null, [selectedProfile, state]);
  const selectedSubscription = useMemo(
    () => state?.subscriptions.find((subscription) => subscription.role === selectedProfile && subscription.status === 'active') ?? null,
    [selectedProfile, state],
  );
  const selectedActions = useMemo(() => {
    if (!selectedProfile) return [];
    return (state?.events ?? []).filter((event) => eventMatchesRole(event, selectedProfile)).slice(0, 8);
  }, [selectedProfile, state]);
  const selectedTasks = useMemo(() => {
    if (!selectedProfile) return [];
    return latestTasks.filter((item) => item.role === selectedProfile).slice(0, 5);
  }, [latestTasks, selectedProfile]);

  async function autoAdvance(chainKey: string) {
    const current = autoAdvanceRef.current;
    if (current.inFlight || current.key === chainKey) return;
    autoAdvanceRef.current = { key: chainKey, inFlight: true };
    try {
      await post('/api/tick');
      await load();
    } catch (err) {
      autoAdvanceRef.current.key = '';
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      autoAdvanceRef.current.inFlight = false;
    }
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <h1>Pet Store</h1>
        </div>
        <button
          type="button"
          className="theme-toggle"
          aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
          aria-pressed={theme === 'dark'}
          onClick={() => changeTheme(theme === 'dark' ? 'light' : 'dark')}
        >
          <span>Claro</span>
          <span>Escuro</span>
        </button>
      </section>

      {error && <p className="error">{error}</p>}

      <section className="dashboard">
        <div className="stage" aria-label="Pet Store simulation map">
          <SimulationCanvas state={state} onCycleComplete={autoAdvance} />
          <div className="stage-hud">
            <span>{state ? `Dia ${state.clock.day} ${state.clock.label} ${state.clock.storeOpen ? 'aberto' : 'fechado'}` : 'sincronizando'}</span>
          </div>
        </div>

        <aside className="side">
          <div className="panel finance">
            <p className="eyebrow">Caixa</p>
            <strong>{state ? money(state.report.netCents) : '...'}</strong>
            <span>Receita {state ? money(state.report.revenueCents) : '...'}</span>
            <span>Despesas {state ? money(Math.abs(state.report.expenseCents)) : '...'}</span>
          </div>

          <div className="panel roster">
            <p className="eyebrow">Equipe e pessoas</p>
            <div className="profile-list">
              {roles.map((role) => {
                const actor = state?.actors.find((item) => item.role === role);
                const name = displayNameForRole(actor?.name, role);
                return (
                  <button type="button" className="profile-button" key={role} onClick={() => setSelectedProfile(role)}>
                    <span>
                      <strong>{name}</strong>
                      <small>{profileInfo[role].title}</small>
                    </span>
                    <em>{statusText(actor?.status ?? '')}</em>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </section>

      {selectedProfile && (
        <div className="modal-backdrop" role="presentation" onClick={() => setSelectedProfile(null)}>
          <section
            aria-modal="true"
            className="profile-modal"
            role="dialog"
            aria-label={`Perfil de ${displayNameForRole(selectedActor?.name, selectedProfile)}`}
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <p className="eyebrow">{profileInfo[selectedProfile].title}</p>
                <h2>{displayNameForRole(selectedActor?.name, selectedProfile)}</h2>
              </div>
              <button type="button" className="icon-button" aria-label="Fechar" onClick={() => setSelectedProfile(null)}>
                ×
              </button>
            </header>

            <div className="profile-grid">
              <div>
                <p className="eyebrow">Agenda</p>
                <strong>{scheduleState(selectedProfile, state)}</strong>
                <span>{profileInfo[selectedProfile].schedule}</span>
              </div>
              <div>
                <p className="eyebrow">Situação</p>
                <strong>{statusText(selectedActor?.status ?? '')}</strong>
                <span>
                  {selectedSubscription
                    ? `WhatsApp ativo: ${selectedSubscription.displayName} (${selectedSubscription.activationCode})`
                    : 'Sem WhatsApp ativo conectado a este papel.'}
                </span>
              </div>
            </div>

            <div className="profile-section">
              <p className="eyebrow">Informações úteis</p>
              <p>{profileInfo[selectedProfile].focus}</p>
              <ul>
                {profileInfo[selectedProfile].notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>

            <div className="profile-section">
              <p className="eyebrow">Ações recentes</p>
              <div className="profile-feed">
                {selectedActions.length > 0 ? (
                  selectedActions.map((event) => (
                    <article key={event.id}>
                      <span>{eventTime(event.createdAt)}</span>
                      <strong>{event.summary}</strong>
                    </article>
                  ))
                ) : (
                  <p className="empty">Nenhuma ação recente para este perfil.</p>
                )}
              </div>
            </div>

            <div className="profile-section">
              <p className="eyebrow">Tarefas abertas</p>
              <div className="profile-feed">
                {selectedTasks.length > 0 ? (
                  selectedTasks.map((task) => (
                    <article key={task.id}>
                      <span>{eventTime(task.createdAt)}</span>
                      <strong>{task.title}</strong>
                      <small>{messageBody(task.body)}</small>
                    </article>
                  ))
                ) : (
                  <p className="empty">Nenhuma tarefa aberta para este perfil.</p>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      <section className="columns">
        <div className="panel">
          <p className="eyebrow">Interações</p>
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
          <p className="eyebrow">Tarefas dos papéis</p>
          <div className="feed">
            {latestTasks.map((item) => (
              <article className="message-item" key={item.id}>
                <span>{roleLabel(item.role)}</span>
                <div>
                  <strong>{item.title}</strong>
                  <small>{messageBody(item.body)}</small>
                </div>
              </article>
            ))}
          </div>
        </div>
        <div className="panel">
          <p className="eyebrow">Inventário</p>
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

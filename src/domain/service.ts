import { formatCents } from '../config';
import type { PetcareRepository } from './repository';
import { triageSymptoms } from './triage';
import type {
  AdoptionLead,
  AdoptionLeadRequest,
  Appointment,
  AppointmentRequest,
  CartItem,
  CartQuote,
  InventorySearchInput,
  Pet,
  PetSearchInput,
  Product,
  StaffNotification,
  TriageResult,
} from './types';

function tokenize(value: string): string[] {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

interface ProductSearchIndex {
  fingerprint: string;
  tokens: string[];
  uniqueTokens: Set<string>;
}

function productSearchFingerprint(product: Product): string {
  return [product.name, product.brand, product.category, product.sku, product.tags.join(' ')].join('|');
}

function scoreProduct(product: Product, index: ProductSearchIndex, queryTokens: string[], category?: string): number {
  let score = 0;

  for (const token of queryTokens) {
    if (index.uniqueTokens.has(token)) score += 5;
    else if (index.tokens.some((term) => term.includes(token))) score += 2;
  }

  if (category && product.category.toLowerCase() === category.toLowerCase()) score += 4;
  if (product.stockQty > 0) score += 2;
  return score;
}

function byBestProduct(a: { item: Product; score: number }, b: { item: Product; score: number }): number {
  if (b.score !== a.score) return b.score - a.score;
  if (b.item.stockQty !== a.item.stockQty) return b.item.stockQty - a.item.stockQty;
  return a.item.priceCents - b.item.priceCents;
}

export class PetcareService {
  private readonly productSearchIndexes = new Map<string, ProductSearchIndex>();

  constructor(private readonly repo: PetcareRepository) {}

  searchInventory(input: InventorySearchInput): Product[] {
    const products = this.repo.listProducts();
    const queryTokens = tokenize(input.query ?? '');
    const species = input.species && input.species !== 'all' ? input.species : undefined;
    const limit = Math.max(1, Math.min(input.limit ?? 8, 20));

    return products
      .filter((product) => (species ? product.species === species || product.species === 'all' : true))
      .map((item) => ({ item, score: scoreProduct(item, this.productSearchIndex(item), queryTokens, input.category) }))
      .filter(({ score }) => queryTokens.length === 0 || score > 0)
      .sort(byBestProduct)
      .slice(0, limit)
      .map(({ item }) => item);
  }

  private productSearchIndex(product: Product): ProductSearchIndex {
    const fingerprint = productSearchFingerprint(product);
    const cached = this.productSearchIndexes.get(product.id);
    if (cached?.fingerprint === fingerprint) return cached;
    const tokens = tokenize(fingerprint);
    const index = { fingerprint, tokens, uniqueTokens: new Set(tokens) };
    this.productSearchIndexes.set(product.id, index);
    return index;
  }

  listAdoptablePets(input: PetSearchInput = {}): Pet[] {
    return this.repo.listAvailablePets(input);
  }

  getPet(id: string): Pet | null {
    return this.repo.getPet(id);
  }

  triage(description: string): TriageResult {
    return triageSymptoms(description);
  }

  bookAppointment(input: AppointmentRequest): { appointment: Appointment; notification: StaffNotification } {
    const triage = this.triage(input.reason);
    const appointment = this.repo.createAppointment(input, triage.priority, triage.summary);
    const notification = this.repo.createNotification({
      audience: 'veterinary',
      title: `Consulta ${triage.priority}: ${input.petName}`,
      body: `${input.guardianName} (${input.phone}) pediu ${input.preferredWindow}. Motivo: ${input.reason}`,
      priority: triage.priority,
    });
    this.repo.recordInteraction(input.phone, 'internal', `Consulta solicitada: ${appointment.id}`, {
      appointmentId: appointment.id,
      priority: appointment.priority,
    });
    return { appointment, notification };
  }

  createAdoptionLead(input: AdoptionLeadRequest): { lead: AdoptionLead; pet: Pet; notification: StaffNotification } {
    const lead = this.repo.createAdoptionLead(input);
    const pet = this.repo.getPet(input.petId);
    if (!pet) throw new Error(`Pet not found after lead creation: ${input.petId}`);
    const notification = this.repo.createNotification({
      audience: 'adoption',
      title: `Novo interessado em adoção: ${pet.name}`,
      body: `${input.guardianName} (${input.phone}) quer adotar ${pet.name}. Moradia: ${input.housing}. Experiência: ${input.experience}.`,
      priority: 'routine',
    });
    this.repo.recordInteraction(input.phone, 'internal', `Lead de adoção criado: ${lead.id}`, {
      leadId: lead.id,
      petId: pet.id,
    });
    return { lead, pet, notification };
  }

  quoteCart(items: CartItem[]): CartQuote {
    if (items.length === 0) throw new Error('Cart must contain at least one item');
    const lines = items.map((item) => {
      const product = this.repo.getProduct(item.productId);
      if (!product) throw new Error(`Product not found: ${item.productId}`);
      const requestedQty = Math.max(1, item.quantity);
      const availableQty = product.stockQty;
      return {
        product,
        requestedQty,
        availableQty,
        lineTotalCents: product.priceCents * Math.min(requestedQty, availableQty),
      };
    });
    const unavailable = lines
      .filter((line) => line.availableQty < line.requestedQty)
      .map((line) => ({
        productId: line.product.id,
        requestedQty: line.requestedQty,
        availableQty: line.availableQty,
      }));
    return {
      lines,
      totalCents: lines.reduce((sum, line) => sum + line.lineTotalCents, 0),
      allAvailable: unavailable.length === 0,
      unavailable,
    };
  }

  reserveProducts(items: CartItem[], customer: { name: string; phone: string }): { quote: CartQuote; notification: StaffNotification } {
    const quote = this.quoteCart(items);
    if (!quote.allAvailable) {
      throw new Error(`Cart has unavailable quantities: ${JSON.stringify(quote.unavailable)}`);
    }
    for (const item of items) this.repo.reduceProductStock(item.productId, item.quantity);
    const notification = this.repo.createNotification({
      audience: 'inventory',
      title: `Reserva de produtos: ${customer.name}`,
      body: `${customer.name} (${customer.phone}) reservou ${quote.lines
        .map((line) => `${line.requestedQty}x ${line.product.name}`)
        .join(', ')}. Total ${formatCents(quote.totalCents)}.`,
      priority: 'routine',
    });
    this.repo.upsertCustomer(customer.name, customer.phone);
    this.repo.recordInteraction(customer.phone, 'internal', `Reserva de produtos: ${formatCents(quote.totalCents)}`, {
      totalCents: quote.totalCents,
      products: quote.lines.map((line) => line.product.id),
    });
    return { quote, notification };
  }

  listOpenNotifications(): StaffNotification[] {
    return this.repo.listOpenNotifications();
  }

  listInventorySnapshot(limit = 8): Product[] {
    return this.repo
      .listProducts()
      .sort((a, b) => {
        if (a.stockQty !== b.stockQty) return a.stockQty - b.stockQty;
        return a.name.localeCompare(b.name);
      })
      .slice(0, Math.max(1, Math.min(limit, 20)));
  }
}

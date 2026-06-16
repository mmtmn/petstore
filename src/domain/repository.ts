import { randomUUID } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import {
  mapAdoptionLead,
  mapAppointment,
  mapCustomer,
  mapPet,
  mapProduct,
  mapStaffNotification,
  toJson,
  type AdoptionLeadRequest,
  type AdoptionLeadRow,
  type AppointmentRequest,
  type AppointmentRow,
  type CustomerRow,
  type PetRow,
  type ProductRow,
  type StaffNotificationRow,
} from '../db/database';
import type {
  AdoptionLead,
  Appointment,
  Customer,
  Pet,
  PetSearchInput,
  PetStatus,
  Priority,
  Product,
  Species,
  StaffNotification,
} from './types';

function nowIso(): string {
  return new Date().toISOString();
}

function normalizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, '').trim();
}

export class PetcareRepository {
  constructor(private readonly db: Database) {}

  upsertCustomer(name: string, phone: string): Customer {
    const normalizedPhone = normalizePhone(phone);
    const now = nowIso();
    const existing = this.db
      .query('SELECT * FROM customers WHERE phone = $phone')
      .get({ phone: normalizedPhone }) as CustomerRow | null;

    if (existing) {
      this.db
        .query('UPDATE customers SET name = $name, updated_at = $updatedAt WHERE id = $id')
        .run({ id: existing.id, name, updatedAt: now });
      const updated = this.db.query('SELECT * FROM customers WHERE id = $id').get({ id: existing.id }) as CustomerRow;
      return mapCustomer(updated);
    }

    const id = randomUUID();
    this.db
      .query(
        'INSERT INTO customers (id, name, phone, created_at, updated_at) VALUES ($id, $name, $phone, $createdAt, $updatedAt)',
      )
      .run({ id, name, phone: normalizedPhone, createdAt: now, updatedAt: now });
    const created = this.db.query('SELECT * FROM customers WHERE id = $id').get({ id }) as CustomerRow;
    return mapCustomer(created);
  }

  listProducts(): Product[] {
    const rows = this.db.query('SELECT * FROM products WHERE active = 1').all() as ProductRow[];
    return rows.map(mapProduct);
  }

  getProduct(id: string): Product | null {
    const row = this.db.query('SELECT * FROM products WHERE id = $id AND active = 1').get({ id }) as ProductRow | null;
    return row ? mapProduct(row) : null;
  }

  reduceProductStock(id: string, quantity: number): Product {
    const product = this.getProduct(id);
    if (!product) throw new Error(`Product not found: ${id}`);
    if (quantity < 1) throw new Error('Quantity must be greater than zero');
    if (product.stockQty < quantity) {
      throw new Error(`Insufficient stock for ${product.name}: requested ${quantity}, available ${product.stockQty}`);
    }
    this.db
      .query('UPDATE products SET stock_qty = stock_qty - $quantity WHERE id = $id')
      .run({ id, quantity });
    const updated = this.getProduct(id);
    if (!updated) throw new Error(`Product disappeared after stock update: ${id}`);
    return updated;
  }

  listAvailablePets(input: PetSearchInput = {}): Pet[] {
    const rows = this.db.query('SELECT * FROM pets WHERE status = "available"').all() as PetRow[];
    const species = input.species && input.species !== 'all' ? input.species : undefined;
    const size = input.size && input.size !== 'any' ? input.size : undefined;
    const temperament = input.temperament?.trim().toLowerCase();
    const limit = input.limit ?? 10;

    return rows
      .map(mapPet)
      .filter((pet) => (species ? pet.species === species : true))
      .filter((pet) => (size ? pet.size === size : true))
      .filter((pet) =>
        temperament ? pet.temperament.some((item) => item.toLowerCase().includes(temperament)) : true,
      )
      .slice(0, Math.max(1, limit));
  }

  getPet(id: string): Pet | null {
    const row = this.db.query('SELECT * FROM pets WHERE id = $id').get({ id }) as PetRow | null;
    return row ? mapPet(row) : null;
  }

  updatePetStatus(id: string, status: PetStatus): Pet {
    this.db.query('UPDATE pets SET status = $status WHERE id = $id').run({ id, status });
    const updated = this.getPet(id);
    if (!updated) throw new Error(`Pet not found: ${id}`);
    return updated;
  }

  createAppointment(input: AppointmentRequest, priority: Priority, triageSummary: string): Appointment {
    const id = randomUUID();
    const createdAt = nowIso();
    this.upsertCustomer(input.guardianName, input.phone);
    this.db
      .query(`
        INSERT INTO appointments
          (id, guardian_name, phone, pet_name, species, reason, preferred_window, status, priority, triage_summary, created_at)
        VALUES
          ($id, $guardianName, $phone, $petName, $species, $reason, $preferredWindow, 'requested', $priority, $triageSummary, $createdAt)
      `)
      .run({
        id,
        guardianName: input.guardianName,
        phone: normalizePhone(input.phone),
        petName: input.petName,
        species: input.species,
        reason: input.reason,
        preferredWindow: input.preferredWindow,
        priority,
        triageSummary,
        createdAt,
      });
    const row = this.db.query('SELECT * FROM appointments WHERE id = $id').get({ id }) as AppointmentRow;
    return mapAppointment(row);
  }

  createAdoptionLead(input: AdoptionLeadRequest): AdoptionLead {
    const pet = this.getPet(input.petId);
    if (!pet) throw new Error(`Pet not found: ${input.petId}`);
    if (pet.status !== 'available') throw new Error(`Pet ${pet.name} is not available for adoption`);

    const id = randomUUID();
    const createdAt = nowIso();
    this.upsertCustomer(input.guardianName, input.phone);
    this.db.transaction(() => {
      this.db
        .query(`
          INSERT INTO adoption_leads
            (id, pet_id, guardian_name, phone, housing, experience, notes, status, created_at)
          VALUES
            ($id, $petId, $guardianName, $phone, $housing, $experience, $notes, 'new', $createdAt)
        `)
        .run({
          id,
          petId: input.petId,
          guardianName: input.guardianName,
          phone: normalizePhone(input.phone),
          housing: input.housing,
          experience: input.experience,
          notes: input.notes ?? null,
          createdAt,
        });
      this.db.query('UPDATE pets SET status = "pending" WHERE id = $petId').run({ petId: input.petId });
    })();

    const row = this.db.query('SELECT * FROM adoption_leads WHERE id = $id').get({ id }) as AdoptionLeadRow;
    return mapAdoptionLead(row);
  }

  createNotification(input: {
    audience: StaffNotification['audience'];
    title: string;
    body: string;
    priority: Priority;
  }): StaffNotification {
    const id = randomUUID();
    const createdAt = nowIso();
    this.db
      .query(`
        INSERT INTO staff_notifications (id, audience, title, body, priority, status, created_at)
        VALUES ($id, $audience, $title, $body, $priority, 'open', $createdAt)
      `)
      .run({ id, ...input, createdAt });
    const row = this.db
      .query('SELECT * FROM staff_notifications WHERE id = $id')
      .get({ id }) as StaffNotificationRow;
    return mapStaffNotification(row);
  }

  listOpenNotifications(): StaffNotification[] {
    const rows = this.db
      .query('SELECT * FROM staff_notifications WHERE status = "open" ORDER BY created_at DESC')
      .all() as StaffNotificationRow[];
    return rows.map(mapStaffNotification);
  }

  recordInteraction(phone: string, direction: 'inbound' | 'outbound' | 'internal', summary: string, metadata = {}): void {
    this.db
      .query(`
        INSERT INTO interaction_logs (id, phone, direction, summary, metadata, created_at)
        VALUES ($id, $phone, $direction, $summary, $metadata, $createdAt)
      `)
      .run({
        id: randomUUID(),
        phone: normalizePhone(phone),
        direction,
        summary,
        metadata: toJson(metadata),
        createdAt: nowIso(),
      });
  }

  listRecentAppointments(phone: string, limit = 5): Appointment[] {
    const rows = this.db
      .query('SELECT * FROM appointments WHERE phone = $phone ORDER BY created_at DESC LIMIT $limit')
      .all({ phone: normalizePhone(phone), limit }) as AppointmentRow[];
    return rows.map(mapAppointment);
  }

  listAppointmentsByPriority(priority: Priority): Appointment[] {
    const rows = this.db
      .query('SELECT * FROM appointments WHERE priority = $priority AND status = "requested" ORDER BY created_at ASC')
      .all({ priority }) as AppointmentRow[];
    return rows.map(mapAppointment);
  }
}

export { normalizePhone };

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Database } from 'bun:sqlite';
import type {
  AdoptionLead,
  AdoptionLeadRequest,
  Appointment,
  AppointmentRequest,
  Customer,
  Pet,
  PetStatus,
  Product,
  Species,
  StaffNotification,
} from '../domain/types';

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface DatabaseHandle {
  db: Database;
  close(): void;
}

export function openDatabase(path: string): DatabaseHandle {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true, strict: true });
  db.run('PRAGMA busy_timeout = 10000');
  db.run('PRAGMA foreign_keys = ON');
  if (path !== ':memory:') db.run('PRAGMA journal_mode = WAL');
  migrate(db);
  return {
    db,
    close: () => db.close(),
  };
}

export function migrate(db: Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      species TEXT NOT NULL,
      breed TEXT NOT NULL,
      age_months INTEGER NOT NULL,
      sex TEXT NOT NULL,
      size TEXT NOT NULL,
      temperament TEXT NOT NULL,
      health_notes TEXT NOT NULL,
      adoption_fee_cents INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('available', 'pending', 'adopted')),
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pets_status_species ON pets(status, species);

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      species TEXT NOT NULL,
      brand TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      stock_qty INTEGER NOT NULL CHECK (stock_qty >= 0),
      tags TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE INDEX IF NOT EXISTS idx_products_species_category ON products(species, category);
    CREATE INDEX IF NOT EXISTS idx_products_active_stock ON products(active, stock_qty);

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      guardian_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      pet_name TEXT NOT NULL,
      species TEXT NOT NULL,
      reason TEXT NOT NULL,
      preferred_window TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('requested', 'confirmed', 'cancelled')),
      priority TEXT NOT NULL CHECK (priority IN ('routine', 'urgent', 'emergency')),
      triage_summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_appointments_phone ON appointments(phone);
    CREATE INDEX IF NOT EXISTS idx_appointments_priority_status ON appointments(priority, status);

    CREATE TABLE IF NOT EXISTS adoption_leads (
      id TEXT PRIMARY KEY,
      pet_id TEXT NOT NULL REFERENCES pets(id),
      guardian_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      housing TEXT NOT NULL,
      experience TEXT NOT NULL,
      notes TEXT,
      status TEXT NOT NULL CHECK (status IN ('new', 'screening', 'approved', 'rejected')),
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_adoption_leads_pet ON adoption_leads(pet_id);

    CREATE TABLE IF NOT EXISTS staff_notifications (
      id TEXT PRIMARY KEY,
      audience TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      priority TEXT NOT NULL CHECK (priority IN ('routine', 'urgent', 'emergency')),
      status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_notifications_status_priority ON staff_notifications(status, priority);

    CREATE TABLE IF NOT EXISTS interaction_logs (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      direction TEXT NOT NULL,
      summary TEXT NOT NULL,
      metadata TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_interaction_logs_phone_created ON interaction_logs(phone, created_at);
  `);
}

export function seedDatabase(db: Database): void {
  const count = db.query<{ count: number }, []>('SELECT COUNT(*) AS count FROM pets').get()?.count ?? 0;
  if (count > 0) return;

  const now = new Date().toISOString();
  const insertPet = db.query(`
    INSERT INTO pets
      (id, name, species, breed, age_months, sex, size, temperament, health_notes, adoption_fee_cents, status, created_at)
    VALUES
      ($id, $name, $species, $breed, $ageMonths, $sex, $size, $temperament, $healthNotes, $adoptionFeeCents, $status, $createdAt)
  `);

  const pets: Pet[] = [
    {
      id: 'pet-luna',
      name: 'Luna',
      species: 'dog',
      breed: 'Vira-lata caramelo',
      ageMonths: 18,
      sex: 'female',
      size: 'medium',
      temperament: ['docil', 'ativa', 'boa com criancas'],
      healthNotes: 'Vacinada, castrada e vermifugada.',
      adoptionFeeCents: 9000,
      status: 'available',
      createdAt: now,
    },
    {
      id: 'pet-mingau',
      name: 'Mingau',
      species: 'cat',
      breed: 'SRD',
      ageMonths: 8,
      sex: 'male',
      size: 'small',
      temperament: ['calmo', 'carinhoso', 'apartamento'],
      healthNotes: 'FIV/FELV negativo, vacinas em dia.',
      adoptionFeeCents: 7000,
      status: 'available',
      createdAt: now,
    },
    {
      id: 'pet-bento',
      name: 'Bento',
      species: 'dog',
      breed: 'Shih-tzu',
      ageMonths: 48,
      sex: 'male',
      size: 'small',
      temperament: ['idosos', 'calmo', 'colo'],
      healthNotes: 'Precisa de escovação frequente; sem restrições clínicas.',
      adoptionFeeCents: 12000,
      status: 'available',
      createdAt: now,
    },
  ];

  for (const pet of pets) {
    insertPet.run({
      id: pet.id,
      name: pet.name,
      species: pet.species,
      breed: pet.breed,
      ageMonths: pet.ageMonths,
      sex: pet.sex,
      size: pet.size,
      temperament: JSON.stringify(pet.temperament),
      healthNotes: pet.healthNotes,
      adoptionFeeCents: pet.adoptionFeeCents,
      status: pet.status,
      createdAt: pet.createdAt,
    });
  }

  const insertProduct = db.query(`
    INSERT INTO products
      (id, sku, name, category, species, brand, price_cents, stock_qty, tags, active)
    VALUES
      ($id, $sku, $name, $category, $species, $brand, $priceCents, $stockQty, $tags, $active)
  `);

  const products: Product[] = [
    {
      id: 'prod-dog-food-sensitive',
      sku: 'DOG-FOOD-SENS-10KG',
      name: 'Ração cães adultos sensíveis 10kg',
      category: 'food',
      species: 'dog',
      brand: 'NamasPet',
      priceCents: 18990,
      stockQty: 12,
      tags: ['racao', 'ração', 'adulto', 'pele sensível', 'sem corante'],
      active: true,
    },
    {
      id: 'prod-cat-litter',
      sku: 'CAT-LITTER-4KG',
      name: 'Areia sanitária biodegradável 4kg',
      category: 'hygiene',
      species: 'cat',
      brand: 'EcoMiau',
      priceCents: 4990,
      stockQty: 25,
      tags: ['areia', 'biodegradável', 'controle odor'],
      active: true,
    },
    {
      id: 'prod-flea-combo',
      sku: 'ALL-FLEA-COMBO',
      name: 'Combo antipulgas cães e gatos até 10kg',
      category: 'health',
      species: 'all',
      brand: 'VetSafe',
      priceCents: 7990,
      stockQty: 8,
      tags: ['antipulgas', 'carrapato', 'preventivo'],
      active: true,
    },
    {
      id: 'prod-rabbit-hay',
      sku: 'RAB-HAY-1KG',
      name: 'Feno premium para coelhos 1kg',
      category: 'food',
      species: 'rabbit',
      brand: 'Campo Vivo',
      priceCents: 3490,
      stockQty: 6,
      tags: ['feno', 'coelho', 'fibra'],
      active: true,
    },
  ];

  for (const product of products) {
    insertProduct.run({
      id: product.id,
      sku: product.sku,
      name: product.name,
      category: product.category,
      species: product.species,
      brand: product.brand,
      priceCents: product.priceCents,
      stockQty: product.stockQty,
      tags: JSON.stringify(product.tags),
      active: product.active ? 1 : 0,
    });
  }
}

export function toJson<T extends JsonValue>(value: T): string {
  return JSON.stringify(value);
}

function parseJsonArray(raw: string): string[] {
  const parsed = JSON.parse(raw) as unknown;
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
}

interface PetRow {
  id: string;
  name: string;
  species: Species;
  breed: string;
  age_months: number;
  sex: Pet['sex'];
  size: Pet['size'];
  temperament: string;
  health_notes: string;
  adoption_fee_cents: number;
  status: PetStatus;
  created_at: string;
}

interface ProductRow {
  id: string;
  sku: string;
  name: string;
  category: string;
  species: Product['species'];
  brand: string;
  price_cents: number;
  stock_qty: number;
  tags: string;
  active: number;
}

interface CustomerRow {
  id: string;
  name: string;
  phone: string;
  created_at: string;
  updated_at: string;
}

interface AppointmentRow {
  id: string;
  guardian_name: string;
  phone: string;
  pet_name: string;
  species: Species;
  reason: string;
  preferred_window: string;
  status: Appointment['status'];
  priority: Appointment['priority'];
  triage_summary: string;
  created_at: string;
}

interface AdoptionLeadRow {
  id: string;
  pet_id: string;
  guardian_name: string;
  phone: string;
  housing: string;
  experience: string;
  notes: string | null;
  status: AdoptionLead['status'];
  created_at: string;
}

interface StaffNotificationRow {
  id: string;
  audience: StaffNotification['audience'];
  title: string;
  body: string;
  priority: StaffNotification['priority'];
  status: StaffNotification['status'];
  created_at: string;
}

export function mapPet(row: PetRow): Pet {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    breed: row.breed,
    ageMonths: row.age_months,
    sex: row.sex,
    size: row.size,
    temperament: parseJsonArray(row.temperament),
    healthNotes: row.health_notes,
    adoptionFeeCents: row.adoption_fee_cents,
    status: row.status,
    createdAt: row.created_at,
  };
}

export function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    species: row.species,
    brand: row.brand,
    priceCents: row.price_cents,
    stockQty: row.stock_qty,
    tags: parseJsonArray(row.tags),
    active: row.active === 1,
  };
}

export function mapCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapAppointment(row: AppointmentRow): Appointment {
  return {
    id: row.id,
    guardianName: row.guardian_name,
    phone: row.phone,
    petName: row.pet_name,
    species: row.species,
    reason: row.reason,
    preferredWindow: row.preferred_window,
    status: row.status,
    priority: row.priority,
    triageSummary: row.triage_summary,
    createdAt: row.created_at,
  };
}

export function mapAdoptionLead(row: AdoptionLeadRow): AdoptionLead {
  return {
    id: row.id,
    petId: row.pet_id,
    guardianName: row.guardian_name,
    phone: row.phone,
    housing: row.housing,
    experience: row.experience,
    notes: row.notes ?? undefined,
    status: row.status,
    createdAt: row.created_at,
  };
}

export function mapStaffNotification(row: StaffNotificationRow): StaffNotification {
  return {
    id: row.id,
    audience: row.audience,
    title: row.title,
    body: row.body,
    priority: row.priority,
    status: row.status,
    createdAt: row.created_at,
  };
}

export type {
  AdoptionLeadRequest,
  AppointmentRequest,
  PetRow,
  ProductRow,
  CustomerRow,
  AppointmentRow,
  AdoptionLeadRow,
  StaffNotificationRow,
};

export const SPECIES = ['dog', 'cat', 'bird', 'rabbit', 'other'] as const;
export type Species = (typeof SPECIES)[number];

export const PET_STATUSES = ['available', 'pending', 'adopted'] as const;
export type PetStatus = (typeof PET_STATUSES)[number];

export const APPOINTMENT_STATUSES = ['requested', 'confirmed', 'cancelled'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const PRIORITIES = ['routine', 'urgent', 'emergency'] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface Pet {
  id: string;
  name: string;
  species: Species;
  breed: string;
  ageMonths: number;
  sex: 'male' | 'female' | 'unknown';
  size: 'small' | 'medium' | 'large';
  temperament: string[];
  healthNotes: string;
  adoptionFeeCents: number;
  status: PetStatus;
  createdAt: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  species: Species | 'all';
  brand: string;
  priceCents: number;
  stockQty: number;
  tags: string[];
  active: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppointmentRequest {
  guardianName: string;
  phone: string;
  petName: string;
  species: Species;
  reason: string;
  preferredWindow: string;
}

export interface Appointment extends AppointmentRequest {
  id: string;
  status: AppointmentStatus;
  priority: Priority;
  triageSummary: string;
  createdAt: string;
}

export interface AdoptionLeadRequest {
  petId: string;
  guardianName: string;
  phone: string;
  housing: string;
  experience: string;
  notes?: string | undefined;
}

export interface AdoptionLead extends AdoptionLeadRequest {
  id: string;
  status: 'new' | 'screening' | 'approved' | 'rejected';
  createdAt: string;
}

export interface StaffNotification {
  id: string;
  audience: 'frontdesk' | 'veterinary' | 'adoption' | 'inventory';
  title: string;
  body: string;
  priority: Priority;
  status: 'open' | 'closed';
  createdAt: string;
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export interface CartLine {
  product: Product;
  requestedQty: number;
  availableQty: number;
  lineTotalCents: number;
}

export interface CartQuote {
  lines: CartLine[];
  totalCents: number;
  allAvailable: boolean;
  unavailable: Array<{ productId: string; requestedQty: number; availableQty: number }>;
}

export interface TriageResult {
  priority: Priority;
  summary: string;
  redFlags: string[];
  recommendedAction: string;
  disclaimer: string;
}

export interface InventorySearchInput {
  query?: string | undefined;
  species?: Species | 'all' | undefined;
  category?: string | undefined;
  limit?: number | undefined;
}

export interface PetSearchInput {
  species?: Species | 'all' | undefined;
  size?: Pet['size'] | 'any' | undefined;
  temperament?: string | undefined;
  limit?: number | undefined;
}

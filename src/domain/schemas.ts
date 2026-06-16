import { z } from 'zod';
import { SPECIES } from './types';

export const speciesSchema = z.enum(SPECIES);

export const inventorySearchSchema = z.object({
  query: z.string().trim().optional(),
  species: z.union([speciesSchema, z.literal('all')]).optional(),
  category: z.string().trim().optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

export const petSearchSchema = z.object({
  species: z.union([speciesSchema, z.literal('all')]).optional(),
  size: z.enum(['small', 'medium', 'large', 'any']).optional(),
  temperament: z.string().trim().optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

export const appointmentRequestSchema = z.object({
  guardianName: z.string().trim().min(2),
  phone: z.string().trim().min(8),
  petName: z.string().trim().min(1),
  species: speciesSchema,
  reason: z.string().trim().min(3),
  preferredWindow: z.string().trim().min(3),
});

export const adoptionLeadRequestSchema = z.object({
  petId: z.string().trim().min(1),
  guardianName: z.string().trim().min(2),
  phone: z.string().trim().min(8),
  housing: z.string().trim().min(3),
  experience: z.string().trim().min(3),
  notes: z.string().trim().optional(),
});

export const cartItemSchema = z.object({
  productId: z.string().trim().min(1),
  quantity: z.number().int().min(1).max(50),
});

export const reserveProductsSchema = z.object({
  customer: z.object({
    name: z.string().trim().min(2),
    phone: z.string().trim().min(8),
  }),
  items: z.array(cartItemSchema).min(1).max(20),
});

export const triageSchema = z.object({
  description: z.string().trim().min(1),
});

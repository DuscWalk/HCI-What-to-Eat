import { z } from 'zod';

const uuid = z.string().uuid().transform((id) => id.toLowerCase());
export const selectionQuerySchema = z.object({}).strict();
export const selectionSchema = z.object({
  requestId: uuid,
  shopId: uuid,
  shopListingId: uuid.nullable().optional(),
  dishIds: z.array(uuid).min(1).refine(ids => new Set(ids).size === ids.length, 'Duplicate dishes.').transform(ids => [...ids].sort()),
}).strict();

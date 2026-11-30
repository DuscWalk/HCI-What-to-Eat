import { z } from 'zod';

const uuid = z.string().uuid().transform((id) => id.toLowerCase());
export const selectionQuerySchema = z.object({}).strict();
export const selectionSchema = z.object({
  requestId: uuid,
  shopId: uuid,
  shopListingId: uuid.nullable().optional(),
}).strict();

import { z } from 'zod';

const uuid = z.string().uuid().transform((id) => id.toLowerCase());
export const selectionQuerySchema = z.object({}).strict();
export const selectionSchema = z.object({
  requestId: uuid,
  shopId: uuid,
  shopListingId: uuid.nullable().optional(),
  dishIds: z.array(uuid).min(1).refine(ids => new Set(ids).size === ids.length, 'Duplicate dishes.').transform(ids => [...ids].sort()),
}).strict();
// 整组选定：一组最多 10 家店，每家店一条，requestId 和店铺都不能重复。
export const selectionBatchSchema = z.object({
  items: z.array(selectionSchema).min(1).max(10)
    .refine(items => new Set(items.map(item => item.requestId)).size === items.length, 'Duplicate request IDs.')
    .refine(items => new Set(items.map(item => item.shopId)).size === items.length, 'Duplicate shops.'),
  recordAlternatives: z.boolean().optional(),
}).strict();
export const candidateSelectionSchema = selectionSchema.extend({ recordAlternatives: z.boolean().optional() });

import { z } from 'zod';
import { PLATFORM_CODES } from './catalog.types.js';

export const INT_MAX = 2_147_483_647;
export const platformCodeSchema = z.enum(PLATFORM_CODES);
export const availabilitySchema = z.enum(['AVAILABLE', 'UNAVAILABLE', 'UNKNOWN']);
export const portionSchema = z.enum(['SMALL', 'REGULAR', 'LARGE']);
export const nonnegativeIntSchema = z.number().int().min(0).max(INT_MAX);
export const storedTagsSchema = z.array(z.string().min(1).max(32).refine((tag) => tag.trim() === tag))
  .max(20).refine((tags) => new Set(tags).size === tags.length);

const queryInteger = (fallback: number, max: number) => z.string().regex(/^[0-9]+$/)
  .transform(Number).pipe(z.number().int().min(1).max(max)).optional().default(String(fallback));
const pagination = { page: queryInteger(1, INT_MAX), pageSize: queryInteger(20, 100) };
export const shopQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  category: z.string().min(1).max(100).refine((value) => value.trim().length > 0).optional(),
  ...pagination,
}).strict();
export const dishQuerySchema = shopQuerySchema.extend({ shopId: z.string().uuid().optional() });
export const discoveryQuerySchema = shopQuerySchema.extend({
  sort: z.enum(['QUALITY', 'RATING', 'DISTANCE']).default('QUALITY'),
  view: z.literal('compact').optional(),
  refreshSeed: z.string().regex(/^[a-f0-9]{8}$/).optional(),
});
export const idParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const emptyQuerySchema = z.object({}).strict();
export const offerConditionsSchema = z.object({
  maxPriceCents: nonnegativeIntSchema.optional(),
  maxEtaMinutes: nonnegativeIntSchema.optional(),
}).strict();
export type ShopQuery = z.infer<typeof shopQuerySchema>;
export type DishQuery = z.infer<typeof dishQuerySchema>;

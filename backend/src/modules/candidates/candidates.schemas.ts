import { z } from 'zod';

const uuid = z.string().uuid().transform((id) => id.toLowerCase());
export const emptySchema = z.object({}).strict();
export const dishParamsSchema = z.object({ dishId: uuid }).strict();
const pageNumber = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().safe());
export const candidateQuerySchema = z.object({
  status: z.enum(['ACTIVE', 'DELETED', 'EXPIRED']).default('ACTIVE'),
  page: pageNumber.default('1'),
  pageSize: pageNumber.pipe(z.number().max(100)).default('20'),
}).strict();
export const chosenListingSchema = z.object({ chosenListingId: uuid.nullable() }).strict();
export const replaceSchema = z.object({ fromDishId: uuid, toDishId: uuid }).strict()
  .refine((value) => value.fromDishId !== value.toDishId, { path: ['toDishId'], message: 'Different dishes required.' });

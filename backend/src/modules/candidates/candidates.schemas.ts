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
export const CANDIDATE_MAX_QUANTITY = 9;
// PATCH 可单独改平台或份数，也可一起改；至少带一项。
export const candidatePatchSchema = z.object({
  chosenListingId: uuid.nullable().optional(),
  quantity: z.number().int().min(1).max(CANDIDATE_MAX_QUANTITY).optional(),
}).strict().refine((value) => value.chosenListingId !== undefined || value.quantity !== undefined, { message: 'Nothing to update.' });
export const replaceSchema = z.object({ fromDishId: uuid, toDishId: uuid }).strict()
  .refine((value) => value.fromDishId !== value.toDishId, { path: ['toDishId'], message: 'Different dishes required.' });

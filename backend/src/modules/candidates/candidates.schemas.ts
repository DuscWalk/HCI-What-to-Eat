import { z } from 'zod';

const uuid = z.string().uuid().transform((id) => id.toLowerCase());
export const emptySchema = z.object({}).strict();
export const dishParamsSchema = z.object({ dishId: uuid }).strict();
/** 单菜操作的分组；不带时落在用户的第一个分组。 */
export const groupQuerySchema = z.object({ groupId: uuid.optional() }).strict();
export const groupParamsSchema = z.object({ groupId: uuid }).strict();
export const groupShopParamsSchema = z.object({ groupId: uuid, shopId: uuid }).strict();
const groupName = z.string().trim().min(1).max(12);
export const groupCreateSchema = z.object({ name: groupName.optional() }).strict();
export const groupOrderSchema = z.object({
  groupIds: z.array(uuid).min(1).refine(ids => new Set(ids).size === ids.length),
}).strict();
export const groupRenameSchema = z.object({ name: groupName }).strict();
export const groupShopSchema = z.object({ shopListingId: uuid.nullable() }).strict();
const pageNumber = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().safe());
export const candidateQuerySchema = z.object({
  status: z.enum(['ACTIVE', 'DELETED', 'EXPIRED']).default('ACTIVE'),
  page: pageNumber.default('1'),
  pageSize: pageNumber.pipe(z.number().max(100)).default('20'),
  groupId: uuid.optional(),
}).strict();
export const CANDIDATE_MAX_QUANTITY = 9;
// PATCH 可单独改平台或份数，也可一起改；至少带一项。
export const candidatePatchSchema = z.object({
  chosenListingId: uuid.nullable().optional(),
  quantity: z.number().int().min(1).max(CANDIDATE_MAX_QUANTITY).optional(),
}).strict().refine((value) => value.chosenListingId !== undefined || value.quantity !== undefined, { message: 'Nothing to update.' });
export const replaceSchema = z.object({ fromDishId: uuid, toDishId: uuid }).strict()
  .refine((value) => value.fromDishId !== value.toDishId, { path: ['toDishId'], message: 'Different dishes required.' });

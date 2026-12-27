import { z } from 'zod';

export const kinds = ['SELECTED', 'CANDIDATE_NOT_SELECTED', 'PREVIOUSLY_ORDERED'] as const;
export type RecordKind = (typeof kinds)[number];
const pageNumber = (fallback: number, max: number) => z.string().regex(/^\d+$/).transform(Number)
  .pipe(z.number().int().min(1).max(max)).optional().default(String(fallback));
const paging = {
  page: pageNumber(1, 2_147_483_647),
  pageSize: pageNumber(20, 100),
  kind: z.enum(kinds).optional(),
  source: z.enum(['USER_ACTION', 'MOCK_HISTORY']).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
};
export const shopsQuery = z.object(paging).strict();
export const recordsQuery = z.object({ ...paging, shopId: z.string().uuid().optional() }).strict();
export const recordParams = z.object({ id: z.string().uuid() }).strict();
export const emptyQuery = z.object({}).strict();
export const patchBody = z.object({
  reason: z.string().max(200).nullable().optional(),
  useForRecommendation: z.boolean().optional(),
}).strict().refine(body => Object.keys(body).length > 0);
export type RecordQuery = { page?: number; pageSize?: number; kind?: RecordKind; shopId?: string; source?: 'USER_ACTION' | 'MOCK_HISTORY'; from?: string; to?: string };

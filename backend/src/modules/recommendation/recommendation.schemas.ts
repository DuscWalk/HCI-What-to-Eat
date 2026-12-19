import { z } from 'zod';
import { nonnegativeIntSchema, portionSchema } from '../catalog/catalog.schemas.js';
import { RECOMMENDATION_COUNT_MAX } from '../profile/profile.schemas.js';

const tags = z.array(z.string().trim().min(1).max(32)).max(20).transform((values) => [...new Set(values)]);
export const conditionsSchema = z.object({
  maxPriceCents: nonnegativeIntSchema.optional(),
  maxEtaMinutes: nonnegativeIntSchema.optional(),
  maxDistanceMeters: nonnegativeIntSchema.optional(),
  tasteTags: tags.optional(),
  avoidTags: tags.optional(),
  portion: portionSchema.optional(),
}).strict();
export const recommendationBodySchema = z.object({ conditions: conditionsSchema.optional() }).strict();
export const dishRecommendationBodySchema = recommendationBodySchema.extend({
  offset: nonnegativeIntSchema.optional().default(0),
  pageSize: z.number().int().min(1).max(RECOMMENDATION_COUNT_MAX).optional().default(3),
});
export type Conditions = z.infer<typeof conditionsSchema>;

export const historyRecordSchema = z.object({
  id: z.string().uuid(), userId: z.string().uuid(), shopId: z.string().uuid(), dishId: z.string().uuid().nullable(),
  dishIds: z.array(z.string().uuid()).optional(),
  dishNames: z.array(z.string()).optional(),
  kind: z.enum(['SELECTED', 'CANDIDATE_NOT_SELECTED', 'PREVIOUSLY_ORDERED']),
  source: z.enum(['USER_ACTION', 'MOCK_HISTORY']), occurredAt: z.date(),
  deletedAt: z.date().nullable(), useForRecommendation: z.boolean(),
}).refine((record) => record.kind === 'PREVIOUSLY_ORDERED'
  ? record.source === 'MOCK_HISTORY' : record.source === 'USER_ACTION', 'Record kind/source mismatch.');

import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import type { CatalogEntry, DishDTO, InvalidOfferDiagnostic, ShopDTO } from '../catalog/index.js';
import type { TrustedProfileContext } from '../profile/index.js';
import type { Conditions, historyRecordSchema } from './recommendation.schemas.js';

export type RecommendationHistoryRecord = z.infer<typeof historyRecordSchema>;
/** C owns loading/filtering its records. The transaction and identity come from the server. */
export type RecommendationHistoryLoader = (input: {
  tx: Prisma.TransactionClient; userId: string; now: Date;
}) => Promise<readonly RecommendationHistoryRecord[]>;
export type RecommendationContext = TrustedProfileContext & { records?: readonly RecommendationHistoryRecord[] };
export type RecommendationCategory = 'FAMILIAR' | 'FAMILIAR_SHOP_NEW_DISH' | 'LOW_RISK_NEW_SHOP' | 'GENERAL';
export type RecommendationDish = { dish: DishDTO; matchingOfferIds: string[]; lowestMatchingOfferId: string | null };
export type RecommendationDTO = {
  items: { shop: ShopDTO; dishes: RecommendationDish[]; category: RecommendationCategory }[];
  requestedShopCount: number;
  noveltySlotFilled: boolean;
};
export type QualityWeights = { sales: number; rating: number; negativeReview: number };
export type RecommendationPolicy = {
  qualityWeights: Readonly<QualityWeights>;
  /** Null leaves LOW_RISK_NEW_SHOP disabled until a trial admission threshold is chosen. */
  lowRiskMinimumScore: number | null;
};
export type RecommendInput = {
  catalog: readonly CatalogEntry[];
  /** This request's own conditions; saved taste weights reach ranking through context, never through here. */
  conditions: Conditions;
  context: RecommendationContext;
  requestedShopCount: number;
  now: Date;
  policy?: RecommendationPolicy;
};
export type RecommendationComputation = { data: RecommendationDTO; diagnostics: InvalidOfferDiagnostic[] };

import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import type { CatalogEntry, DishDTO, InvalidOfferDiagnostic, ShopDTO } from '../catalog/index.js';
import type { TrustedProfileContext } from '../profile/index.js';
import type { Conditions, historyRecordSchema } from './recommendation.schemas.js';
import type { TasteMapping } from './taste.js';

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
  /** Null disables all new-shop promotions, not familiar-shop discoveries. */
  lowRiskMinimumScore: number | null;
  /** The drawer may identify a high-rated shop without inventing a missing review rate. */
  allowHighRatingFallback?: boolean;
};
export type RecommendInput = {
  catalog: readonly CatalogEntry[];
  diet?: import('../semantics/profile.js').DietProfile;
  /** This request's own conditions; saved taste weights reach ranking through context, never through here. */
  conditions: Conditions;
  context: RecommendationContext;
  requestedShopCount: number;
  now: Date;
  policy?: RecommendationPolicy;
  /** 可选的自定义口味语义映射（由线 A / LLM 分类层注入）。 */
  tasteMappings?: ReadonlyMap<string, TasteMapping>;
  /** 可选的动态口味微调参数（为后续 L2 预留，引擎内部限制上下限）。 */
  dynamicTasteBoosts?: Readonly<Record<string, number>>;
};
export type RecommendationComputation = { data: RecommendationDTO; diagnostics: InvalidOfferDiagnostic[] };

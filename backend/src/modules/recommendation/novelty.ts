import type { ShopListingDTO } from '../catalog/catalog.types.js';
import type { RecommendationPolicy } from './recommendation.types.js';
import { qualityScore } from './quality.js';

export type Novelty = 'FAMILIAR_SHOP_NEW_DISH' | 'LOW_RISK_NEW_SHOP' | 'HIGH_RATED_NEW_SHOP' | 'HIGH_RATED_PICK';

// The drawer displays the cheapest matching offer. Never borrow a rating from a
// different platform (even if both offers meet the user's price and ETA limits).
export function newShopPick(listing: ShopListingDTO, maxSales: number, policy: RecommendationPolicy): Novelty | undefined {
  const { ratingTenths, salesCount, negativeReviewRatePermille } = listing;
  if (policy.lowRiskMinimumScore === null || ratingTenths === null || salesCount === null) return;
  if (negativeReviewRatePermille === null) {
    // Separate, stricter evidence path. This is not an imputed three-metric score.
    if (policy.allowHighRatingFallback && ratingTenths >= 48 && salesCount >= 1000) return 'HIGH_RATED_NEW_SHOP';
    return;
  }
  if (ratingTenths < 47 || salesCount < 500 || negativeReviewRatePermille > 30) return;
  const score = qualityScore(listing, maxSales, policy.qualityWeights);
  if (score !== null && score >= policy.lowRiskMinimumScore) return 'LOW_RISK_NEW_SHOP';
}

type RankedDish = { value: { dish: { shopId: string } }; novelty?: Novelty };

export function preferredNovelty<T extends RankedDish>(batch: readonly T[]) {
  return batch.find(item => item.novelty === 'FAMILIAR_SHOP_NEW_DISH') ?? batch.find(item => item.novelty);
}

/** Build one deterministic sequence before slicing it. A promoted dish is consumed
 * once; its displaced neighbour stays in the queue for the next batch. */
export function reserveNovelty<T extends RankedDish>(ordered: readonly T[], pageSize: number) {
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new RangeError('Invalid page size.');
  const picks = ordered.filter(item => item.novelty);
  const consumed = new Set<T>();
  let carry: T | undefined;
  const selected = new Set<T>();
  const result: T[] = [];
  let next = 0, nextPick = 0;
  while (carry || next < ordered.length) {
    const batch: T[] = carry ? [carry] : [];
    carry = undefined;
    while (batch.length < pageSize && next < ordered.length) {
      const item = ordered[next++]!;
      if (!consumed.has(item)) batch.push(item);
    }
    const natural = preferredNovelty(batch);
    if (natural) {
      selected.add(natural);
    } else if (batch.length > 1) {
      while (nextPick < picks.length && consumed.has(picks[nextPick]!)) nextPick++;
      const pick = picks[nextPick];
      if (pick) {
        // Keep the top choices and avoid introducing a second dish from the same shop.
        const sameShop = batch.findIndex(item => item.value.dish.shopId === pick.value.dish.shopId);
        const displaced = batch.splice(sameShop < 0 ? batch.length - 1 : sameShop, 1)[0]!;
        batch.push(pick);
        selected.add(pick);
        carry = displaced;
      }
    }
    for (const item of batch) if (item.novelty) consumed.add(item);
    result.push(...batch);
  }
  return { result, selected };
}

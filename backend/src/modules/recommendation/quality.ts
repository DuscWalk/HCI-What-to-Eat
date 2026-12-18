import type { ShopListingDTO } from '../catalog/catalog.types.js';
import type { QualityWeights } from './recommendation.types.js';

/** Missing quality metrics remain unknown; never substitute zero. 销量采用对数归一化，避免超级头部店碾压普通好店。 */
export function qualityScore(listing: ShopListingDTO, maxSales: number, weights: Readonly<QualityWeights>): number | null {
  const { salesCount, ratingTenths, negativeReviewRatePermille } = listing;
  if (salesCount === null || ratingTenths === null || negativeReviewRatePermille === null) return null;
  const salesScore = maxSales === 0 ? 0 : Math.log1p(salesCount) / Math.log1p(maxSales);
  return weights.sales * salesScore
    + weights.rating * (ratingTenths / 50)
    + weights.negativeReview * (1 - negativeReviewRatePermille / 1000);
}

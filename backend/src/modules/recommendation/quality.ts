import type { ShopListingDTO } from '../catalog/catalog.types.js';
import type { QualityWeights } from './recommendation.types.js';

/** Missing quality metrics remain unknown; never substitute zero. */
export function qualityScore(listing: ShopListingDTO, maxSales: number, weights: Readonly<QualityWeights>): number | null {
  const { salesCount, ratingTenths, negativeReviewRatePermille } = listing;
  if (salesCount === null || ratingTenths === null || negativeReviewRatePermille === null) return null;
  return weights.sales * (maxSales === 0 ? 0 : salesCount / maxSales)
    + weights.rating * (ratingTenths / 50)
    + weights.negativeReview * (1 - negativeReviewRatePermille / 1000);
}

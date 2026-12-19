import type { QualityWeights, RecommendationPolicy } from './recommendation.types.js';

export const DEFAULT_QUALITY_WEIGHTS: Readonly<QualityWeights> = Object.freeze({
  sales: 1 / 3, rating: 1 / 3, negativeReview: 1 / 3,
});
export const DEFAULT_RECOMMENDATION_POLICY: RecommendationPolicy = Object.freeze({
  qualityWeights: DEFAULT_QUALITY_WEIGHTS,
  lowRiskMinimumScore: null,
});

// Trial policy for the dish drawer; grouped clients keep their opt-in contract.
export const DEFAULT_DRAWER_POLICY: RecommendationPolicy = Object.freeze({
  ...DEFAULT_RECOMMENDATION_POLICY,
  lowRiskMinimumScore: 0.90,
  allowHighRatingFallback: true,
});

export function validatePolicy(policy: RecommendationPolicy): void {
  const values = Object.values(policy.qualityWeights);
  if (Object.keys(policy.qualityWeights).sort().join(',') !== 'negativeReview,rating,sales'
    || values.length !== 3 || values.some((value) => !Number.isFinite(value) || value < 0)
    || Math.abs(values.reduce((sum, value) => sum + value, 0) - 1) > 1e-9
    || (policy.allowHighRatingFallback !== undefined && typeof policy.allowHighRatingFallback !== 'boolean')
    || (policy.lowRiskMinimumScore !== null && (!Number.isFinite(policy.lowRiskMinimumScore)
      || policy.lowRiskMinimumScore < 0 || policy.lowRiskMinimumScore > 1))) {
    throw new RangeError('Invalid recommendation policy.');
  }
}

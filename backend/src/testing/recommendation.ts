import type { CatalogEntry } from '../modules/catalog/index.js';
import type { RecommendationContext, RecommendationHistoryRecord } from '../modules/recommendation/index.js';
import { DEFAULT_USER_SETTINGS } from '../modules/profile/profile.schemas.js';

export const fixtureId = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
export const RECOMMENDATION_NOW = new Date('2026-11-29T08:00:00.000Z');
export function makeEntry(shopNumber = 1, dishNumber = 101): CatalogEntry {
  const shopId = fixtureId(shopNumber), dishId = fixtureId(dishNumber), listingId = fixtureId(2000 + shopNumber);
  return {
    dish: { id: dishId, shopId, name: `菜品${dishNumber}`, imageUrl: null, category: '盖饭', randomEligible: true,
      tasteTags: ['辣'], allergenTags: [], portion: 'REGULAR' },
    shop: { id: shopId, name: `店铺${shopNumber}`, imageUrl: null, category: '中餐', distanceMeters: 1000, source: 'MOCK',
      platformListings: [{ id: listingId, shopId, platformCode: 'MEITUAN', availability: 'AVAILABLE',
        etaMinutes: 20, deliveryFeeCents: 0, ratingTenths: 45, salesCount: 100, negativeReviewRatePermille: 10 }] },
    dishListings: [{ id: fixtureId(3000 + dishNumber), dishId, shopId, shopListingId: listingId,
      availability: 'AVAILABLE', priceCents: 1000, packagingFeeCents: 0, discountCents: 0 }],
  };
}
export function makeContext(overrides: Partial<RecommendationContext> = {}): RecommendationContext {
  const defaults = structuredClone(DEFAULT_USER_SETTINGS);
  return { userId: fixtureId(9000), consents: defaults.consents, settings: defaults.settings,
    authorizedPreferences: defaults.preferences, ...overrides };
}
export function makeHistory(overrides: Partial<RecommendationHistoryRecord> = {}): RecommendationHistoryRecord {
  return { id: fixtureId(8001), userId: fixtureId(9000), shopId: fixtureId(1), dishId: null,
    kind: 'PREVIOUSLY_ORDERED', source: 'MOCK_HISTORY', occurredAt: new Date(RECOMMENDATION_NOW.getTime() - 1000),
    deletedAt: null, useForRecommendation: true, ...overrides };
}

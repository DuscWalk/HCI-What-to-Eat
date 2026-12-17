import type { PrismaClient } from '@prisma/client';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import { getTrustedProfileContext } from '../profile/index.js';
import { DEFAULT_QUALITY_WEIGHTS } from '../recommendation/recommendation.policy.js';
import { qualityScore } from '../recommendation/quality.js';
import type { RecommendationHistoryLoader } from '../recommendation/recommendation.types.js';
import { loadCatalog, reportInvalidOffer } from './catalog.service.js';
import { discoverySearch, matchesBrowseCategory } from './discovery-match.js';
import { rankDiscovery } from './discovery-ranking.js';
import { compareText, resolveDishOffers } from './offers.js';
import type { CatalogDiagnostics, DishDTO, ShopDTO } from './catalog.types.js';

export type DiscoveryQuery = { q?: string; category?: string; sort: 'QUALITY' | 'RATING' | 'DISTANCE'; page: number; pageSize: number; refreshSeed?: string };
export async function listDiscovery(prisma: PrismaClient, query: DiscoveryQuery, diagnose: CatalogDiagnostics = reportInvalidOffer,
  personalization?: { userId: string; now: Date; loadHistory: RecommendationHistoryLoader }) {
  const { catalog, profile, history } = await runSqliteWriteTransaction(prisma, async tx => {
    const catalog = await loadCatalog(tx);
    if (!personalization) return { catalog, profile: null, history: [] };
    const { userId, now, loadHistory } = personalization;
    const profile = await getTrustedProfileContext(tx, userId);
    const history = profile.consents.history ? await loadHistory({ tx, userId, now }) : [];
    return { catalog, profile, history };
  });
  const groups = new Map<string, { shop: ShopDTO; dishes: DishDTO[] }>();
  for (const entry of catalog) {
    const resolved = resolveDishOffers({ dish: entry.dish, shopListings: entry.shop.platformListings, dishListings: entry.dishListings });
    for (const offer of resolved.offers) if (offer.priceStatus === 'INVALID') diagnose({ offerId: offer.id, code: offer.priceIssueCode });
    if (!groups.has(entry.shop.id)) groups.set(entry.shop.id, { shop: entry.shop, dishes: [] });
    groups.get(entry.shop.id)!.dishes.push({ ...entry.dish, shop: entry.shop,
      offers: resolved.offers, lowestComparableOfferId: resolved.lowestComparableOfferId });
  }
  const search = query.q ? discoverySearch(query.q) : undefined;
  const category = query.category;
  const matched = [...groups.values()].flatMap((group) => {
    if (!search && !category) return [group];
    const { shop, dishes } = group;
    const shopMatchesSearch = !search || search(shop.name, shop.category);
    const shopMatchesCategory = !category || matchesBrowseCategory(category, shop.category);
    const matchedDishIds = dishes.filter((dish) => {
      const dishMatchesSearch = search?.(dish.name, dish.category, dish.tasteTags ?? []) ?? false;
      const dishMatchesCategory = !!category && matchesBrowseCategory(category, dish.name, dish.category);
      return (shopMatchesSearch || dishMatchesSearch) && (shopMatchesCategory || dishMatchesCategory)
        && (dishMatchesSearch || dishMatchesCategory);
    }).map((dish) => dish.id);
    return matchedDishIds.length || (shopMatchesSearch && shopMatchesCategory)
      ? [{ ...group, matchedDishIds }]
      : [];
  });
  const listings = (group: typeof matched[number]) => group.shop.platformListings.filter((listing) => listing.availability === 'AVAILABLE');
  const maxSales = Math.max(0, ...matched.flatMap((group) => listings(group).filter((listing) =>
    listing.salesCount !== null && listing.ratingTenths !== null && listing.negativeReviewRatePermille !== null).map((listing) => listing.salesCount!)));
  const score = (group: typeof matched[number]) => Math.max(-1, ...listings(group).map((listing) =>
    query.sort === 'RATING' ? listing.ratingTenths ?? -1 : qualityScore(listing, maxSales, DEFAULT_QUALITY_WEIGHTS) ?? -1));
  matched.sort((a, b) => (query.sort === 'DISTANCE'
    ? (a.shop.distanceMeters ?? Infinity) - (b.shop.distanceMeters ?? Infinity) : score(b) - score(a))
    || compareText(a.shop.id, b.shop.id));
  const now = personalization?.now ?? new Date();
  const ordered = rankDiscovery(matched, query, score, profile?.authorizedPreferences.tasteWeights ?? {},
    history.filter(record => record.userId === profile?.userId && record.deletedAt === null
      && record.useForRecommendation && record.occurredAt <= now), now);
  return { items: ordered.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
    page: query.page, pageSize: query.pageSize, total: matched.length };
}

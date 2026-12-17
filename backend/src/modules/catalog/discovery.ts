import type { PrismaClient } from '@prisma/client';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import { getTrustedProfileContext } from '../profile/index.js';
import { DEFAULT_QUALITY_WEIGHTS } from '../recommendation/recommendation.policy.js';
import { qualityScore } from '../recommendation/quality.js';
import type { RecommendationHistoryLoader } from '../recommendation/recommendation.types.js';
import { loadCatalog, reportInvalidOffer } from './catalog.service.js';
import { browseDishCategoryRelevance, discoverySearch, matchesBrowseCategory } from './discovery-match.js';
import { categoryShopTier, mixCategoryShops, rankDiscovery } from './discovery-ranking.js';
import { compareText, resolveDishOffers } from './offers.js';
import type { CatalogDiagnostics, DishDTO, ShopDTO } from './catalog.types.js';

export type DiscoveryQuery = { q?: string; category?: string; sort: 'QUALITY' | 'RATING' | 'DISTANCE'; page: number; pageSize: number; refreshSeed?: string };
type DiscoveryGroup = { shop: ShopDTO; dishes: DishDTO[] };
type MatchedGroup = DiscoveryGroup & { matchedDishIds?: string[]; nameMatchedDishIds?: string[];
  relatedDishLabels?: Record<string, string>;
  shopNameTier: number; bestDishMatch: number; categoryTier: number };

function previewSales(dish: DishDTO) {
  return dish.offers.find((offer) => offer.id === dish.lowestComparableOfferId)?.salesCount ?? 0;
}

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
  const groups = new Map<string, DiscoveryGroup>();
  for (const entry of catalog) {
    const resolved = resolveDishOffers({ dish: entry.dish, shopListings: entry.shop.platformListings, dishListings: entry.dishListings });
    for (const offer of resolved.offers) if (offer.priceStatus === 'INVALID') diagnose({ offerId: offer.id, code: offer.priceIssueCode });
    if (!groups.has(entry.shop.id)) groups.set(entry.shop.id, { shop: entry.shop, dishes: [] });
    groups.get(entry.shop.id)!.dishes.push({ ...entry.dish, shop: entry.shop,
      offers: resolved.offers, lowestComparableOfferId: resolved.lowestComparableOfferId });
  }
  const search = query.q ? discoverySearch(query.q) : undefined;
  const category = query.category;
  const matched = [...groups.values()].flatMap<MatchedGroup>((group) => {
    if (!search && !category) return [{ ...group, shopNameTier: 0, bestDishMatch: 0, categoryTier: 0 }];
    const { shop, dishes } = group;
    const shopNameTier = search?.shopNameTier(shop.name) ?? 0;
    const shopMatchesSearch = !search || shopNameTier > 0 || search.match(shop.name, shop.category).relevance > 0;
    const matchedDishes = dishes.flatMap((dish) => {
      const { relevance, relatedLabel } = search?.match(dish.name, dish.category, dish.tasteTags ?? []) ?? { relevance: 0 };
      if (!shopMatchesSearch && relevance === 0) return [];
      if (!category) return relevance > 0 ? [{ dish, relevance, relatedLabel, categoryMatch: 0 }] : [];
      if (!dish.offers.some(offer => offer.availability === 'AVAILABLE')) return [];
      const categoryMatch = browseDishCategoryRelevance(category, dish.name, dish.category, shop.category);
      return categoryMatch > 0 ? [{ dish, relevance, relatedLabel, categoryMatch }] : [];
    });
    if (!matchedDishes.length && (category || !shopMatchesSearch)) return [];
    matchedDishes.sort((a, b) => b.relevance - a.relevance || b.categoryMatch - a.categoryMatch
      || previewSales(b.dish) - previewSales(a.dish));
    const bestCategoryMatch = Math.max(0, ...matchedDishes.map(dish => dish.categoryMatch));
    let categoryTier: number = categoryShopTier.WEAK;
    if (category && matchesBrowseCategory(category, shop.category)) categoryTier = categoryShopTier.PRIMARY;
    else if (bestCategoryMatch === 3) categoryTier = categoryShopTier.SECTION;
    else if (bestCategoryMatch === 2) categoryTier = categoryShopTier.DISH;
    const nameMatchedDishIds = search ? matchedDishes.filter(({ relevance, relatedLabel }) => relevance > 0 && !relatedLabel)
      .map(({ dish }) => dish.id) : undefined;
    const relatedDishLabels = search ? Object.fromEntries(matchedDishes.flatMap(({ dish, relatedLabel }) =>
      relatedLabel ? [[dish.id, relatedLabel]] : [])) : undefined;
    return [{ ...group, matchedDishIds: matchedDishes.map(({ dish }) => dish.id), nameMatchedDishIds, relatedDishLabels, shopNameTier,
      bestDishMatch: matchedDishes[0]?.relevance ?? 0, categoryTier }];
  });
  const listings = (group: typeof matched[number]) => group.shop.platformListings.filter((listing) => listing.availability === 'AVAILABLE');
  const maxSales = Math.max(0, ...matched.flatMap((group) => listings(group).filter((listing) =>
    listing.salesCount !== null && listing.ratingTenths !== null && listing.negativeReviewRatePermille !== null).map((listing) => listing.salesCount!)));
  const score = (group: typeof matched[number]) => Math.max(-1, ...listings(group).map((listing) =>
    query.sort === 'RATING' ? listing.ratingTenths ?? -1 : qualityScore(listing, maxSales, DEFAULT_QUALITY_WEIGHTS) ?? -1));
  matched.sort((a, b) => b.shopNameTier - a.shopNameTier || b.bestDishMatch - a.bestDishMatch || (query.sort === 'DISTANCE'
    ? (a.shop.distanceMeters ?? Infinity) - (b.shop.distanceMeters ?? Infinity) : score(b) - score(a))
    || compareText(a.shop.id, b.shop.id));
  const now = personalization?.now ?? new Date();
  const ranked = rankDiscovery(matched, query, score, profile?.authorizedPreferences.tasteWeights ?? {},
    history.filter(record => record.userId === profile?.userId && record.deletedAt === null
      && record.useForRecommendation && record.occurredAt <= now), now);
  const ordered = category && !search && query.sort === 'QUALITY' ? mixCategoryShops(ranked) : ranked;
  const items = ordered.slice((query.page - 1) * query.pageSize, query.page * query.pageSize)
    .map(({ shop, dishes, matchedDishIds, nameMatchedDishIds, relatedDishLabels }) =>
      ({ shop, dishes, matchedDishIds, nameMatchedDishIds, relatedDishLabels }));
  return { items,
    page: query.page, pageSize: query.pageSize, total: matched.length };
}

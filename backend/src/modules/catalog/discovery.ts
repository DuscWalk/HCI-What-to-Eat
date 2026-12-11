import type { PrismaClient } from '@prisma/client';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import { DEFAULT_QUALITY_WEIGHTS } from '../recommendation/recommendation.policy.js';
import { qualityScore } from '../recommendation/quality.js';
import { loadCatalog, reportInvalidOffer } from './catalog.service.js';
import { compareText, resolveDishOffers } from './offers.js';
import type { CatalogDiagnostics, DishDTO, ShopDTO } from './catalog.types.js';

export type DiscoveryQuery = { q?: string; category?: string; sort: 'QUALITY' | 'RATING' | 'DISTANCE'; page: number; pageSize: number };
export async function listDiscovery(prisma: PrismaClient, query: DiscoveryQuery, diagnose: CatalogDiagnostics = reportInvalidOffer) {
  const catalog = await runSqliteWriteTransaction(prisma, (tx) => loadCatalog(tx));
  const groups = new Map<string, { shop: ShopDTO; dishes: DishDTO[] }>();
  for (const entry of catalog) {
    const resolved = resolveDishOffers({ dish: entry.dish, shopListings: entry.shop.platformListings, dishListings: entry.dishListings });
    for (const offer of resolved.offers) if (offer.priceStatus === 'INVALID') diagnose({ offerId: offer.id, code: offer.priceIssueCode });
    if (!groups.has(entry.shop.id)) groups.set(entry.shop.id, { shop: entry.shop, dishes: [] });
    groups.get(entry.shop.id)!.dishes.push({ ...entry.dish, shop: entry.shop,
      offers: resolved.offers, lowestComparableOfferId: resolved.lowestComparableOfferId });
  }
  const matched = [...groups.values()].filter(({ shop, dishes }) => (!query.category || shop.category === query.category)
    && (!query.q || [shop.name, shop.category ?? '', ...dishes.map((dish) => dish.name)].some((text) => text.includes(query.q!))));
  const listings = (group: typeof matched[number]) => group.shop.platformListings.filter((listing) => listing.availability === 'AVAILABLE');
  const maxSales = Math.max(0, ...matched.flatMap((group) => listings(group).filter((listing) =>
    listing.salesCount !== null && listing.ratingTenths !== null && listing.negativeReviewRatePermille !== null).map((listing) => listing.salesCount!)));
  const score = (group: typeof matched[number]) => Math.max(-1, ...listings(group).map((listing) =>
    query.sort === 'RATING' ? listing.ratingTenths ?? -1 : qualityScore(listing, maxSales, DEFAULT_QUALITY_WEIGHTS) ?? -1));
  matched.sort((a, b) => (query.sort === 'DISTANCE'
    ? (a.shop.distanceMeters ?? Infinity) - (b.shop.distanceMeters ?? Infinity) : score(b) - score(a))
    || compareText(a.shop.id, b.shop.id));
  return { items: matched.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
    page: query.page, pageSize: query.pageSize, total: matched.length };
}

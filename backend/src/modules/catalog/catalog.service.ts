import { allowsDrinkRecommendation } from './randomEligibility.js';
import { snapshotListings, videoListings } from '../../demo/snapshot.js';
import { videoSnapshots } from '../../demo/video-stores.js';
import { publishedFeatures } from '../semantics/evidence.js';
import { Prisma, type Dish, type PrismaClient } from '@prisma/client';
import { AppError } from '../../common/errors.js';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import {
  availabilitySchema, nonnegativeIntSchema, platformCodeSchema, portionSchema, storedTagsSchema,
  type DishQuery, type ShopQuery,
} from './catalog.schemas.js';
import { compareText, resolveDishOffers } from './offers.js';
import type { CatalogDiagnostics, CatalogEntry, DishDTO, Page, ShopDTO } from './catalog.types.js';

const shopInclude = { platformListings: true } satisfies Prisma.ShopInclude;
const dishInclude = { shop: { include: shopInclude }, listings: true } satisfies Prisma.DishInclude;
const recordedStoreNames = new Set(videoSnapshots.map(store => store.name));
type ShopRow = Prisma.ShopGetPayload<{ include: typeof shopInclude }>;
type DishRow = Prisma.DishGetPayload<{ include: typeof dishInclude }>;
type CatalogDb = Prisma.TransactionClient;

/** Reports known bad prices without exposing raw rows, SQL or session data. */
export const reportInvalidOffer: CatalogDiagnostics = ({ offerId, code }) => {
  console.warn('[catalog] Invalid offer isolated', { offerId, code });
};

function decodeStored<T>(read: () => T): T {
  try { return read(); } catch { throw new AppError('INTERNAL_ERROR'); }
}

export function toShopDTO(row: ShopRow): ShopDTO {
  return decodeStored(() => ({
    id: row.id, name: row.name, imageUrl: row.imageUrl, category: row.category,
    distanceMeters: nonnegativeIntSchema.nullable().parse(row.distanceMeters), source: process.env.MEITUAN_PREVIEW_CATALOG === '1' ? 'MEITUAN_SNAPSHOT' : 'MOCK',
    platformListings: row.platformListings.map((listing) => ({
      ...videoListings.get(listing.id),
      ...(snapshotListings.has(listing.id) && { snapshotDate: '2026-12-20' }),
      // Show captured coupon prices on the menu. Delivery is charged at order level.
      ...((listing.id === '236bdb3a-203d-4c62-901b-6ca53d21b66e' || listing.id === '3e18d3d5-a80d-534d-9c0c-6b7baeec842c')
        && { snapshotDate: '2026-12-26' }),
      ...(process.env.MEITUAN_PREVIEW_CATALOG === '1' && listing.platformCode === 'MEITUAN' && { isSample: true }),
      ...(process.env.MEITUAN_PREVIEW_CATALOG === '1' && recordedStoreNames.has(row.name) && { videoSample: true }),
      id: listing.id, shopId: listing.shopId, platformCode: platformCodeSchema.parse(listing.platformCode),
      availability: availabilitySchema.parse(listing.availability),
      etaMinutes: nonnegativeIntSchema.nullable().parse(listing.etaMinutes),
      deliveryFeeCents: listing.deliveryFeeCents,
      ...(listing.distanceMeters != null && { distanceMeters: listing.distanceMeters }),
      ...(listing.deliveryFeeMinimumCents != null && listing.deliveryFeeAtMinimumCents != null && {
        deliveryFeeMinimumCents: listing.deliveryFeeMinimumCents,
        deliveryFeeAtMinimumCents: listing.deliveryFeeAtMinimumCents,
      }),
      ...(listing.deliveryFeeApproximate && { deliveryFeeApproximate: true }),
      ratingTenths: nonnegativeIntSchema.max(50).nullable().parse(listing.ratingTenths),
      salesCount: nonnegativeIntSchema.nullable().parse(listing.salesCount),
      negativeReviewRatePermille: nonnegativeIntSchema.max(1000).nullable().parse(listing.negativeReviewRatePermille),
    })).sort((a, b) => compareText(a.platformCode, b.platformCode) || compareText(a.id, b.id)),
  }));
}

function parseTags(value: string | null): string[] | null {
  return value === null ? null : storedTagsSchema.parse(JSON.parse(value));
}

function dishMetadata(row: Dish, shopCategory: string | null): CatalogEntry['dish'] {
  return decodeStored(() => ({
    id: row.id, shopId: row.shopId, name: row.name, imageUrl: row.imageUrl, category: row.category,
    randomEligible: row.randomEligible && allowsDrinkRecommendation(shopCategory, row.name, row.category),
    tasteTags: parseTags(row.tasteTagsJson), allergenTags: parseTags(row.allergenTagsJson),
    portion: portionSchema.nullable().parse(row.portion),
  }));
}

/** Public menu and ranking never include historical entries. */
export function loadCatalog(prisma: CatalogDb): Promise<CatalogEntry[]> {
  return loadEntries(prisma, { archived: false });
}

/** Only read the old dishes referenced by the user's eligible history. */
export function loadArchivedDishes(prisma: CatalogDb, ids: string[]): Promise<CatalogEntry[]> {
  const dishes = { id: { in: ids } };
  return loadEntries(prisma, { archived: true, dishes: { some: dishes } }, dishes);
}

/** Decode each shop and its platform listings once, not once per dish. */
async function loadEntries(prisma: CatalogDb, where: Prisma.ShopWhereInput, dishFilter?: Prisma.DishWhereInput): Promise<CatalogEntry[]> {
  const rows = await prisma.shop.findMany({
    where,
    include: { ...shopInclude, dishes: { where: dishFilter, include: { listings: true, semantics: true } } },
  });
  const entries: CatalogEntry[] = [];
  for (const row of rows) {
    if (!row.dishes.length) continue;
    const shop = toShopDTO(row);
    for (const item of row.dishes) {
      const dish = dishMetadata(item, shop.category);
      const facts = { ...dish, shopCategory: shop.category, description: item.description };
      entries.push({ dish, shop, dishListings: item.listings, description: item.description,
        semanticFeatures: publishedFeatures(facts, item.semantics) });
    }
  }
  return entries.sort((a, b) => compareText(a.dish.id, b.dish.id));
}

export function toDishDTO(row: DishRow, diagnose: CatalogDiagnostics = reportInvalidOffer): DishDTO {
  const resolved = decodeStored(() => resolveDishOffers({
    dish: row, shopListings: row.shop.platformListings, dishListings: row.listings,
  }));
  for (const offer of resolved.offers) {
    if (offer.priceStatus === 'INVALID') diagnose({ offerId: offer.id, code: offer.priceIssueCode });
  }
  return decodeStored(() => ({
    ...dishMetadata(row, row.shop.category), shop: toShopDTO(row.shop),
    offers: resolved.offers, lowestComparableOfferId: resolved.lowestComparableOfferId,
  }));
}

export async function getShop(prisma: CatalogDb, id: string): Promise<ShopDTO> {
  const row = await prisma.shop.findUnique({ where: { id, archived: false }, include: shopInclude });
  if (!row) throw new AppError('NOT_FOUND');
  return toShopDTO(row);
}

/** Can use B's transaction client; no HTTP self-call and no business-table writes. */
export async function getDish(prisma: CatalogDb, id: string, diagnose?: CatalogDiagnostics): Promise<DishDTO> {
  // Keep the ID-only lookup batchable for candidate lists.
  const row = await prisma.dish.findUnique({ where: { id }, include: dishInclude });
  if (!row || row.shop.archived) throw new AppError('NOT_FOUND');
  return toDishDTO(row, diagnose);
}

async function readPageIds(tx: CatalogDb, resource: 'shops' | 'dishes', query: DishQuery) {
  const { q, category, shopId, page, pageSize } = query;
  const table = resource === 'shops' ? Prisma.sql`"shops"` : Prisma.sql`"dishes"`;
  const filters = [resource === 'shops'
    ? Prisma.sql`"archived" = 0`
    : Prisma.sql`"shop_id" IN (SELECT "id" FROM "shops" WHERE "archived" = 0)`];
  // instr implements a literal substring: %, _ and backslashes are not SQL wildcards.
  if (q !== undefined) filters.push(Prisma.sql`instr("name", ${q}) > 0`);
  if (category !== undefined) filters.push(Prisma.sql`"category" = ${category}`);
  if (resource === 'dishes' && shopId !== undefined) filters.push(Prisma.sql`"shop_id" = ${shopId}`);
  const where = Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}`;
  const [count] = await tx.$queryRaw<{ total: bigint }[]>(Prisma.sql`SELECT count(*) AS total FROM ${table} ${where}`);
  const ids = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id FROM ${table} ${where} ORDER BY id ASC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
  `);
  return { ids: ids.map(({ id }) => id), total: Number(count!.total) };
}

export async function listShops(prisma: PrismaClient, query: ShopQuery): Promise<Page<ShopDTO>> {
  const { rows, total } = await runSqliteWriteTransaction(prisma, async (tx) => {
    const { ids, total } = await readPageIds(tx, 'shops', query);
    const rows = await tx.shop.findMany({ where: { id: { in: ids }, archived: false }, include: shopInclude, orderBy: { id: 'asc' } });
    return { rows, total };
  });
  return { items: rows.map(toShopDTO), page: query.page, pageSize: query.pageSize, total };
}

export async function listDishes(prisma: PrismaClient, query: DishQuery,
  diagnose?: CatalogDiagnostics): Promise<Page<DishDTO>> {
  const { rows, total } = await runSqliteWriteTransaction(prisma, async (tx) => {
    const { ids, total } = await readPageIds(tx, 'dishes', query);
    const rows = await tx.dish.findMany({ where: { id: { in: ids }, shop: { archived: false } }, include: dishInclude, orderBy: { id: 'asc' } });
    return { rows, total };
  });
  return { items: rows.map((row) => toDishDTO(row, diagnose)), page: query.page, pageSize: query.pageSize, total };
}

import { publishedFeatures } from '../semantics/evidence.js';
import { Prisma, type PrismaClient } from '@prisma/client';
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
    distanceMeters: nonnegativeIntSchema.nullable().parse(row.distanceMeters), source: 'MOCK',
    platformListings: row.platformListings.map((listing) => ({
      id: listing.id, shopId: listing.shopId, platformCode: platformCodeSchema.parse(listing.platformCode),
      availability: availabilitySchema.parse(listing.availability),
      etaMinutes: nonnegativeIntSchema.nullable().parse(listing.etaMinutes),
      deliveryFeeCents: listing.deliveryFeeCents,
      ratingTenths: nonnegativeIntSchema.max(50).nullable().parse(listing.ratingTenths),
      salesCount: nonnegativeIntSchema.nullable().parse(listing.salesCount),
      negativeReviewRatePermille: nonnegativeIntSchema.max(1000).nullable().parse(listing.negativeReviewRatePermille),
    })).sort((a, b) => compareText(a.platformCode, b.platformCode) || compareText(a.id, b.id)),
  }));
}

function parseTags(value: string | null): string[] | null {
  return value === null ? null : storedTagsSchema.parse(JSON.parse(value));
}

function dishMetadata(row: DishRow): CatalogEntry['dish'] {
  return decodeStored(() => ({
    id: row.id, shopId: row.shopId, name: row.name, imageUrl: row.imageUrl, category: row.category,
    tasteTags: parseTags(row.tasteTagsJson), allergenTags: parseTags(row.allergenTagsJson),
    portion: portionSchema.nullable().parse(row.portion),
  }));
}

/** A consistent raw listing snapshot; recommendation resolves offers once with its own conditions. */
export async function loadCatalog(prisma: CatalogDb): Promise<CatalogEntry[]> {
  const rows = await prisma.dish.findMany({ include: { ...dishInclude, semantics: true }, orderBy: { id: 'asc' } });
  return rows.map(row => {
    const dish = dishMetadata(row), shop = toShopDTO(row.shop);
    const facts = { ...dish, shopCategory: shop.category, description: row.description };
    return { dish, shop, dishListings: row.listings, description: row.description,
      semanticFeatures: publishedFeatures(facts, row.semantics) };
  });
}

export function toDishDTO(row: DishRow, diagnose: CatalogDiagnostics = reportInvalidOffer): DishDTO {
  const resolved = decodeStored(() => resolveDishOffers({
    dish: row, shopListings: row.shop.platformListings, dishListings: row.listings,
  }));
  for (const offer of resolved.offers) {
    if (offer.priceStatus === 'INVALID') diagnose({ offerId: offer.id, code: offer.priceIssueCode });
  }
  return decodeStored(() => ({
    ...dishMetadata(row), shop: toShopDTO(row.shop),
    offers: resolved.offers, lowestComparableOfferId: resolved.lowestComparableOfferId,
  }));
}

export async function getShop(prisma: CatalogDb, id: string): Promise<ShopDTO> {
  const row = await prisma.shop.findUnique({ where: { id }, include: shopInclude });
  if (!row) throw new AppError('NOT_FOUND');
  return toShopDTO(row);
}

/** Can use B's transaction client; no HTTP self-call and no business-table writes. */
export async function getDish(prisma: CatalogDb, id: string, diagnose?: CatalogDiagnostics): Promise<DishDTO> {
  const row = await prisma.dish.findUnique({ where: { id }, include: dishInclude });
  if (!row) throw new AppError('NOT_FOUND');
  return toDishDTO(row, diagnose);
}

async function readPageIds(tx: CatalogDb, resource: 'shops' | 'dishes', query: DishQuery) {
  const { q, category, shopId, page, pageSize } = query;
  const table = resource === 'shops' ? Prisma.sql`"shops"` : Prisma.sql`"dishes"`;
  const filters: Prisma.Sql[] = [];
  // instr implements a literal substring: %, _ and backslashes are not SQL wildcards.
  if (q !== undefined) filters.push(Prisma.sql`instr("name", ${q}) > 0`);
  if (category !== undefined) filters.push(Prisma.sql`"category" = ${category}`);
  if (resource === 'dishes' && shopId !== undefined) filters.push(Prisma.sql`"shop_id" = ${shopId}`);
  const where = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
  const [count] = await tx.$queryRaw<{ total: bigint }[]>(Prisma.sql`SELECT count(*) AS total FROM ${table} ${where}`);
  const ids = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id FROM ${table} ${where} ORDER BY id ASC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
  `);
  return { ids: ids.map(({ id }) => id), total: Number(count!.total) };
}

export async function listShops(prisma: PrismaClient, query: ShopQuery): Promise<Page<ShopDTO>> {
  const { rows, total } = await runSqliteWriteTransaction(prisma, async (tx) => {
    const { ids, total } = await readPageIds(tx, 'shops', query);
    const rows = await tx.shop.findMany({ where: { id: { in: ids } }, include: shopInclude, orderBy: { id: 'asc' } });
    return { rows, total };
  });
  return { items: rows.map(toShopDTO), page: query.page, pageSize: query.pageSize, total };
}

export async function listDishes(prisma: PrismaClient, query: DishQuery,
  diagnose?: CatalogDiagnostics): Promise<Page<DishDTO>> {
  const { rows, total } = await runSqliteWriteTransaction(prisma, async (tx) => {
    const { ids, total } = await readPageIds(tx, 'dishes', query);
    const rows = await tx.dish.findMany({ where: { id: { in: ids } }, include: dishInclude, orderBy: { id: 'asc' } });
    return { rows, total };
  });
  return { items: rows.map((row) => toDishDTO(row, diagnose)), page: query.page, pageSize: query.pageSize, total };
}

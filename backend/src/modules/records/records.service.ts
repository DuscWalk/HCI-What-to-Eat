import { invalidateDiet, scheduleDiet } from '../semantics/queue.js';
import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import { AppError } from '../../common/errors.js';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import { canRecordPlatformSelection } from '../catalog/catalog.types.js';
import type { SelectionRecords } from '../selections/selections.types.js';
import type { RecommendationHistoryLoader } from '../recommendation/recommendation.types.js';
import { kinds, type RecordKind, type RecordQuery } from './records.schemas.js';

const include = { dishes: { orderBy: { dishId: 'asc' as const } }, listing: true };
type FullRecord = Prisma.RecordGetPayload<{ include: typeof include }>;

export function recordDTO(row: FullRecord) {
  return {
    id: row.id, requestId: row.requestId, shopId: row.shopId,
    shopListingId: row.shopListingId, platformCode: (row.listing?.platformCode ?? null) as 'MEITUAN' | 'ELEME' | null,
    dishes: row.dishes.map(d => ({ dishId: d.dishId, dishNameSnapshot: d.dishNameSnapshot })),
    kind: row.kind as RecordKind, source: row.source as 'USER_ACTION' | 'MOCK_HISTORY',
    occurredAt: row.occurredAt.toISOString(), shopNameSnapshot: row.shopNameSnapshot,
    reason: row.reason, useForRecommendation: row.useForRecommendation,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

export type RecordDTO = ReturnType<typeof recordDTO>;

export interface SelectionInput {
  requestId: string;
  shopId: string;
  shopListingId?: string | null;
  dishIds: string[];
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function normalized(input: SelectionInput) {
  if (!uuidPattern.test(input.requestId) || !uuidPattern.test(input.shopId)
    || (input.shopListingId != null && !uuidPattern.test(input.shopListingId))
    || !Array.isArray(input.dishIds) || !input.dishIds.length
    || input.dishIds.some(id => typeof id !== 'string' || !uuidPattern.test(id))) {
    throw new AppError('VALIDATION_ERROR');
  }
  const dishIds = [...new Set(input.dishIds)].sort();
  if (dishIds.length !== input.dishIds.length) throw new AppError('VALIDATION_ERROR');
  return { ...input, shopListingId: input.shopListingId ?? null, dishIds };
}

function replay(row: FullRecord, input: ReturnType<typeof normalized>) {
  if (row.kind !== 'SELECTED' || row.shopId !== input.shopId
    || row.shopListingId !== input.shopListingId
    || JSON.stringify(row.dishes.map(d => d.dishId)) !== JSON.stringify(input.dishIds)) {
    throw new AppError('REQUEST_ID_REUSED');
  }
  if (row.deletedAt) throw new AppError('RECORD_DELETED');
  return { record: recordDTO(row), created: false };
}

/** B passes its transaction here. No nested transaction and no candidate mutation. */
export async function writeSelection(tx: Prisma.TransactionClient, userId: string, raw: SelectionInput, now = new Date()) {
  const input = normalized(raw);
  const existing = await tx.record.findUnique({ where: { userId_requestId: { userId, requestId: input.requestId } }, include });
  if (existing) return replay(existing, input);
  const shop = await tx.shop.findUnique({ where: { id: input.shopId, archived: false } });
  if (!shop) throw new AppError('NOT_FOUND');
  if (input.shopListingId) {
    const listing = await tx.shopListing.findUnique({ where: { id: input.shopListingId, shop: { archived: false } } });
    if (!listing) throw new AppError('NOT_FOUND');
    if (listing.shopId !== shop.id) throw new AppError('VALIDATION_ERROR');
    if (!canRecordPlatformSelection(listing)) throw new AppError('OFFER_NOT_SELECTABLE');
  }
  const dishes = await tx.dish.findMany({ where: { id: { in: input.dishIds }, shop: { archived: false } } });
  if (dishes.length !== input.dishIds.length) throw new AppError('NOT_FOUND');
  if (dishes.some(d => d.shopId !== shop.id)) throw new AppError('VALIDATION_ERROR');
  const row = await tx.record.create({
    data: {
      userId, requestId: input.requestId, shopId: shop.id, shopListingId: input.shopListingId,
      kind: 'SELECTED', source: 'USER_ACTION', occurredAt: now, shopNameSnapshot: shop.name,
      createdAt: now, updatedAt: now,
    },
  });
  await tx.recordDish.createMany({ data: dishes.map(d => ({ recordId: row.id, dishId: d.id, shopId: shop.id, dishNameSnapshot: d.name })) });
  await scheduleDiet(tx, userId, now);
  return { record: recordDTO(await tx.record.findUniqueOrThrow({ where: { id: row.id }, include })), created: true };
}

/** B's outer transaction can use this for whole-transaction retries and unique-key recovery. */
export const selectionTransaction = runSqliteWriteTransaction;

export const selectionRecords: SelectionRecords = {
  async findByRequestId(tx, userId, requestId) {
    const row = await tx.record.findUnique({ where: { userId_requestId: { userId, requestId } }, include });
    return row ? { record: recordDTO(row), deletedAt: row.deletedAt } : null;
  },
  async createSelected(tx, input) {
    return (await writeSelection(tx, input.userId, {
      requestId: input.requestId, shopId: input.shop.id,
      shopListingId: input.shopListing?.id ?? null, dishIds: input.dishIds,
    }, input.now)).record;
  },
  async captureAlternatives(tx, userId, selectedDishIds, now, parentRequestId) {
    const candidates = await tx.candidate.findMany({
      where: {
        userId, status: 'ACTIVE', dishId: { notIn: selectedDishIds },
        dish: { shop: { archived: false } },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { dish: { select: { id: true, name: true, shopId: true, shop: { select: { name: true } } } } },
    });
    const shops = new Map<string, { name: string; dishes: Map<string, string> }>();
    for (const { dish } of candidates) {
      let shop = shops.get(dish.shopId);
      if (!shop) {
        shop = { name: dish.shop.name, dishes: new Map() };
        shops.set(dish.shopId, shop);
      }
      shop.dishes.set(dish.id, dish.name);
    }
    if (!shops.size) return;
    const records: Prisma.RecordCreateManyInput[] = [];
    const dishes: Prisma.RecordDishCreateManyInput[] = [];
    for (const [shopId, shop] of shops) {
      const id = randomUUID();
      records.push({
        id,
        requestId: parentRequestId ? `${parentRequestId}:alt:${shopId}` : id,
        userId, shopId, shopNameSnapshot: shop.name,
        kind: 'CANDIDATE_NOT_SELECTED', source: 'USER_ACTION', occurredAt: now, createdAt: now, updatedAt: now,
      });
      for (const [dishId, dishNameSnapshot] of shop.dishes) {
        dishes.push({ recordId: id, shopId, dishId, dishNameSnapshot });
      }
    }
    await tx.record.createMany({ data: records });
    await tx.recordDish.createMany({ data: dishes });
  },
};

export const loadRecommendationHistory: RecommendationHistoryLoader = async ({ tx, userId, now }) => {
  const rows = await tx.record.findMany({ where: { userId, deletedAt: null, useForRecommendation: true, occurredAt: { lte: now } }, include });
  return rows.map(row => ({
    id: row.id, userId, shopId: row.shopId, dishId: null,
    dishIds: row.dishes.map(d => d.dishId), dishNames: row.dishes.map(d => d.dishNameSnapshot), kind: row.kind as RecordKind,
    source: row.source as 'USER_ACTION' | 'MOCK_HISTORY', occurredAt: row.occurredAt,
    deletedAt: null, useForRecommendation: true,
  }));
};

export function createRecordsService(db: PrismaClient) {
  return {
    async list(userId: string, query: RecordQuery = {}) {
      const { page = 1, pageSize = 20, kind, shopId, source, from, to } = query;
      const occurredAt = from || to ? { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } : undefined;
      const where = { userId, deletedAt: null, kind, shopId, source, occurredAt };
      const [total, rows] = await db.$transaction([
        db.record.count({ where }),
        db.record.findMany({
          where,
          include: { ...include, dishes: { ...include.dishes, include: { dish: { select: { imageUrl: true } } } } },
          orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize,
        }),
      ]);
      const items = rows.map(row => ({
        ...recordDTO(row),
        dishes: row.dishes.map(({ dishId, dishNameSnapshot, dish }) => ({ dishId, dishNameSnapshot, imageUrl: dish.imageUrl })),
      }));
      return { items, page, pageSize, total };
    },

    async shops(userId: string, query: RecordQuery = {}) {
      const { page = 1, pageSize = 20, kind, source, from, to } = query;
      const occurredAt = from || to ? { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } : undefined;
      // ponytail: aggregate one user's history in memory; use SQL aggregation when histories grow large.
      const rows = await db.record.findMany({ where: { userId, deletedAt: null, source, occurredAt }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }] });
      type ShopHistory = { shopId: string; shopName: string; kinds: RecordKind[]; counts: { selected: number; candidateNotSelected: number; previouslyOrdered: number }; lastOccurredAt: string };
      const groups = new Map<string, ShopHistory>();
      const countKey = { SELECTED: 'selected', CANDIDATE_NOT_SELECTED: 'candidateNotSelected', PREVIOUSLY_ORDERED: 'previouslyOrdered' } as const;
      for (const row of rows) {
        let group = groups.get(row.shopId);
        if (!group) {
          group = { shopId: row.shopId, shopName: row.shopNameSnapshot, kinds: [], counts: { selected: 0, candidateNotSelected: 0, previouslyOrdered: 0 }, lastOccurredAt: row.occurredAt.toISOString() };
          groups.set(row.shopId, group);
        }
        group.counts[countKey[row.kind as RecordKind]]++;
      }
      const all = [...groups.values()].map(g => ({ ...g, kinds: kinds.filter(k => g.counts[countKey[k]] > 0) }))
        .filter(g => !kind || g.kinds.includes(kind))
        .sort((a, b) => b.lastOccurredAt.localeCompare(a.lastOccurredAt) || b.shopId.localeCompare(a.shopId));
      const visible = all.slice((page - 1) * pageSize, page * pageSize);
      const shops = visible.length ? await db.shop.findMany({
        where: { id: { in: visible.map(group => group.shopId) } },
        select: { id: true, imageUrl: true },
      }) : [];
      const images = new Map(shops.map(shop => [shop.id, shop.imageUrl]));
      const items = visible.map(group => ({ ...group, imageUrl: images.get(group.shopId) ?? null }));
      return { items, page, pageSize, total: all.length };
    },

    async patch(userId: string, id: string, patch: { reason?: string | null; useForRecommendation?: boolean }) {
      if (!Object.keys(patch).length || Object.keys(patch).some(k => !['reason', 'useForRecommendation'].includes(k))
        || (patch.reason !== undefined && patch.reason !== null && (typeof patch.reason !== 'string' || [...patch.reason].length > 200))
        || (patch.useForRecommendation !== undefined && typeof patch.useForRecommendation !== 'boolean')) throw new AppError('VALIDATION_ERROR');
      return db.$transaction(async tx => {
        const result = await tx.record.updateMany({ where: { id, userId, deletedAt: null }, data: patch });
        if (!result.count) throw new AppError('NOT_FOUND');
        if (patch.useForRecommendation !== undefined) {
          await invalidateDiet(tx, userId);
          await scheduleDiet(tx, userId, new Date(), true);
        }
        return recordDTO(await tx.record.findFirstOrThrow({ where: { id, userId, deletedAt: null }, include }));
      });
    },

    async remove(userId: string, id: string) {
      await db.$transaction(async tx => {
        const row = await tx.record.findFirst({ where: { id, userId } });
        if (!row) throw new AppError('NOT_FOUND');
        if (!row.deletedAt) {
          const now = new Date();
          await tx.record.updateMany({ where: { id, userId, deletedAt: null }, data: { deletedAt: now } });
          if (row.kind === 'SELECTED') {
            await tx.record.updateMany({
              where: {
                userId,
                kind: 'CANDIDATE_NOT_SELECTED',
                requestId: { startsWith: `${row.requestId}:alt:` },
                deletedAt: null,
              },
              data: { deletedAt: now },
            });
          }
          await invalidateDiet(tx, userId);
          await scheduleDiet(tx, userId, now, true);
        }
      });
    },

    async recommendationHistory(userId: string) {
      const rows = await db.record.findMany({ where: { userId, deletedAt: null, useForRecommendation: true }, include, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }] });
      return rows.map(recordDTO);
    },
  };
}

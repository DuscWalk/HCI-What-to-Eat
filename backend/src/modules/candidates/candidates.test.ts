import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { CandidatesService } from './index.js';
import { patchUserSettings } from '../profile/profile.service.js';
import type { CandidateCatalog } from './index.js';
import { setupDecisionTests, NOW, LATER, clock, db, observer, userId, otherUser, dishes, service, databaseUrl, catalog, records, dish, row, changeLimit } from '../../../test/support/decision.fixture.js';

setupDecisionTests();

test('duplicate ACTIVE PUT preserves timestamps, chosen offer and one slot, even after lowering limit', async () => {
  const original = await service.add(userId, dish(0).id);
  await service.add(userId, dish(1).id);
  await changeLimit(1);
  clock.now = LATER;
  expect(await service.add(userId, dish(0).id)).toEqual(original);
  await expect(service.add(userId, dish(2).id)).rejects.toMatchObject({ code: 'CANDIDATE_LIMIT_REACHED' });
  expect((await service.list(userId)).total).toBe(2);
});

test('full or over-limit one-for-one replacement succeeds and records its reason', async () => {
  await service.add(userId, dish(0).id); await service.add(userId, dish(1).id);
  await changeLimit(1); clock.now = LATER;
  expect(await service.replace(userId, dish(0).id, dish(2).id)).toMatchObject({ dishId: dish(2).id, status: 'ACTIVE', createdAt: LATER.toISOString() });
  expect(await row(0)).toMatchObject({ status: 'DELETED', removalReason: 'REPLACED', createdAt: NOW, statusChangedAt: LATER });
  expect((await service.list(userId)).total).toBe(2);
});

test('replacement failure rolls back expiry normalization and source removal', async () => {
  await service.add(userId, dish(0).id); await service.add(userId, dish(1).id);
  await db.candidate.updateMany({ where: { userId, dishId: dish(1).id }, data: { expiresAt: LATER } });
  const snapshot = await db.candidate.findMany(); clock.now = LATER;
  await expect(service.replace(userId, dish(0).id, randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await db.candidate.findMany()).toEqual(snapshot);
  expect((await service.list(userId)).total).toBe(1);
  expect(await row(1)).toMatchObject({ status: 'EXPIRED', removalReason: null, statusChangedAt: LATER });
});

test('removed dishes come back as fresh candidates when added or swapped in again', async () => {
  await service.add(userId, dish(0).id);
  await service.update(userId, dish(0).id, { chosenListingId: dish(0).offers[0]!.id, quantity: 3 });
  clock.now = LATER;
  await service.remove(userId, dish(0).id);
  const removed = await row(0);
  await service.remove(userId, dish(0).id);
  expect(await row(0)).toEqual(removed);
  const result = await service.list(userId, { status: 'DELETED' });
  expect(result.capabilities).toEqual({ retentionConfigured: false, restoreConfigured: true });
  expect(result.items[0]).toMatchObject({ canRestore: true, restoreBlockedReason: null, removalReason: 'USER', quantity: 3 });
  const later = new Date(LATER.getTime() + 60_000); clock.now = later;
  expect(await service.add(userId, dish(0).id)).toMatchObject({ status: 'ACTIVE', quantity: 1, chosenListingId: null,
    removalReason: null, createdAt: later.toISOString(), statusChangedAt: later.toISOString() });
  await service.add(userId, dish(1).id);
  await service.remove(userId, dish(0).id);
  expect(await service.replace(userId, dish(1).id, dish(0).id)).toMatchObject({ dishId: dish(0).id, status: 'ACTIVE', quantity: 1, chosenListingId: null });
  expect(await row(1)).toMatchObject({ status: 'DELETED', removalReason: 'REPLACED' });
});

test('quantity is 1 to 9, changes only on ACTIVE rows, and leaves the chosen offer alone', async () => {
  expect(await service.add(userId, dish(0).id)).toMatchObject({ quantity: 1 });
  await service.chooseOffer(userId, dish(0).id, dish(0).offers[0]!.id);
  expect(await service.update(userId, dish(0).id, { quantity: 9 })).toMatchObject({ quantity: 9, chosenListingId: dish(0).offers[0]!.id });
  expect(await service.update(userId, dish(0).id, { chosenListingId: null })).toMatchObject({ quantity: 9, chosenListingId: null });
  for (const quantity of [0, 10, 1.5]) {
    await expect(service.update(userId, dish(0).id, { quantity })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  }
  for (const quantity of [0, 10]) {
    await expect(db.candidate.updateMany({ where: { userId, dishId: dish(0).id }, data: { quantity } })).rejects.toBeDefined();
  }
  await service.remove(userId, dish(0).id);
  await expect(service.update(userId, dish(0).id, { quantity: 2 })).rejects.toMatchObject({ code: 'CANDIDATE_STATE_CONFLICT' });
  await expect(service.update(otherUser, dish(0).id, { quantity: 2 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

test('clear only changes own ACTIVE rows and retains previous removal reason and chosen ID', async () => {
  await service.add(userId, dish(0).id); await service.add(userId, dish(1).id);
  await service.chooseOffer(userId, dish(0).id, dish(0).offers[0]!.id);
  await service.add(otherUser, dish(2).id);
  await service.remove(userId, dish(1).id); clock.now = LATER;
  await service.clear(userId);
  expect(await row(0)).toMatchObject({ status: 'DELETED', removalReason: 'CLEAR', chosenListingId: dish(0).offers[0]!.id });
  expect(await row(1)).toMatchObject({ status: 'DELETED', removalReason: 'USER', statusChangedAt: NOW });
  expect((await row(2, otherUser)).status).toBe('ACTIVE');
  await expect(service.remove(userId, dish(2).id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

test('offer choice changes only updatedAt; missing price is selectable and later invalidation preserves choice', async () => {
  await service.add(userId, dish(0).id); clock.now = LATER;
  const selected = await service.chooseOffer(userId, dish(0).id, dish(0).offers[0]!.id);
  expect(selected).toMatchObject({ chosenListingState: 'AVAILABLE', createdAt: NOW.toISOString(), statusChangedAt: NOW.toISOString(), updatedAt: LATER.toISOString(), expiresAt: null });
  dish(0).offers[0]!.availability = 'UNAVAILABLE';
  dish(0).offers[0]!.priceStatus = 'INVALID';
  expect((await service.list(userId)).items[0]).toMatchObject({ status: 'ACTIVE', chosenListingId: dish(0).offers[0]!.id, chosenListingState: 'INVALID' });
  await expect(service.chooseOffer(userId, dish(0).id, dish(0).offers[0]!.id)).rejects.toMatchObject({ code: 'OFFER_NOT_SELECTABLE' });
  await expect(service.chooseOffer(userId, dish(0).id, dish(1).offers[0]!.id)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  expect(await service.chooseOffer(userId, dish(0).id, null)).toMatchObject({ chosenListingState: 'NONE', chosenListingId: null });
});

test('random draws only own ACTIVE logical dishes equally, including dishes with no usable offers', async () => {
  await service.add(userId, dish(0).id); await service.add(userId, dish(1).id);
  await service.add(otherUser, dish(2).id);
  dish(0).offers.push({ ...dish(0).offers[0]!, id: randomUUID() });
  dish(1).offers = [];
  const snapshot = await db.candidate.findMany();
  const seen = [];
  for (const index of [0, 1]) {
    const deterministic = new CandidatesService(db, catalog, { now: () => clock.now, randomInt: (max) => { expect(max).toBe(2); return index; } });
    seen.push((await deterministic.random(userId)).item!.id);
  }
  expect(new Set(seen)).toEqual(new Set([dish(0).id, dish(1).id]));
  expect(await db.candidate.findMany()).toEqual(snapshot);
  await service.remove(userId, dish(0).id);
  await db.candidate.updateMany({ where: { userId, dishId: dish(1).id }, data: { expiresAt: NOW } });
  expect(await service.random(userId)).toEqual({ item: null });
  expect(await db.$queryRaw`SELECT * FROM selection_test_sink`).toEqual([]);
});

test('restore undoes a user removal: same quantity, platform choice and position; cleared, replaced or full groups are refused', async () => {
  const created = new Date(NOW.getTime());
  await service.add(userId, dish(0).id);
  await service.update(userId, dish(0).id, { chosenListingId: dish(0).offers[0]!.id, quantity: 3 });
  clock.now = LATER;
  await service.add(userId, dish(1).id);
  await service.remove(userId, dish(0).id);
  const later = new Date(LATER.getTime() + 60_000); clock.now = later;
  expect(await service.restore(userId, dish(0).id)).toMatchObject({ status: 'ACTIVE', quantity: 3, chosenListingId: dish(0).offers[0]!.id,
    removalReason: null, createdAt: created.toISOString(), statusChangedAt: later.toISOString(), canRestore: false, restoreBlockedReason: 'NOT_RESTORABLE' });
  expect((await service.list(userId)).items.map((item) => item.dishId)).toEqual([dish(1).id, dish(0).id]);
  await expect(service.restore(userId, dish(0).id)).rejects.toMatchObject({ code: 'CANDIDATE_STATE_CONFLICT' });

  // 移走后组又被加满：不能恢复，列表里也如实标出。
  await service.remove(userId, dish(0).id);
  await changeLimit(1);
  expect((await service.list(userId, { status: 'DELETED' })).items[0]).toMatchObject({ canRestore: false, restoreBlockedReason: 'LIMIT_REACHED' });
  await expect(service.restore(userId, dish(0).id)).rejects.toMatchObject({ code: 'CANDIDATE_LIMIT_REACHED' });
  expect((await row(0)).status).toBe('DELETED');

  // 清空、替换移走的不算撤销。
  await changeLimit(5);
  await service.clear(userId);
  expect((await service.list(userId, { status: 'DELETED' })).items.find((item) => item.dishId === dish(1).id))
    .toMatchObject({ removalReason: 'CLEAR', canRestore: false, restoreBlockedReason: 'NOT_RESTORABLE' });
  await expect(service.restore(userId, dish(1).id)).rejects.toMatchObject({ code: 'CANDIDATE_STATE_CONFLICT' });
  await service.add(userId, dish(1).id);
  await service.replace(userId, dish(1).id, dish(0).id);
  await expect(service.restore(userId, dish(1).id)).rejects.toMatchObject({ code: 'CANDIDATE_STATE_CONFLICT' });
});

test('listing paginates with deterministic createdAt/dishId descending order and strips identity', async () => {
  await service.add(userId, dish(0).id); await service.add(userId, dish(1).id);
  const first = await service.list(userId, { pageSize: 1 });
  expect(first.total).toBe(2); expect(first.page).toBe(1); expect(first.pageSize).toBe(1);
  expect(first.items[0]!.dishId).toBe([dish(0).id, dish(1).id].sort().reverse()[0]);
  expect(first.items[0]).not.toHaveProperty('userId');
  expect(first.items[0]).toMatchObject({ canRestore: false, restoreBlockedReason: 'NOT_RESTORABLE', chosenListingState: 'NONE' });
  expect((await service.list(userId, { page: 2, pageSize: 1 })).items[0]!.dishId).not.toBe(first.items[0]!.dishId);
});

test('concurrent additions from separate clients never exceed the stored limit', async () => {
  await changeLimit(1);
  const second = new CandidatesService(observer, catalog, { now: () => clock.now });
  const results = await Promise.allSettled([service.add(userId, dish(0).id), second.add(userId, dish(1).id)]);
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { code: 'CANDIDATE_LIMIT_REACHED' } });
  expect((await service.list(userId)).total).toBe(1);
});

test('database rejects illegal candidate status/reason and cross-dish chosen listings', async () => {
  await service.add(userId, dish(0).id);
  for (const data of [{ status: 'WRONG' }, { status: 'DELETED', removalReason: null }, { status: 'ACTIVE', removalReason: 'USER' },
    { status: 'DELETED', removalReason: 'WRONG' }, { chosenListingId: dish(1).offers[0]!.id }]) {
    await expect(db.candidate.updateMany({ where: { userId, dishId: dish(0).id }, data })).rejects.toBeDefined();
  }
  expect(await row(0)).toMatchObject({ status: 'ACTIVE', removalReason: null, chosenListingId: null });
});

test('candidate boundaries enforce ownership, source/target state, and expired relationship conflicts', async () => {
  await expect(service.restore(userId, dish(0).id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(service.replace(userId, dish(0).id, dish(0).id)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  await expect(service.replace(userId, dish(0).id, dish(1).id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await service.add(userId, dish(0).id); await service.add(userId, dish(1).id);
  await expect(service.restore(userId, dish(0).id)).rejects.toMatchObject({ code: 'CANDIDATE_STATE_CONFLICT' });
  await expect(service.replace(userId, dish(0).id, dish(1).id)).rejects.toMatchObject({ code: 'CANDIDATE_STATE_CONFLICT' });
  await expect(service.chooseOffer(otherUser, dish(0).id, null)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(service.chooseOffer(userId, dish(0).id, randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await db.candidate.updateMany({ where: { userId, dishId: dish(0).id }, data: { expiresAt: NOW } });
  await service.list(userId);
  const expired = await row(0);
  await service.remove(userId, dish(0).id);
  expect(await row(0)).toEqual(expired);
});

test('busy database returns a bounded DATABASE_BUSY failure without partial writes', async () => {
  await observer.$transaction(async () => {
    await expect(service.add(userId, dish(0).id)).rejects.toMatchObject({ code: 'DATABASE_BUSY', statusCode: 503 });
  });
  expect(await db.candidate.count()).toBe(0);
});

test('candidate state remains readable through a newly opened database client', async () => {
  await service.add(userId, dish(0).id);
  await service.chooseOffer(userId, dish(0).id, dish(0).offers[0]!.id);
  const reopened = new PrismaClient({ datasourceUrl: databaseUrl });
  try {
    const fresh = new CandidatesService(reopened, catalog, { now: () => LATER });
    expect((await fresh.list(userId)).items[0]).toMatchObject({ dishId: dish(0).id, chosenListingId: dish(0).offers[0]!.id, createdAt: NOW.toISOString() });
  } finally { await reopened.$disconnect(); }
});

test('lowering the limit and adding candidates use the same cross-connection write lock', async () => {
  await service.add(userId, dish(0).id);
  let entered!: () => void; let release!: () => void;
  const locked = new Promise<void>((resolve) => { entered = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const updating = patchUserSettings(observer, userId, { settings: { candidateLimit: 1 } }, {
    now: LATER, onBeforeCandidateLimitChange: async (tx, change) => {
      await service.beforeLimitChange(tx, change); entered(); await gate;
    },
  });
  await locked;
  const adding = service.add(userId, dish(1).id);
  // The settings transaction already owns the native SQLite write lock.
  release(); await updating;
  await expect(adding).rejects.toMatchObject({ code: 'CANDIDATE_LIMIT_REACHED' });
  expect(await db.candidate.count({ where: { userId, status: 'ACTIVE' } })).toBe(1);
});

test('replacement rolls back the source removal and new target when response assembly fails after writes', async () => {
  await service.add(userId, dish(0).id);
  const before = await db.candidate.findMany();
  let targetReads = 0;
  const unavailableCatalog: CandidateCatalog = { ...catalog,
    async getDish(tx, id) {
      if (id === dish(1).id && targetReads++ > 0) return null;
      return catalog.getDish(tx, id);
    },
  };
  const failing = new CandidatesService(db, unavailableCatalog, { now: () => LATER });
  await expect(failing.replace(userId, dish(0).id, dish(1).id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(await db.candidate.findMany()).toEqual(before);
});

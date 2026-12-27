import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { SelectionsService } from './index.js';
import type { SelectionRecords } from './index.js';
import { setupDecisionTests, LATER, clock, db, observer, userId, otherUser, service, selections, recordFailure, catalog, records, dish } from '../../../test/support/decision.fixture.js';

setupDecisionTests();

test('selection retries return the original record after platform is unavailable, and never change candidates', async () => {
  await service.add(userId, dish(0).id);
  const before = await db.candidate.findMany();
  const input = { requestId: randomUUID(), shopId: dish(1).shopId, dishIds: [dish(1).id], shopListingId: dish(1).shop.platformListings[0]!.id };
  const first = await selections.select(userId, input);
  expect(first.created).toBe(true);
  expect(first.record).toMatchObject({ shopId: dish(1).shopId, kind: 'SELECTED', dishes: [{ dishId: dish(1).id }] });
  dish(1).shop.platformListings[0]!.availability = 'UNAVAILABLE'; clock.now = LATER;
  expect(await selections.select(userId, input)).toEqual({ created: false, record: first.record });
  await expect(selections.select(userId, { ...input, shopListingId: null })).rejects.toMatchObject({ code: 'REQUEST_ID_REUSED' });
  await db.$executeRaw`UPDATE selection_test_sink SET deleted_at=${LATER.toISOString()} WHERE user_id=${userId}`;
  await expect(selections.select(userId, input)).rejects.toMatchObject({ code: 'RECORD_DELETED' });
  expect(await db.candidate.findMany()).toEqual(before);
});

test('selection rollback, optional platform normalization, multiple shops and user isolation', async () => {
  const input = { requestId: randomUUID(), shopId: dish(0).shopId, dishIds: [dish(0).id] };
  recordFailure.enabled = true;
  await expect(selections.select(userId, input)).rejects.toThrow('simulated C failure');
  expect(await db.$queryRaw`SELECT * FROM selection_test_sink`).toEqual([]);
  recordFailure.enabled = false;
  const first = await selections.select(userId, input);
  expect(await selections.select(userId, { ...input, shopListingId: null })).toEqual({ created: false, record: first.record });
  expect((await selections.select(otherUser, input)).created).toBe(true);
  expect((await selections.select(userId, { requestId: randomUUID(), shopId: dish(1).shopId, dishIds: [dish(1).id] })).created).toBe(true);
  await expect(selections.select(userId, { requestId: randomUUID(), shopId: dish(0).shopId, dishIds: [dish(0).id], shopListingId: dish(1).shop.platformListings[0]!.id })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
});

test('concurrent same-request selections from two clients create one record', async () => {
  const second = new SelectionsService(observer, catalog, records, () => clock.now);
  const input = { requestId: randomUUID(), shopId: dish(0).shopId, dishIds: [dish(0).id] };
  const results = await Promise.all([selections.select(userId, input), second.select(userId, input)]);
  expect(results.map((result) => result.created).sort()).toEqual([false, true]);
  expect(results[0]!.record).toEqual(results[1]!.record);
  expect(await db.$queryRaw`SELECT * FROM selection_test_sink`).toHaveLength(1);
});

test('new selection validates missing, wrong-shop and unavailable platform but permits no platform', async () => {
  const input = { requestId: randomUUID(), shopId: dish(0).shopId, dishIds: [dish(0).id] };
  await expect(selections.select(userId, { ...input, shopId: randomUUID() })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  await expect(selections.select(userId, { ...input, shopListingId: randomUUID() })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  dish(0).shop.platformListings[0]!.availability = 'UNKNOWN';
  await expect(selections.select(userId, { ...input, shopListingId: dish(0).shop.platformListings[0]!.id })).rejects.toMatchObject({ code: 'OFFER_NOT_SELECTABLE' });
  expect((await selections.select(userId, input)).record.shopListingId).toBeNull();
});

test('a competing record unique conflict is reread, while unrelated unique errors are preserved', async () => {
  const input = { requestId: randomUUID(), shopId: dish(0).shopId, dishIds: [dish(0).id] };
  const original = await selections.select(userId, input);
  let reads = 0;
  const conflict = Object.assign(new Error('simulated unique race'), { code: 'P2002' });
  const racing: SelectionRecords = {
    ...records,
    async findByRequestId(tx, user, request) { return reads++ === 0 ? null : records.findByRequestId(tx, user, request); },
    async createSelected() { throw conflict; },
  };
  const raced = new SelectionsService(db, catalog, racing, () => clock.now);
  expect(await raced.select(userId, input)).toEqual({ created: false, record: original.record });
  reads = 0;
  await expect(raced.select(userId, { ...input, requestId: randomUUID() })).rejects.toBe(conflict);
  expect(await db.$queryRaw`SELECT * FROM selection_test_sink`).toHaveLength(1);
});

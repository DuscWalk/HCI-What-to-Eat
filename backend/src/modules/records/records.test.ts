import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../../app.js';
import { ApiError } from '../../errors.js';
import { createRecordsService, selectionTransaction, writeSelection, type SelectionInput } from './records.service.js';

let dir: string;
let db: PrismaClient;
let otherConnection: PrismaClient;
let app: Awaited<ReturnType<typeof createApp>>;
const origin = 'http://localhost:5173';
let shopId: string;
let otherShopId: string;
let dishIds: string[];
let otherDishId: string;
let listingId: string;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'wte-records-'));
  const filename = join(dir, 'test.db');
  const sqlite = new DatabaseSync(filename);
  sqlite.exec('PRAGMA foreign_keys = ON');
  sqlite.exec(await readFile(new URL('../../../prisma/migrations/202612010001_records/migration.sql', import.meta.url), 'utf8'));
  assert.equal(sqlite.prepare('PRAGMA foreign_key_check').all().length, 0);
  sqlite.close();
  db = new PrismaClient({ datasourceUrl: `file:${filename.replaceAll('\\', '/')}` });
  otherConnection = new PrismaClient({ datasourceUrl: `file:${filename.replaceAll('\\', '/')}` });
  app = await createApp(db, origin);
  const shop = await db.shop.create({ data: { name: '面馆', dishes: { create: [{ name: '牛肉面' }, { name: '煎蛋' }, { name: '豆浆' }] }, listings: { create: { platformCode: 'MEITUAN', availability: 'AVAILABLE' } } }, include: { dishes: true, listings: true } });
  shopId = shop.id; dishIds = shop.dishes.map(d => d.id).sort(); listingId = shop.listings[0].id;
  const other = await db.shop.create({ data: { name: '另一家店', dishes: { create: { name: '鸡翅' } } }, include: { dishes: true } });
  otherShopId = other.id; otherDishId = other.dishes[0].id;
});

after(async () => {
  await app?.close();
  await db?.$disconnect();
  await otherConnection?.$disconnect();
  if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function identity() {
  const response = await app.inject({ method: 'POST', url: '/api/v1/session', headers: { origin }, payload: {} });
  assert.equal(response.statusCode, 200, response.body);
  const cookie = response.cookies[0];
  const session = await db.session.findUniqueOrThrow({ where: { tokenHash: createHash('sha256').update(cookie.value).digest('hex') } });
  return { userId: session.userId, cookie: `wte_session=${cookie.value}`, expiresAt: response.json().data.expiresAt };
}
function selection(overrides: Partial<SelectionInput> = {}): SelectionInput {
  return { requestId: randomUUID(), shopId, dishIds: dishIds.slice(0, 2), ...overrides };
}
async function confirm(userId: string, input = selection()) {
  return selectionTransaction(db, tx => writeSelection(tx, userId, input));
}

test('session bootstraps private access, reuses expiry, enforces Origin and strict input', async () => {
  assert.equal((await app.inject('/api/v1/records')).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/session', payload: {} })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/session', headers: { origin: 'https://wrong.example' }, payload: {} })).statusCode, 403);
  const user = await identity();
  const reused = await app.inject({ method: 'POST', url: '/api/v1/session', headers: { origin, cookie: user.cookie }, payload: {} });
  assert.equal(reused.json().data.expiresAt, user.expiresAt);
  assert.equal(reused.cookies.length, 0);
  const settings = await db.userSettings.findUniqueOrThrow({ where: { userId: user.userId } });
  assert.equal(JSON.parse(settings.consentsJson).history, false);
  for (const url of ['/api/v1/records?userId=x', '/api/v1/records?page=0', '/api/v1/records?kind=WRONG', '/api/v1/records?pageSize=101', '/api/v1/records?shopId=not-uuid']) {
    assert.equal((await app.inject({ url, headers: { cookie: user.cookie } })).statusCode, 400, url);
  }
  const empty = await app.inject({ url: '/api/v1/records/shops', headers: { cookie: user.cookie } });
  assert.deepEqual(empty.json().data, { items: [], page: 1, pageSize: 20, total: 0 });
});

test('one selection stores multiple dishes, stable snapshots and order-insensitive idempotency', async () => {
  const user = await identity();
  const input = selection({ shopListingId: listingId });
  const first = await confirm(user.userId, input);
  assert.equal(first.created, true);
  assert.equal(first.record.dishes.length, 2);
  assert.equal(first.record.platformCode, 'MEITUAN');
  const renamedDish = input.dishIds[0];
  await db.dish.update({ where: { id: renamedDish }, data: { name: '临时改名' } });
  await db.shopListing.update({ where: { id: listingId }, data: { availability: 'UNAVAILABLE' } });
  const retry = await confirm(user.userId, { ...input, dishIds: [...input.dishIds].reverse() });
  assert.equal(retry.created, false);
  assert.deepEqual(retry.record, first.record);
  await assert.rejects(confirm(user.userId, { ...input, dishIds: dishIds.slice(0, 1) }), (e: ApiError) => e.code === 'REQUEST_ID_REUSED');
  await assert.rejects(confirm(user.userId, { ...input, shopListingId: null }), (e: ApiError) => e.code === 'REQUEST_ID_REUSED');
  const response = await app.inject({ url: `/api/v1/records?shopId=${shopId}`, headers: { cookie: user.cookie } });
  assert.equal(response.json().data.items[0].dishes.length, 2);
  assert.equal('userId' in response.json().data.items[0], false);
  assert.equal('deletedAt' in response.json().data.items[0], false);
  await db.shopListing.update({ where: { id: listingId }, data: { availability: 'AVAILABLE' } });
  await db.dish.update({ where: { id: renamedDish }, data: { name: first.record.dishes.find(d => d.dishId === renamedDish)!.dishNameSnapshot } });
});

test('separate occasions remain separate; deleting one hides all its dishes and preserves other occasions', async () => {
  const user = await identity();
  const input = selection();
  const first = await confirm(user.userId, input);
  const second = await confirm(user.userId);
  const headers = { origin, cookie: user.cookie };
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/v1/records/${first.record.id}`, headers })).statusCode, 204);
  const removed = await db.record.findUniqueOrThrow({ where: { id: first.record.id } });
  assert.ok(removed.deletedAt);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/v1/records/${first.record.id}`, headers })).statusCode, 204);
  assert.equal((await db.record.findUniqueOrThrow({ where: { id: first.record.id } })).updatedAt.toISOString(), removed.updatedAt.toISOString());
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/v1/records/${first.record.id}`, headers, payload: { reason: '不能修改' } })).statusCode, 404);
  await assert.rejects(confirm(user.userId, input), (e: ApiError) => e.code === 'RECORD_DELETED');
  const service = createRecordsService(db);
  const list = await service.list(user.userId);
  assert.deepEqual(list.items.map(r => r.id), [second.record.id]);
  assert.equal(list.items[0].dishes.length, 2);
  assert.equal((await service.shops(user.userId)).items[0].counts.selected, 1);
  assert.deepEqual((await service.recommendationHistory(user.userId)).map(r => r.id), [second.record.id]);
  assert.equal(await db.recordDish.count({ where: { recordId: first.record.id } }), 2, 'soft deletion preserves child rows for idempotency');
});

test('patch persists reason and recommendation eligibility without removing display counts; cross-session access is hidden', async () => {
  const user = await identity(); const stranger = await identity();
  const { record } = await confirm(user.userId);
  const url = `/api/v1/records/${record.id}`;
  const headers = { origin, cookie: user.cookie };
  const changed = await app.inject({ method: 'PATCH', url, headers, payload: { reason: '赶时间，并不是口味偏好', useForRecommendation: false } });
  assert.equal(changed.statusCode, 200, changed.body);
  assert.equal(changed.json().data.reason, '赶时间，并不是口味偏好');
  const service = createRecordsService(db);
  assert.equal((await service.list(user.userId)).total, 1);
  assert.equal((await service.shops(user.userId)).items[0].counts.selected, 1);
  assert.equal((await service.recommendationHistory(user.userId)).length, 0);
  const cleared = await app.inject({ method: 'PATCH', url, headers, payload: { reason: null, useForRecommendation: true } });
  assert.equal(cleared.json().data.reason, null);
  assert.equal((await service.recommendationHistory(user.userId)).length, 1);
  for (const payload of [{}, { shopId }, { useForRecommendation: 'false' }, { reason: '长'.repeat(201) }, { reason: 42 }]) {
    assert.equal((await app.inject({ method: 'PATCH', url, headers, payload })).statusCode, 400);
  }
  assert.equal((await app.inject({ method: 'PATCH', url, headers: { cookie: user.cookie }, payload: { reason: 'x' } })).statusCode, 403);
  for (const method of ['PATCH', 'DELETE'] as const) {
    assert.equal((await app.inject({ method, url, headers: { origin, cookie: stranger.cookie }, ...(method === 'PATCH' ? { payload: { reason: 'x' } } : {}) })).statusCode, 404);
  }
  assert.equal((await service.list(stranger.userId, { shopId })).total, 0);
});

test('shop filtering retains all kinds/counts, merges platforms, chooses newest snapshot, sorts and paginates', async () => {
  const user = await identity();
  const service = createRecordsService(db);
  await confirm(user.userId, selection({ shopListingId: listingId }));
  const eleme = await db.shopListing.create({ data: { shopId, platformCode: 'ELEME', availability: 'AVAILABLE' } });
  await confirm(user.userId, selection({ shopListingId: eleme.id }));
  await db.record.create({ data: { userId: user.userId, requestId: randomUUID(), shopId, kind: 'PREVIOUSLY_ORDERED', source: 'MOCK_HISTORY', occurredAt: new Date('2030-01-01T00:00:00Z'), shopNameSnapshot: '最新店名快照', useForRecommendation: false } });
  await db.record.create({ data: { userId: user.userId, requestId: randomUUID(), shopId: otherShopId, kind: 'CANDIDATE_NOT_SELECTED', source: 'USER_ACTION', occurredAt: new Date('2020-01-01T00:00:00Z'), shopNameSnapshot: '另一家店' } });
  const filtered = await service.shops(user.userId, { kind: 'SELECTED', pageSize: 1 });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0].shopName, '最新店名快照');
  assert.deepEqual(filtered.items[0].counts, { selected: 2, candidateNotSelected: 0, previouslyOrdered: 1 });
  assert.deepEqual(filtered.items[0].kinds, ['SELECTED', 'PREVIOUSLY_ORDERED']);
  assert.equal((await service.shops(user.userId, { page: 2, pageSize: 1 })).items[0].shopId, otherShopId);
  assert.equal((await service.list(user.userId, { kind: 'SELECTED', pageSize: 1 })).total, 2);
  const http = await app.inject({ url: '/api/v1/records/shops?kind=SELECTED&page=1&pageSize=1', headers: { cookie: user.cookie } });
  assert.equal(http.statusCode, 200, http.body);
  assert.deepEqual(http.json().data, filtered);
});

test('selection rejects empty/duplicate/cross-shop dishes and incorrect listing, rollback removes parent and children', async () => {
  const user = await identity();
  for (const input of [selection({ dishIds: [] }), selection({ dishIds: [dishIds[0], dishIds[0]] }), selection({ dishIds: [otherDishId] }), selection({ shopId: otherShopId, dishIds: [otherDishId], shopListingId: listingId })]) {
    await assert.rejects(confirm(user.userId, input), (e: ApiError) => e.status === 400);
  }
  await assert.rejects(confirm(user.userId, selection({ dishIds: [randomUUID()] })), (e: ApiError) => e.status === 404);
  await assert.rejects(selectionTransaction(db, async tx => { await writeSelection(tx, user.userId, selection()); throw new Error('downstream failure'); }));
  assert.equal(await db.record.count({ where: { userId: user.userId } }), 0);
});

test('database constraints reject mismatched dish/shop linkage and illegal record sources', async () => {
  const user = await identity(); const { record } = await confirm(user.userId);
  await assert.rejects(db.recordDish.create({ data: { recordId: record.id, shopId, dishId: otherDishId, dishNameSnapshot: '错误归属' } }));
  await assert.rejects(db.record.create({ data: { userId: user.userId, requestId: randomUUID(), shopId, kind: 'PREVIOUSLY_ORDERED', source: 'USER_ACTION', occurredAt: new Date(), shopNameSnapshot: '错误来源' } }));
  await assert.rejects(db.shopListing.update({ where: { id: listingId }, data: { platformCode: 'ELEME' } }));
});

test('two real database connections confirming the same request produce one occasion and its dishes', async () => {
  const user = await identity(); const input = selection();
  const results = await Promise.all([
    selectionTransaction(db, tx => writeSelection(tx, user.userId, input)),
    selectionTransaction(otherConnection, tx => writeSelection(tx, user.userId, input)),
  ]);
  assert.equal(results[0].record.id, results[1].record.id);
  assert.equal(results.filter(r => r.created).length, 1);
  assert.equal(await db.record.count({ where: { userId: user.userId } }), 1);
  assert.equal(await db.recordDish.count({ where: { recordId: results[0].record.id } }), 2);
});

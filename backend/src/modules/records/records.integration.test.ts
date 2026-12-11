import { afterAll, beforeAll, expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../../app.js';
import { createTestDatabase } from '../../testing/database.js';
import { hashSessionToken } from '../../common/auth.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof buildApp>;
let shopId: string;
let dishIds: string[];
const origin = 'http://localhost:5173';
const now = new Date('2026-12-01T08:00:00.000Z');

beforeAll(async () => {
  database = await createTestDatabase();
  const db = database.prisma;
  const shop = await db.shop.create({ data: { name: '闭环面馆', distanceMeters: 300 } });
  shopId = shop.id;
  const listing = await db.shopListing.create({ data: { shopId, platformCode: 'MEITUAN', availability: 'AVAILABLE', etaMinutes: 20, deliveryFeeCents: 100, ratingTenths: 48, salesCount: 100, negativeReviewRatePermille: 10 } });
  dishIds = [];
  for (const name of ['牛肉面', '煎蛋', '豆浆']) {
    const dish = await db.dish.create({ data: { shopId, name, tasteTagsJson: '[]', allergenTagsJson: '[]' } });
    dishIds.push(dish.id);
    await db.dishListing.create({ data: { shopId, dishId: dish.id, shopListingId: listing.id, availability: 'AVAILABLE', priceCents: 1000, packagingFeeCents: 100, discountCents: 0 } });
  }
  app = buildApp({ prisma: db, now: () => now });
  await app.ready();
});
afterAll(async () => { await app?.close(); await database?.close(); });

async function session() {
  const response = await app.inject({ method: 'POST', url: '/api/v1/session', headers: { origin }, payload: {} });
  expect(response.statusCode).toBe(200);
  const token = response.cookies[0]!.value;
  const row = await database.prisma.session.findUniqueOrThrow({ where: { tokenHash: hashSessionToken(token) } });
  return { userId: row.userId, headers: { origin, cookie: `wte_session=${token}` } };
}

test('real A/B/C/D flow: browse, add two dishes, confirm one occasion, edit and delete only that occasion', async () => {
  const { headers } = await session();
  expect((await app.inject('/api/v1/discovery')).statusCode).toBe(200);
  for (const id of dishIds.slice(0, 2)) {
    expect((await app.inject({ method: 'PUT', url: `/api/v1/candidates/${id}`, headers, payload: {} })).statusCode).toBe(200);
  }
  const payload = { requestId: randomUUID(), shopId, dishIds: dishIds.slice(0, 2) };
  const first = await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload });
  expect(first.statusCode).toBe(201);
  const record = first.json().data;
  expect(record.dishes).toHaveLength(2);
  const retry = await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload: { ...payload, dishIds: [...payload.dishIds].reverse() } });
  expect(retry.statusCode).toBe(200); expect(retry.json()).toEqual(first.json());
  expect((await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload: { ...payload, dishIds: [dishIds[2]] } })).statusCode).toBe(409);
  const second = await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload: { ...payload, requestId: randomUUID(), dishIds: [dishIds[2]] } });
  expect(second.statusCode).toBe(201);
  expect((await app.inject({ url: '/api/v1/candidates', headers })).json().data.total).toBe(2);
  const updated = await app.inject({ method: 'PATCH', url: `/api/v1/records/${record.id}`, headers, payload: { reason: '赶时间', useForRecommendation: false } });
  expect(updated.json().data).toMatchObject({ reason: '赶时间', useForRecommendation: false });
  expect((await app.inject({ url: '/api/v1/records/shops', headers })).json().data.items[0].counts.selected).toBe(2);
  const other = await session();
  expect((await app.inject({ method: 'DELETE', url: `/api/v1/records/${record.id}`, headers: other.headers })).statusCode).toBe(404);
  for (let i = 0; i < 2; i++) expect((await app.inject({ method: 'DELETE', url: `/api/v1/records/${record.id}`, headers })).statusCode).toBe(204);
  const visible = (await app.inject({ url: `/api/v1/records?shopId=${shopId}`, headers })).json().data;
  expect(visible.total).toBe(1); expect(visible.items[0].id).toBe(second.json().data.id);
  expect(visible.items[0].dishes).toHaveLength(1);
  expect((await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload })).statusCode).toBe(410);
});

test('real recommendation history counts occasions, handles multiple dishes and respects edits, deletion and global consent', async () => {
  const { userId, headers } = await session();
  await app.inject({ method: 'PATCH', url: '/api/v1/me/settings', headers, payload: { consents: { history: true } } });
  async function history(ids: string[]) {
    const row = await database.prisma.record.create({ data: { userId, requestId: randomUUID(), shopId,
      kind: 'PREVIOUSLY_ORDERED', source: 'MOCK_HISTORY', occurredAt: now, shopNameSnapshot: '闭环面馆' } });
    await database.prisma.recordDish.createMany({ data: ids.map(dishId => ({ recordId: row.id, shopId, dishId, dishNameSnapshot: '历史菜品' })) });
    return row.id;
  }
  async function category() {
    const response = await app.inject({ method: 'POST', url: '/api/v1/recommendations', headers, payload: {} });
    expect(response.statusCode).toBe(200);
    return response.json().data.items.find((item: { shop: { id: string } }) => item.shop.id === shopId)?.category;
  }
  const first = await history(dishIds.slice(0, 2));
  expect(await category()).toBe('GENERAL'); // Two dishes are still only one prior occasion.
  const second = await history(dishIds.slice(0, 2));
  expect(await category()).toBe('FAMILIAR_SHOP_NEW_DISH');
  await app.inject({ method: 'PATCH', url: `/api/v1/records/${first}`, headers, payload: { useForRecommendation: false } });
  expect(await category()).toBe('GENERAL');
  await app.inject({ method: 'PATCH', url: `/api/v1/records/${first}`, headers, payload: { useForRecommendation: true } });
  expect(await category()).toBe('FAMILIAR_SHOP_NEW_DISH');
  await app.inject({ method: 'DELETE', url: `/api/v1/records/${second}`, headers });
  expect(await category()).toBe('GENERAL');
  await app.inject({ method: 'PATCH', url: '/api/v1/me/settings', headers, payload: { consents: { history: false } } });
  expect(await category()).toBe('GENERAL');
  expect((await app.inject({ method: 'POST', url: '/api/v1/recommendations/dishes', headers, payload: {} })).statusCode).toBe(200);
});

test('confirmation validates dish membership, requires at least one dish and rejects repeated or extra fields', async () => {
  const { headers } = await session();
  const base = { requestId: randomUUID(), shopId };
  for (const payload of [base, { ...base, dishIds: [] }, { ...base, dishIds: [dishIds[0], dishIds[0]] }, { ...base, dishIds, userId: randomUUID() }]) {
    expect((await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload })).statusCode).toBe(400);
  }
  const other = await database.prisma.shop.create({ data: { name: '另一家店' } });
  const dish = await database.prisma.dish.create({ data: { shopId: other.id, name: '别家的菜' } });
  expect((await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload: { ...base, dishIds: [dish.id] } })).statusCode).toBe(400);
  expect((await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload: { ...base, dishIds: [randomUUID()] } })).statusCode).toBe(404);
});

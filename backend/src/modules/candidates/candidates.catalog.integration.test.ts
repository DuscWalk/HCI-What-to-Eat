import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../../app.js';
import { createTestDatabase } from '../../testing/database.js';
import { records } from '../../../test/support/decision.fixture.js';

const id = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SHOP = id(1), OTHER_SHOP = id(2), DISH = id(11), SECOND_DISH = id(12), OTHER_DISH = id(13);
const MT = id(21), ELEME = id(22), OTHER_LISTING = id(23), MT_OFFER = id(31), EL_OFFER = id(32), WRONG_OFFER = id(33);
const NOW = new Date('2026-12-01T04:00:00.000Z');
const ORIGIN = 'http://localhost:5173';
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof buildApp>;
let headers: { cookie: string; origin: string };

beforeAll(async () => {
  database = await createTestDatabase();
  await database.prisma.$executeRawUnsafe('CREATE TABLE selection_test_sink (user_id TEXT, request_id TEXT, payload TEXT NOT NULL, deleted_at TEXT, PRIMARY KEY(user_id,request_id))');
  app = buildApp({ prisma: database.prisma, now: () => NOW });
  await app.ready();
});
beforeEach(async () => {
  const db = database.prisma;
  await db.record.deleteMany();
  await db.candidate.deleteMany();
  await db.dishListing.deleteMany();
  await db.dish.deleteMany();
  await db.shopListing.deleteMany();
  await db.shop.deleteMany();
  await db.user.deleteMany();
  await db.$executeRaw`DELETE FROM selection_test_sink`;
  await db.shop.createMany({ data: [{ id: SHOP, name: 'A目录店铺', distanceMeters: 500 }, { id: OTHER_SHOP, name: '另一家店' }] });
  await db.dish.createMany({ data: [
    { id: DISH, shopId: SHOP, name: '双平台菜品', tasteTagsJson: '[]', allergenTagsJson: '[]' },
    { id: SECOND_DISH, shopId: SHOP, name: '缺价菜品' },
    { id: OTHER_DISH, shopId: OTHER_SHOP, name: '另一家店的菜' },
  ] });
  await db.shopListing.createMany({ data: [
    { id: MT, shopId: SHOP, platformCode: 'MEITUAN', availability: 'AVAILABLE', etaMinutes: 45, deliveryFeeCents: 200 },
    { id: ELEME, shopId: SHOP, platformCode: 'ELEME', availability: 'AVAILABLE', etaMinutes: 20, deliveryFeeCents: 100 },
    { id: OTHER_LISTING, shopId: OTHER_SHOP, platformCode: 'MEITUAN', availability: 'UNKNOWN' },
  ] });
  await db.dishListing.createMany({ data: [
    { id: MT_OFFER, dishId: DISH, shopId: SHOP, shopListingId: MT, availability: 'AVAILABLE', priceCents: 1800, packagingFeeCents: 100, discountCents: 100, salesCount: 7 },
    { id: EL_OFFER, dishId: DISH, shopId: SHOP, shopListingId: ELEME, availability: 'AVAILABLE', priceCents: 2500, packagingFeeCents: 200, discountCents: 0 },
    { id: WRONG_OFFER, dishId: SECOND_DISH, shopId: SHOP, shopListingId: MT, availability: 'AVAILABLE' },
  ] });
  const session = await app.inject({ method: 'POST', url: '/api/v1/session', headers: { origin: ORIGIN }, payload: {} });
  expect(session.statusCode).toBe(200);
  headers = { cookie: `wte_session=${session.cookies[0]!.value}`, origin: ORIGIN };
});
afterAll(async () => { try { await app?.close(); } finally { await database?.close(); } });

test('default app browses A dishes and adds B candidates with the same current offers', async () => {
  const detail = await app.inject({ url: `/api/v1/dishes/${DISH}` });
  expect(detail.statusCode).toBe(200);
  const added = await app.inject({ method: 'PUT', url: `/api/v1/candidates/${DISH}`, headers, payload: {} });
  expect(added.statusCode).toBe(200);
  expect(added.json().data.dish).toEqual(detail.json().data);
  expect(added.json().data.dish.offers).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: MT_OFFER, salesCount: 7, price: expect.objectContaining({ totalCents: 2000 }) }),
    expect.objectContaining({ id: EL_OFFER, price: expect.objectContaining({ totalCents: 2800 }) }),
  ]));
  const chosen = await app.inject({ method: 'PATCH', url: `/api/v1/candidates/${DISH}`, headers, payload: { chosenListingId: EL_OFFER } });
  expect(chosen.statusCode).toBe(200);
  expect(chosen.json().data).toMatchObject({ chosenListingId: EL_OFFER, chosenListingState: 'AVAILABLE', dish: { lowestComparableOfferId: MT_OFFER } });
});

test('A recommendations remain read-only and can be added through the default B API', async () => {
  const response = await app.inject({ method: 'POST', url: '/api/v1/recommendations', headers,
    payload: { conditions: { maxPriceCents: 2200 } } });
  expect(response.statusCode).toBe(200);
  expect(await database.prisma.candidate.count()).toBe(0);
  expect(response.json().data.items[0].dishes[0]).toMatchObject({ dish: { id: DISH }, matchingOfferIds: [MT_OFFER], lowestMatchingOfferId: MT_OFFER });
  expect((await app.inject({ method: 'PUT', url: `/api/v1/candidates/${DISH}`, headers, payload: {} })).statusCode).toBe(200);
  expect((await app.inject({ url: '/api/v1/candidates', headers })).json().data.total).toBe(1);
});

test('A repricing and platform unavailability update B display without replacing the chosen offer', async () => {
  await app.inject({ method: 'PUT', url: `/api/v1/candidates/${DISH}`, headers, payload: {} });
  await app.inject({ method: 'PATCH', url: `/api/v1/candidates/${DISH}`, headers, payload: { chosenListingId: EL_OFFER } });
  await database.prisma.dishListing.update({ where: { id: MT_OFFER }, data: { priceCents: 2000 } });
  await database.prisma.shopListing.update({ where: { id: ELEME }, data: { availability: 'UNAVAILABLE' } });
  const response = await app.inject({ url: '/api/v1/candidates', headers });
  expect(response.statusCode).toBe(200);
  expect(response.json().data.items[0]).toMatchObject({ status: 'ACTIVE', chosenListingId: EL_OFFER, chosenListingState: 'UNAVAILABLE' });
  expect(response.json().data.items[0].dish.offers.find((offer: { id: string }) => offer.id === MT_OFFER).price.totalCents).toBe(2200);
  const random = await app.inject({ url: '/api/v1/candidates/random', headers });
  expect(random.json().data.item).toEqual(response.json().data.items[0].dish);
  expect(await database.prisma.candidate.count()).toBe(1);
});

test('real catalog adapter distinguishes missing dishes/offers and wrong-dish offers', async () => {
  expect((await app.inject({ method: 'PUT', url: `/api/v1/candidates/${id(999)}`, headers, payload: {} })).statusCode).toBe(404);
  await app.inject({ method: 'PUT', url: `/api/v1/candidates/${DISH}`, headers, payload: {} });
  for (const [offerId, status] of [[id(998), 404], [WRONG_OFFER, 400]] as const) {
    const response = await app.inject({ method: 'PATCH', url: `/api/v1/candidates/${DISH}`, headers, payload: { chosenListingId: offerId } });
    expect(response.statusCode).toBe(status);
  }
  expect((await app.inject({ url: '/api/v1/candidates', headers })).json().data.items[0].chosenListingId).toBeNull();
});

test('missing-price and unavailable dishes stay in the effective candidate random pool', async () => {
  const added = await app.inject({ method: 'PUT', url: `/api/v1/candidates/${SECOND_DISH}`, headers, payload: {} });
  expect(added.statusCode).toBe(200);
  expect(added.json().data.dish.lowestComparableOfferId).toBeNull();
  expect(added.json().data.dish.offers[0]).toMatchObject({ priceStatus: 'INCOMPLETE', price: { totalCents: null } });
  await database.prisma.dishListing.update({ where: { id: WRONG_OFFER }, data: { availability: 'UNAVAILABLE' } });
  expect((await app.inject({ url: '/api/v1/candidates/random', headers })).json().data.item.id).toBe(SECOND_DISH);
});

test('default real candidate API respects D limits and isolates two Cookie sessions', async () => {
  expect((await app.inject({ method: 'PATCH', url: '/api/v1/me/settings', headers, payload: { settings: { candidateLimit: 1 } } })).statusCode).toBe(200);
  expect((await app.inject({ method: 'PUT', url: `/api/v1/candidates/${DISH}`, headers, payload: {} })).statusCode).toBe(200);
  expect((await app.inject({ method: 'PUT', url: `/api/v1/candidates/${SECOND_DISH}`, headers, payload: {} })).json().error.code).toBe('CANDIDATE_LIMIT_REACHED');
  const second = await app.inject({ method: 'POST', url: '/api/v1/session', headers: { origin: ORIGIN }, payload: {} });
  const secondHeaders = { cookie: `wte_session=${second.cookies[0]!.value}`, origin: ORIGIN };
  expect((await app.inject({ url: '/api/v1/candidates', headers: secondHeaders })).json().data.total).toBe(0);
  expect((await app.inject({ method: 'DELETE', url: `/api/v1/candidates/${DISH}`, headers: secondHeaders })).statusCode).toBe(404);
});

test('selection resolves A shops/platforms when only the C test port is supplied', async () => {
  // Only C is doubled here; all catalog/price reads use A and the same SQLite tx.
  const instance = buildApp({ prisma: database.prisma, now: () => NOW, selections: { records } });
  try {
    const input = { requestId: randomUUID(), shopId: SHOP, shopListingId: ELEME, dishIds: [DISH] };
    const first = await instance.inject({ method: 'POST', url: '/api/v1/selections', headers, payload: input });
    expect(first.statusCode).toBe(201);
    expect(first.json().data).toMatchObject({ shopId: SHOP, shopListingId: ELEME, platformCode: 'ELEME', kind: 'SELECTED', shopNameSnapshot: 'A目录店铺' });
    await database.prisma.shopListing.update({ where: { id: ELEME }, data: { availability: 'UNAVAILABLE' } });
    const retry = await instance.inject({ method: 'POST', url: '/api/v1/selections', headers, payload: input });
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toEqual(first.json());
    expect(await database.prisma.candidate.count()).toBe(0);
  } finally { await instance.close(); }
});

test('selection real adapter rejects missing, wrong-shop and unavailable listings without writes', async () => {
  const instance = buildApp({ prisma: database.prisma, now: () => NOW, selections: { records } });
  try {
    for (const [shopId, listingId, status] of [[id(999), ELEME, 404], [SHOP, id(998), 404], [SHOP, OTHER_LISTING, 400], [OTHER_SHOP, OTHER_LISTING, 409]] as const) {
      const result = await instance.inject({ method: 'POST', url: '/api/v1/selections', headers,
        payload: { requestId: randomUUID(), shopId, shopListingId: listingId, dishIds: [DISH] } });
      expect(result.statusCode).toBe(status);
    }
    expect(await database.prisma.$queryRaw`SELECT * FROM selection_test_sink`).toEqual([]);
  } finally { await instance.close(); }
});

test('records an Ele.me choice when its listing has delivery details and no menu offer', async () => {
  const db = database.prisma;
  await db.dishListing.delete({ where: { id: EL_OFFER } });
  await db.shopListing.update({ where: { id: ELEME }, data: {
    availability: 'UNKNOWN', deliveryFeeCents: null, deliveryFeeMinimumCents: 2500, deliveryFeeAtMinimumCents: 0,
  } });
  const input = { requestId: randomUUID(), shopId: SHOP, shopListingId: ELEME, dishIds: [DISH] };
  const saved = await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload: input });
  expect(saved.statusCode).toBe(201);
  expect(saved.json().data).toMatchObject({ shopListingId: ELEME, platformCode: 'ELEME', kind: 'SELECTED' });

  await db.shopListing.update({ where: { id: ELEME }, data: { availability: 'UNAVAILABLE' } });
  const unavailable = await app.inject({ method: 'POST', url: '/api/v1/selections', headers,
    payload: { ...input, requestId: randomUUID() } });
  expect(unavailable.json().error.code).toBe('OFFER_NOT_SELECTABLE');
  expect(await db.record.count()).toBe(1);
});

test('default app installs C real persistence, not the test sink', async () => {
  const result = await app.inject({ method: 'POST', url: '/api/v1/selections', headers, payload: { requestId: randomUUID(), shopId: SHOP, dishIds: [DISH, SECOND_DISH] } });
  expect(result.statusCode).toBe(201);
  expect(result.json().data.dishes).toHaveLength(2);
  expect(await database.prisma.record.count()).toBe(1);
  expect(await database.prisma.$queryRaw`SELECT * FROM selection_test_sink`).toEqual([]);
});

import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { buildApp } from '../../app.js';
import { createPrismaClient, initializeDatabase } from '../../db.js';
import { createTestDatabase } from '../../testing/database.js';
import { getDish, getShop, listDishes } from './index.js';
import { INT_MAX } from './catalog.schemas.js';

const id = (value: number) => `00000000-0000-4000-8000-${value.toString().padStart(12, '0')}`;
const SHOP = id(1), OTHER_SHOP = id(2), DISH = id(11), UNKNOWN_DISH = id(12), OTHER_DISH = id(13);
const MEITUAN = id(21), ELEME = id(22), OTHER_LISTING = id(23), OFFER = id(31), UNKNOWN_OFFER = id(32);
const diagnose = vi.fn();
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  database = await createTestDatabase();
  app = buildApp({ prisma: database.prisma, diagnoseInvalidOffer: diagnose });
  await app.ready();
});
afterAll(async () => {
  try { await app?.close(); } finally { await database?.close(); }
});
beforeEach(async () => {
  const { prisma } = database;
  diagnose.mockClear();
  await prisma.dishListing.deleteMany();
  await prisma.dish.deleteMany();
  await prisma.shopListing.deleteMany();
  await prisma.shop.deleteMany();
  // Minimal, disposable inputs. No seed/import or persistent demonstration database.
  await prisma.shop.createMany({ data: [
    { id: SHOP, name: '椒香小馆', category: '中餐', distanceMeters: 1000 },
    { id: OTHER_SHOP, name: '清爽沙拉', category: '轻食' },
  ] });
  await prisma.dish.createMany({ data: [
    { id: DISH, shopId: SHOP, name: '宫保鸡丁', category: '盖饭', tasteTagsJson: '["辣"]',
      allergenTagsJson: '["花生"]', portion: 'REGULAR' },
    { id: UNKNOWN_DISH, shopId: SHOP, name: '香菇鸡丁', category: '盖饭', tasteTagsJson: '[]' },
    { id: OTHER_DISH, shopId: OTHER_SHOP, name: '素食沙拉', category: '沙拉',
      tasteTagsJson: '[]', allergenTagsJson: '[]', portion: 'SMALL' },
  ] });
  await prisma.shopListing.createMany({ data: [
    { id: MEITUAN, shopId: SHOP, platformCode: 'MEITUAN', availability: 'AVAILABLE', etaMinutes: 20,
      deliveryFeeCents: 300, ratingTenths: 45, salesCount: 100, negativeReviewRatePermille: 10 },
    { id: ELEME, shopId: SHOP, platformCode: 'ELEME', availability: 'AVAILABLE', etaMinutes: 35 },
    { id: OTHER_LISTING, shopId: OTHER_SHOP, platformCode: 'MEITUAN' },
  ] });
  await prisma.dishListing.createMany({ data: [
    { id: OFFER, dishId: DISH, shopId: SHOP, shopListingId: MEITUAN, availability: 'AVAILABLE',
      priceCents: 1800, packagingFeeCents: 200, discountCents: 100 },
    { id: UNKNOWN_OFFER, dishId: DISH, shopId: SHOP, shopListingId: ELEME, availability: 'AVAILABLE',
      priceCents: 1700, packagingFeeCents: 200, discountCents: 0 },
  ] });
});

describe('public catalog HTTP endpoints', () => {
  test('finds dishes by the browse category even when the shop uses another category', async () => {
    const query = new URLSearchParams({ category: '米饭快餐', q: '鸡丁' });
    const { data } = (await app.inject({ url: `/api/v1/discovery?${query}` })).json();
    expect(data).toMatchObject({ total: 1, items: [{ shop: { id: SHOP },
      dishes: [{ id: DISH }, { id: UNKNOWN_DISH }], matchedDishIds: [DISH, UNKNOWN_DISH] }] });
  });

  test('finds synonyms and custom labels while keeping the full menu available', async () => {
    const pizza = id(14), special = id(15);
    await database.prisma.dish.createMany({ data: [
      { id: pizza, shopId: SHOP, name: '芝士比萨', category: '新品菜单' },
      { id: special, shopId: SHOP, name: '桂花糯米藕', category: '江南限定' },
    ] });
    const examples = [['芝士披萨', pizza], ['江南限定', special], ['桂花糯米藕', special], ['辣', DISH]] as const;
    for (const [q, matched] of examples) {
      const query = new URLSearchParams({ q });
      const { data } = (await app.inject({ url: `/api/v1/discovery?${query}` })).json();
      expect(data).toMatchObject({ total: 1, items: [{ shop: { id: SHOP }, matchedDishIds: [matched] }] });
      expect(data.items[0].dishes).toHaveLength(4);
    }
    const all = (await app.inject({ url: '/api/v1/discovery' })).json().data;
    expect(all.items.find((item: { shop: { id: string } }) => item.shop.id === SHOP).dishes)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: special, category: '江南限定' })]));
    const filters = new URLSearchParams({ category: '汉堡披萨', q: '江南限定' });
    expect((await app.inject({ url: `/api/v1/discovery?${filters}` })).json().data.total).toBe(0);
  });

  test('returns complete shop DTOs, without a session or platform fees at the logical-shop level', async () => {
    const response = await app.inject({ url: '/api/v1/shops' });
    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(data).toMatchObject({ page: 1, pageSize: 20, total: 2 });
    expect(data.items.map((shop: { id: string }) => shop.id)).toEqual([SHOP, OTHER_SHOP]);
    expect(data.items[0]).toEqual({ id: SHOP, name: '椒香小馆', imageUrl: null, category: '中餐', distanceMeters: 1000,
      source: 'MOCK', platformListings: [
        { id: ELEME, shopId: SHOP, platformCode: 'ELEME', availability: 'AVAILABLE', etaMinutes: 35,
          deliveryFeeCents: null, ratingTenths: null, salesCount: null, negativeReviewRatePermille: null },
        { id: MEITUAN, shopId: SHOP, platformCode: 'MEITUAN', availability: 'AVAILABLE', etaMinutes: 20,
          deliveryFeeCents: 300, ratingTenths: 45, salesCount: 100, negativeReviewRatePermille: 10 },
      ] });
    expect((await app.inject({ url: `/api/v1/shops/${SHOP}` })).json().data).toEqual(data.items[0]);
    expect(response.headers['set-cookie']).toBeUndefined();
  });
  test('returns complete dish DTOs with ordered offers, known minimum and nulls', async () => {
    const response = await app.inject({ url: `/api/v1/dishes/${DISH}` });
    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(data).toMatchObject({ id: DISH, shopId: SHOP, name: '宫保鸡丁', imageUrl: null, category: '盖饭',
      tasteTags: ['辣'], allergenTags: ['花生'], portion: 'REGULAR', lowestComparableOfferId: OFFER });
    expect(Object.keys(data).sort()).toEqual(['id', 'shopId', 'name', 'imageUrl', 'category', 'tasteTags',
      'allergenTags', 'portion', 'shop', 'offers', 'lowestComparableOfferId'].sort());
    expect(data.offers.map((offer: { id: string }) => offer.id)).toEqual([UNKNOWN_OFFER, OFFER]);
    expect(data.offers[0]).toMatchObject({ priceStatus: 'INCOMPLETE', priceIssueCode: null,
      price: { totalCents: null, missingComponents: ['DELIVERY'] } });
    expect(data.offers[1]).toMatchObject({ priceStatus: 'COMPLETE', priceIssueCode: null,
      price: { currency: 'CNY', scope: 'SINGLE_DISH', estimated: true, totalCents: 2200 } });
    expect(data).not.toHaveProperty('price');
    expect(data).not.toHaveProperty('tasteTagsJson');
  });
  test('preserves the distinction between unknown tags and known empty tags', async () => {
    const a = (await app.inject({ url: `/api/v1/dishes/${UNKNOWN_DISH}` })).json().data;
    expect(a).toMatchObject({ tasteTags: [], allergenTags: null, portion: null, offers: [], lowestComparableOfferId: null });
    const b = (await app.inject({ url: `/api/v1/dishes/${OTHER_DISH}` })).json().data;
    expect(b.allergenTags).toEqual([]);
  });
  test('applies filters together, trims q, and counts before paging', async () => {
    const query = new URLSearchParams({ shopId: SHOP, q: ' 鸡丁 ', category: '盖饭', page: '2', pageSize: '1' });
    const response = await app.inject({ url: `/api/v1/dishes?${query}` });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({ page: 2, pageSize: 1, total: 2, items: [{ id: UNKNOWN_DISH }] });
    const shops = await app.inject({ url: `/api/v1/shops?${new URLSearchParams({ q: '椒香', category: '轻食' })}` });
    expect(shops.json().data).toMatchObject({ items: [], total: 0 });
    const exact = await app.inject({ url: `/api/v1/shops?${new URLSearchParams({ category: '中' })}` });
    expect(exact.json().data.total).toBe(0);
  });
  test('unknown shop filters and pages past the end are empty, not 404', async () => {
    for (const url of [`/api/v1/dishes?shopId=${randomUUID()}`, '/api/v1/shops?page=99', '/api/v1/dishes?page=99']) {
      const response = await app.inject({ url });
      expect(response.statusCode).toBe(200);
      expect(response.json().data.items).toEqual([]);
    }
  });
  test('handles a valid large page without overflowing Prisma skip', async () => {
    const response = await app.inject({ url: `/api/v1/dishes?page=${INT_MAX}&pageSize=100` });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({ items: [], page: INT_MAX, pageSize: 100, total: 3 });
  });
  test('treats SQL wildcard characters as literal name substrings', async () => {
    await database.prisma.shop.create({ data: { name: '100%_店' } });
    for (const q of ['%', '_']) {
      const response = await app.inject({ url: `/api/v1/shops?${new URLSearchParams({ q })}` });
      expect(response.statusCode).toBe(200);
      expect(response.json().data).toMatchObject({ total: 1, items: [{ name: '100%_店' }] });
    }
  });
  test.each(['shops', 'dishes'])('%s missing details return contract errors', async (resource) => {
    const missing = await app.inject({ url: `/api/v1/${resource}/${randomUUID()}` });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('NOT_FOUND');
    const invalid = await app.inject({ url: `/api/v1/${resource}/not-a-uuid` });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe('VALIDATION_ERROR');
    expect((await app.inject({ url: `/api/v1/${resource}/${SHOP}?page=1` })).statusCode).toBe(400);
  });
  test.each([
    'page=0', 'page=-1', 'page=1.5', 'page=1e2', 'page=', 'page=NaN', 'page=999999999999999999999',
    'pageSize=0', 'pageSize=101', 'page=1&page=2', 'q=', 'q=%20%20', 'q=a&q=b',
    'category=%20', `q=${'a'.repeat(101)}`, `category=${'a'.repeat(101)}`, 'userId=abc', 'unknown=true',
  ])('rejects malformed or unknown shop query %s', async (query) => {
    const response = await app.inject({ url: `/api/v1/shops?${query}` });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
  });
  test.each(['shopId=bad', 'shopId=', `shopId=${SHOP}&shopId=${OTHER_SHOP}`, 'conditions=x'])
    ('rejects malformed dish query %s', async (query) => {
      const response = await app.inject({ url: `/api/v1/dishes?${query}` });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    });
  test('does not make known bad prices fail the whole list and emits a bounded diagnostic', async () => {
    // Simulate legacy corruption through direct storage, not an application write API.
    await database.prisma.dishListing.update({ where: { id: OFFER }, data: { discountCents: 99999 } });
    const response = await app.inject({ url: '/api/v1/dishes' });
    expect(response.statusCode).toBe(200);
    const affected = response.json().data.items.find((item: { id: string }) => item.id === DISH);
    expect(affected.offers.find((offer: { id: string }) => offer.id === OFFER))
      .toMatchObject({ priceStatus: 'INVALID', price: null, priceIssueCode: 'DISCOUNT_EXCEEDS_SUBTOTAL' });
    expect(affected.lowestComparableOfferId).toBeNull();
    expect(diagnose).toHaveBeenCalledOnce();
    expect(diagnose).toHaveBeenCalledWith({ offerId: OFFER, code: 'DISCOUNT_EXCEEDS_SUBTOTAL' });
  });
  test('real storage errors stay 500, and do not leak database information', async () => {
    // A real uninitialized SQLite database, rather than replacing Prisma's dynamic methods.
    const uninitialized = buildApp({ databaseUrl: `file:${join(database.directory, 'uninitialized.db')}` });
    try {
      const response = await uninitialized.inject({ url: `/api/v1/shops/${SHOP}` });
      expect(response.statusCode).toBe(500);
      expect(response.json().error.code).toBe('INTERNAL_ERROR');
      expect(response.body).not.toContain(database.directory);
      expect(response.body).not.toContain('SQL');
      expect(response.body).not.toContain('table');
    } finally { await uninitialized.close(); }
  });
  test('can share the same DTOs with B inside a real Prisma transaction', async () => {
    const viaFunction = await database.prisma.$transaction((tx) => getDish(tx, DISH, diagnose));
    expect(viaFunction).toEqual((await app.inject({ url: `/api/v1/dishes/${DISH}` })).json().data);
    expect(await getShop(database.prisma, SHOP)).toEqual(viaFunction.shop);
    expect((await listDishes(database.prisma, { page: 1, pageSize: 20, shopId: SHOP })).total).toBe(2);
    await expect(getDish(database.prisma, randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  test('queries do not create sessions, write records, or alter catalog rows', async () => {
    const snapshot = await database.prisma.dishListing.findMany({ orderBy: { id: 'asc' } });
    await app.inject({ url: '/api/v1/shops' });
    await app.inject({ url: '/api/v1/dishes' });
    expect(await database.prisma.dishListing.findMany({ orderBy: { id: 'asc' } })).toEqual(snapshot);
    expect(await database.prisma.user.count()).toBe(0);
    expect(await database.prisma.session.count()).toBe(0);
  });
  test('a competing SQLite transaction produces bounded retries and a contract 503', async () => {
    const url = `${database.databaseUrl}?connection_limit=1&socket_timeout=0`;
    const holder = createPrismaClient(url);
    const contender = createPrismaClient(url);
    const waitingApp = buildApp({ prisma: contender });
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const locked = new Promise<void>((resolve) => { started = resolve; });
    await initializeDatabase(holder);
    await waitingApp.ready();
    const transaction = holder.$transaction(async () => { started(); await gate; });
    await locked;
    try {
      const response = await waitingApp.inject({ url: '/api/v1/shops' });
      expect(response.statusCode).toBe(503);
      expect(response.json().error.code).toBe('DATABASE_BUSY');
    } finally {
      release();
      await transaction;
      await waitingApp.close();
      await Promise.all([contender.$disconnect(), holder.$disconnect()]);
    }
  });
  test('an empty database is normal and is not automatically populated', async () => {
    await database.prisma.dishListing.deleteMany(); await database.prisma.dish.deleteMany();
    await database.prisma.shopListing.deleteMany(); await database.prisma.shop.deleteMany();
    for (const resource of ['shops', 'dishes']) {
      const response = await app.inject({ url: `/api/v1/${resource}` });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ data: { items: [], page: 1, pageSize: 20, total: 0 } });
    }
    expect(await database.prisma.shop.count()).toBe(0);
  });
});

describe('catalog database constraints', () => {
  test('enforces shop/platform and dish/offer uniqueness in SQLite', async () => {
    await expect(database.prisma.shopListing.create({ data: { shopId: SHOP, platformCode: 'MEITUAN' } }))
      .rejects.toMatchObject({ code: 'P2002' });
    await expect(database.prisma.dishListing.create({ data: { dishId: DISH, shopId: SHOP, shopListingId: MEITUAN } }))
      .rejects.toMatchObject({ code: 'P2002' });
  });
  test('enforces both composite foreign keys and restricts parent deletion', async () => {
    await expect(database.prisma.dishListing.create({ data: { dishId: DISH, shopId: OTHER_SHOP, shopListingId: OTHER_LISTING } }))
      .rejects.toMatchObject({ code: 'P2003' });
    await expect(database.prisma.dishListing.create({ data: { dishId: OTHER_DISH, shopId: OTHER_SHOP, shopListingId: MEITUAN } }))
      .rejects.toMatchObject({ code: 'P2003' });
    await expect(database.prisma.dish.create({ data: { name: '孤立菜', shopId: randomUUID() } }))
      .rejects.toMatchObject({ code: 'P2003' });
    await expect(database.prisma.shop.delete({ where: { id: SHOP } })).rejects.toMatchObject({ code: 'P2003' });
    await expect(database.prisma.dish.delete({ where: { id: DISH } })).rejects.toMatchObject({ code: 'P2003' });
    await expect(database.prisma.shopListing.delete({ where: { id: MEITUAN } })).rejects.toMatchObject({ code: 'P2003' });
  });
  test.each([
    { name: '' }, { name: '   ' }, { name: 'x'.repeat(101) }, { distanceMeters: -1 },
    { category: ' ' },
  ])('rejects invalid shop fields %j', async (data) => {
    await expect(database.prisma.shop.update({ where: { id: SHOP }, data })).rejects.toThrow();
    expect((await database.prisma.shop.findUniqueOrThrow({ where: { id: SHOP } })).name).toBe('椒香小馆');
  });
  test.each([
    { etaMinutes: -1 }, { deliveryFeeCents: -1 }, { ratingTenths: 51 }, { salesCount: -1 },
    { negativeReviewRatePermille: 1001 }, { availability: 'BROKEN' },
  ])('rejects invalid listing fields %j', async (data) => {
    await expect(database.prisma.shopListing.update({ where: { id: MEITUAN }, data })).rejects.toThrow();
  });
  test.each([{ priceCents: -1 }, { packagingFeeCents: -1 }, { discountCents: -1 }, { availability: 'BROKEN' }])
    ('rejects invalid dish listing fields %j', async (data) => {
      await expect(database.prisma.dishListing.update({ where: { id: OFFER }, data })).rejects.toThrow();
    });
  test.each(['not-json', '{}', '[1]', '[null]', '[""]', '[" a"]', '["x","x"]',
    JSON.stringify(['x'.repeat(33)]), JSON.stringify(Array.from({ length: 21 }, (_, i) => String(i)))])
    ('rejects malformed stored tags on insert and update: %s', async (value) => {
      await expect(database.prisma.dish.create({ data: { shopId: SHOP, name: '坏标签', tasteTagsJson: value } })).rejects.toThrow();
      await expect(database.prisma.dish.update({ where: { id: DISH }, data: { allergenTagsJson: value } })).rejects.toThrow();
      expect((await database.prisma.dish.findUniqueOrThrow({ where: { id: DISH } })).allergenTagsJson).toBe('["花生"]');
    });
  test('rejects non-integer/out-of-range amounts even through raw SQL', async () => {
    await expect(database.prisma.$executeRaw`UPDATE dish_listings SET price_cents = ${1.5} WHERE id = ${OFFER}`).rejects.toThrow();
    await expect(database.prisma.$executeRaw`UPDATE dish_listings SET price_cents = ${INT_MAX + 1} WHERE id = ${OFFER}`).rejects.toThrow();
    await expect(database.prisma.dish.update({ where: { id: DISH }, data: { portion: 'HUGE' } })).rejects.toThrow();
    await expect(database.prisma.shopListing.create({ data: { shopId: SHOP, platformCode: 'OTHER' } })).rejects.toThrow();
  });
  test('does not allow listing bindings or identities to be reassigned', async () => {
    await expect(database.prisma.shopListing.update({ where: { id: OTHER_LISTING }, data: { platformCode: 'ELEME' } })).rejects.toThrow();
    await expect(database.prisma.shopListing.update({ where: { id: OTHER_LISTING }, data: { shopId: SHOP } })).rejects.toThrow();
    await expect(database.prisma.dishListing.update({ where: { id: OFFER }, data: { shopListingId: ELEME } })).rejects.toThrow();
    await expect(database.prisma.shop.update({ where: { id: OTHER_SHOP }, data: { id: randomUUID() } })).rejects.toThrow();
    await expect(database.prisma.dish.update({ where: { id: OTHER_DISH }, data: { id: randomUUID() } })).rejects.toThrow();
  });
});

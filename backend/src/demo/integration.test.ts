import { afterAll, beforeAll, expect, test } from 'vitest';
import { buildApp } from '../app.js';
import { createTestDatabase } from '../testing/database.js';
import { demoShops } from './catalog.js';
import { demoId, seedDemo } from './seed.js';

const dishCount = demoShops.reduce((sum, shop) => sum + shop.dishes.length, 0);
const platformsPerShop = 2;

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof buildApp>;
let cookie: string;
const headers = { origin: 'http://localhost:5173', 'content-type': 'application/json' };
beforeAll(async () => {
  db = await createTestDatabase();
  await seedDemo(db.prisma);
  app = buildApp({ prisma: db.prisma });
  await app.ready();
  const session = await app.inject({ method: 'POST', url: '/api/v1/session', headers, payload: '{}' });
  expect(session.statusCode).toBe(200);
  cookie = `wte_session=${session.cookies[0]!.value}`;
}, 60_000);
afterAll(async () => { try { await app?.close(); } finally { await db?.close(); } });

test('re-seeding is idempotent and preserves existing users and unrelated shops', async () => {
  const extra = await db.prisma.shop.create({ data: { name: '非演示商家' } });
  const users = await db.prisma.user.count();
  expect(await seedDemo(db.prisma)).toEqual({
    shops: demoShops.length, dishes: dishCount,
    shopListings: demoShops.length * platformsPerShop, dishListings: dishCount * platformsPerShop,
  });
  expect(await db.prisma.shop.count()).toBe(demoShops.length + 1);
  expect(await db.prisma.dish.count()).toBe(dishCount);
  expect(await db.prisma.dishListing.count()).toBe(dishCount * platformsPerShop);
  expect(await db.prisma.user.count()).toBe(users);
  expect(await db.prisma.shop.findUnique({ where: { id: extra.id } })).not.toBeNull();
});
test('home searches names, categories and dish names and returns database prices and sales', async () => {
  const home = await app.inject({ url: '/api/v1/discovery?sort=DISTANCE&pageSize=100' });
  expect(home.statusCode).toBe(200);
  expect(home.json().data.total).toBe(demoShops.length);
  expect(home.json().data.items[0].shop.name).toBe('米香便当');
  for (const q of ['小满', '炒饭', '家常炒菜']) {
    const result = await app.inject({ url: `/api/v1/discovery?q=${encodeURIComponent(q)}` });
    expect(result.statusCode).toBe(200);
    expect(result.json().data.items.some((item: { shop: { name: string } }) => item.shop.name === '小满食堂')).toBe(true);
  }
  const rice = (await app.inject({ url: `/api/v1/dishes/${demoId('dish:rice-1')}` })).json().data;
  const offer = rice.offers.find((item: { id: string }) => item.id === rice.lowestComparableOfferId);
  expect(offer.salesCount).toBe(826);
  expect(offer.price.totalCents).toBe(2290); // 1990 + packaging 100 + delivery 200.
  await expect(db.prisma.dishListing.update({ where: { id: offer.id }, data: { salesCount: -1 } })).rejects.toThrow();
  expect((await app.inject({ url: '/api/v1/discovery?sort=BOGUS' })).statusCode).toBe(400);
});
async function recommend(conditions = {}, offset = 0, pageSize?: number) {
  const response = await app.inject({ method: 'POST', url: '/api/v1/recommendations/dishes',
    headers: { ...headers, cookie }, payload: JSON.stringify({ conditions, offset, pageSize }) });
  expect(response.statusCode).toBe(200);
  return response.json().data;
}
test.each([undefined, 5])('dish recommendation pages (requested size %s) cover all matches once in deterministic quality-ranked shop rounds', async (requestedSize) => {
  const seen = new Set<string>();
  const pageSize = requestedSize ?? 3;
  const order: string[] = [];
  const counts = new Map<string, number>();
  let previousRound = 0;
  let previousQuality = Infinity;
  for (let offset = 0; offset < dishCount; offset += pageSize) {
    const page = await recommend({}, offset, requestedSize);
    expect(page).toMatchObject({ total: dishCount, offset, pageSize });
    expect(page.items).toHaveLength(Math.min(pageSize, dishCount - offset));
    for (const item of page.items) {
      expect(seen.has(item.dish.id)).toBe(false); seen.add(item.dish.id);
      // Interleaving happens before pagination. A second dish from any shop must
      // wait until every shop has supplied its first, regardless of page size.
      const shop = item.dish.shopId;
      const round = counts.get(shop) ?? 0;
      expect(round).toBeGreaterThanOrEqual(previousRound);
      if (!round) {
        expect(item.qualityScore).toBeLessThanOrEqual(previousQuality);
        previousQuality = item.qualityScore;
      }
      previousRound = round;
      counts.set(shop, round + 1);
      order.push(item.dish.id);
      expect(item.matchingOfferIds).toContain(item.lowestMatchingOfferId);
    }
  }
  expect(counts.size).toBe(demoShops.length);
  expect(seen.size).toBe(dishCount);
  // A different page size must reveal the same global order, not restart each round.
  const otherSize = pageSize === 3 ? 5 : 3;
  const replay: string[] = [];
  for (let offset = 0; offset < dishCount; offset += otherSize) {
    const page = await recommend({}, offset, otherSize);
    replay.push(...page.items.map((item: { dish: { id: string } }) => item.dish.id));
  }
  expect(replay).toEqual(order);
  expect((await recommend({}, dishCount)).items).toEqual([]);
});
test('budget and ETA apply to the same offer and explicit taste is a hard filter', async () => {
  const conditions = { maxPriceCents: 2000, maxEtaMinutes: 25, tasteTags: ['清淡'] };
  const page = await recommend(conditions);
  expect(page.total).toBeGreaterThan(0);
  for (const item of page.items) {
    expect(item.dish.tasteTags).toContain('清淡');
    const offer = item.dish.offers.find((offer: { id: string }) => offer.id === item.lowestMatchingOfferId);
    expect(offer.price.totalCents).toBeLessThanOrEqual(2000);
    expect(offer.etaMinutes).toBeLessThanOrEqual(25);
  }
  expect((await recommend({ maxPriceCents: 1 })).total).toBe(0);
  expect((await app.inject({ method: 'POST', url: '/api/v1/recommendations/dishes', headers, payload: '{}' })).statusCode).toBe(401);
  expect((await app.inject({ method: 'POST', url: '/api/v1/recommendations/dishes', headers: { ...headers, cookie }, payload: '{"offset":-1}' })).statusCode).toBe(400);
});

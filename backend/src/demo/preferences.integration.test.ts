import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { buildApp } from '../app.js';
import { createTestDatabase } from '../testing/database.js';
import type { RecommendationDish } from '../modules/recommendation/recommendation.types.js';
import type { DishDTO, ShopDTO } from '../modules/catalog/catalog.types.js';
import { demoShops } from './catalog.js';
import { demoId, seedDemo } from './seed.js';

const dishes = demoShops.flatMap(shop => shop.dishes);
const expectedIds = dishes.map(dish => demoId(`dish:${dish.id}`)).sort();

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof buildApp>;
const headers = { origin: 'http://localhost:5173', 'content-type': 'application/json' };
type Page = { items: (RecommendationDish & { qualityScore: number | null })[]; total: number };
beforeAll(async () => {
  db = await createTestDatabase();
  await seedDemo(db.prisma);
  app = buildApp({ prisma: db.prisma });
  await app.ready();
}, 60_000);
afterAll(async () => { try { await app?.close(); } finally { await db?.close(); } });

async function session() {
  const response = await app.inject({ method: 'POST', url: '/api/v1/session', headers, payload: '{}' });
  expect(response.statusCode).toBe(200);
  return `wte_session=${response.cookies[0]!.value}`;
}
async function settings(cookie: string, patch?: object) {
  const response = await app.inject({ method: patch ? 'PATCH' : 'GET', url: '/api/v1/me/settings',
    headers: { ...headers, cookie }, ...(patch ? { payload: JSON.stringify(patch) } : {}) });
  expect(response.statusCode).toBe(200);
  return response.json().data;
}
async function allDishes(cookie: string, conditions: object = {}) {
  const items: Page['items'] = [];
  let total = 0;
  for (let offset = 0; offset === 0 || offset < total; offset += 3) {
    const response = await app.inject({ method: 'POST', url: '/api/v1/recommendations/dishes',
      headers: { ...headers, cookie }, payload: JSON.stringify({ conditions, offset }) });
    expect(response.statusCode).toBe(200);
    const page = response.json().data as Page;
    total = page.total;
    items.push(...page.items);
  }
  expect(items).toHaveLength(total);
  return items;
}

test('registered accounts isolate candidates, records and home ranking across sessions', async () => {
  const credentials = { username: 'demo_account', password: 'demo-password' };
  const authenticate = (action: 'register' | 'login', payload = credentials) =>
    app.inject({ method: 'POST', url: `/api/v1/auth/${action}`, headers, payload });
  const response = await authenticate('register');
  expect(response.statusCode).toBe(201);
  const account = response.json().data;
  expect(account).toEqual({ id: expect.any(String), username: credentials.username });
  const cookie = `wte_session=${response.cookies[0]!.value}`;
  expect((await authenticate('register', { ...credentials, username: 'DEMO_ACCOUNT' })).statusCode).toBe(409);
  expect((await authenticate('login', { ...credentials, password: 'different-password' })).statusCode).toBe(401);

  const saved = await settings(cookie, { preferences: { tasteWeights: { 香辣: 100 } }, consents: { taste: true } });
  const dish = await db.prisma.dish.findFirstOrThrow({ where: { listings: { some: { availability: 'AVAILABLE' } } } });
  const add = await app.inject({ method: 'PUT', url: `/api/v1/candidates/${dish.id}`, headers: { ...headers, cookie }, payload: {} });
  expect(add.statusCode).toBe(200);
  const selection = await app.inject({ method: 'POST', url: '/api/v1/selections', headers: { ...headers, cookie },
    payload: { requestId: randomUUID(), shopId: dish.shopId, dishIds: [dish.id] } });
  expect(selection.statusCode).toBe(201);

  async function getData(path: string, token?: string) {
    const response = await app.inject({ url: `/api/v1/${path}`, headers: token ? { cookie: token } : {} });
    expect(response.statusCode).toBe(200);
    return response.json().data;
  }
  const ranking = await getData('discovery', cookie);
  const publicRanking = await getData('discovery');
  expect(ranking.items.map((row: { shop: ShopDTO }) => row.shop.id))
    .not.toEqual(publicRanking.items.map((row: { shop: ShopDTO }) => row.shop.id));
  const other = await authenticate('register', { ...credentials, username: 'other_account' });
  const otherCookie = `wte_session=${other.cookies[0]!.value}`;
  expect((await settings(otherCookie)).preferences.tasteWeights).toEqual({});
  expect((await getData('candidates', otherCookie)).items).toEqual([]);
  expect((await getData('records', otherCookie)).items).toEqual([]);
  expect(await getData('discovery', otherCookie)).toEqual(publicRanking);

  const logout = await app.inject({ method: 'DELETE', url: '/api/v1/auth/session', headers: { origin: headers.origin, cookie } });
  expect(logout.statusCode).toBe(204);
  expect((await app.inject({ url: '/api/v1/me/settings', headers: { cookie } })).statusCode).toBe(401);
  const login = await authenticate('login');
  expect(login.statusCode).toBe(200);
  expect(login.json().data).toEqual(account);
  const newCookie = `wte_session=${login.cookies[0]!.value}`;
  expect(await settings(newCookie)).toEqual(saved);
  expect((await getData('candidates', newCookie)).items.map((item: { dishId: string }) => item.dishId)).toEqual([dish.id]);
  expect((await getData('records', newCookie)).items.map((item: { id: string }) => item.id)).toEqual([selection.json().data.id]);
  expect(await getData('discovery', newCookie)).toEqual(ranking);
});

test('home quality feed interleaves authorized tastes and restores the public ranking on revocation', async () => {
  async function browse(cookie?: string, query = '') {
    const response = await app.inject({ url: `/api/v1/discovery?${query}`, headers: cookie ? { cookie } : {} });
    expect(response.statusCode).toBe(200);
    return response.json().data.items as { shop: ShopDTO; dishes: DishDTO[] }[];
  }
  const cookie = await session();
  const baseline = await browse();
  await settings(cookie, { preferences: { tasteWeights: { 香辣: 100 } }, consents: { taste: true } });
  const ranking = await browse(cookie);
  const hasSpicy = (row: typeof ranking[number]) => row.dishes.some(dish => dish.tasteTags?.includes('香辣'));
  expect(ranking.slice(0, 6).some(hasSpicy)).toBe(true);
  expect(ranking.slice(0, 6).some(row => !hasSpicy(row))).toBe(true);
  expect(ranking.map(row => row.shop.id)).not.toEqual(baseline.map(row => row.shop.id));
  expect(ranking.map(row => row.shop.id).sort()).toEqual(baseline.map(row => row.shop.id).sort());
  const seeded = await browse(cookie, 'refreshSeed=40000000');
  const firstPage = await browse(cookie, 'refreshSeed=40000000&pageSize=4');
  const secondPage = await browse(cookie, 'refreshSeed=40000000&pageSize=4&page=2');
  expect([...firstPage, ...secondPage]).toEqual(seeded.slice(0, 8));
  expect(await browse(cookie, 'sort=RATING')).toEqual(await browse(undefined, 'sort=RATING'));
  expect(await browse(cookie, 'category=%E5%A5%B6%E8%8C%B6%E5%92%96%E5%95%A1')).toEqual(await browse(undefined, 'category=%E5%A5%B6%E8%8C%B6%E5%92%96%E5%95%A1'));
  await settings(cookie, { consents: { taste: false } });
  expect(await browse(cookie)).toEqual(baseline);
});

// With identical shop quality and no history, a full-strength explicit tag match
// outranks other dishes (and inversely at zero). Cross-shop round robin is separate.
function expectTasteOrder(items: Page['items'], taste: string, preferred: boolean) {
  const shops = new Map<string, boolean[]>();
  for (const item of items) {
    const id = item.dish.shopId;
    const matches = shops.get(id) ?? [];
    matches.push(item.dish.tasteTags?.includes(taste) ?? false);
    shops.set(id, matches);
  }
  expect(items.map(item => item.dish.id).sort()).toEqual(expectedIds);
  const firstRound = [...shops.values()].map(matches => matches[0]!);
  expect(firstRound[0]).toBe(preferred);
  expect(new Set([...shops.values()].flat())).toEqual(new Set([true, false]));
  // In this fixture the taste bonus exceeds the entire quality range.
  for (const matches of [firstRound, ...shops.values()]) {
    const boundary = matches.indexOf(!preferred);
    if (boundary >= 0) expect(matches.slice(boundary)).not.toContain(preferred);
  }
}

test.each(['清淡', '香辣', '酸辣', '重口', '健康', '甜口'])('unlimited requests inherit authorized saved taste %s as a ranking preference', async (taste) => {
  const cookie = await session();
  await settings(cookie, { preferences: { tasteWeights: { [taste]: 100 } }, consents: { taste: true } });
  expectTasteOrder(await allDishes(cookie), taste, true);
});

test.each(['香辣', '甜口', '清淡'])('unlimited requests demote authorized saved taste %s without excluding it', async (taste) => {
  const cookie = await session();
  await settings(cookie, { preferences: { tasteWeights: { [taste]: 0 } }, consents: { taste: true } });
  expectTasteOrder(await allDishes(cookie), taste, false);
});

test.each(['香菜', '葱蒜', '辣椒', '海鲜', '牛羊肉', '乳制品', '鸡蛋', '花生'])('request avoid tag %s excludes matching dishes across all batches', async (avoid) => {
  const cookie = await session();
  const items = await allDishes(cookie, { avoidTags: [avoid] });
  expect(items.length).toBeGreaterThan(0);
  expect(items.length).toBeLessThan(dishes.length);
  expect(items.every((item) => item.dish.allergenTags !== null && !item.dish.allergenTags.includes(avoid))).toBe(true);
});

test('temporary tastes filter only this request and never rewrite saved preferences', async () => {
  const cookie = await session();
  await settings(cookie, { preferences: { tasteWeights: { 香辣: 100 } }, consents: { taste: true } });
  const before = await settings(cookie);
  const items = await allDishes(cookie, { tasteTags: ['清淡'] });
  expect(items.length).toBeGreaterThan(0);
  expect(items.every((item) => item.dish.tasteTags?.includes('清淡'))).toBe(true);
  expect(await settings(cookie)).toEqual(before);
  expect((await allDishes(cookie))[0]!.dish.tasteTags).toContain('香辣');
});

test('disabling consent stops saved tastes without deleting them or affecting another user', async () => {
  const cookie = await session();
  const other = await session();
  const baseline = await allDishes(cookie);
  await settings(cookie, { preferences: { tasteWeights: { 清淡: 100 } }, consents: { taste: true } });
  const personalized = await allDishes(cookie);
  expect(personalized.map(item => item.dish.id).sort()).toEqual(expectedIds);
  expect(personalized[0]!.dish.tasteTags).toContain('清淡');
  expect((await allDishes(other)).map((item) => item.dish.id)).toEqual(baseline.map((item) => item.dish.id));
  await settings(cookie, { consents: { taste: false } });
  expect((await allDishes(cookie)).map((item) => item.dish.id)).toEqual(baseline.map((item) => item.dish.id));
  expect((await settings(cookie)).preferences).toEqual({ tasteWeights: { 清淡: 100 } });
  const explicit = await allDishes(cookie, { tasteTags: ['香辣'], avoidTags: ['海鲜'] });
  expect(explicit.length).toBeGreaterThan(0);
  expect(explicit.every((item) => item.dish.tasteTags?.includes('香辣') && !item.dish.allergenTags?.includes('海鲜'))).toBe(true);
});

test('every fictional recipe has explicit labels and each spicy recipe declares chili', () => {
  expect(dishes.length).toBeGreaterThan(0);
  expect(new Set(expectedIds).size).toBe(dishes.length);
  for (const dish of dishes) {
    expect(Array.isArray(dish.tasteTags)).toBe(true);
    expect(new Set(dish.tasteTags).size).toBe(dish.tasteTags.length);
    expect(Array.isArray(dish.allergenTags)).toBe(true);
    expect(new Set(dish.allergenTags).size).toBe(dish.allergenTags.length);
    if (dish.tasteTags.includes('香辣') || dish.tasteTags.includes('酸辣')) expect(dish.allergenTags).toContain('辣椒');
  }
});

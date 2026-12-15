import { afterAll, beforeAll, expect, test } from 'vitest';
import { buildApp } from '../app.js';
import { createTestDatabase } from '../testing/database.js';
import type { RecommendationDish } from '../modules/recommendation/recommendation.types.js';
import { demoShops } from './catalog.js';
import { demoId, seedDemo } from './seed.js';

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

test.each(['清淡', '香辣', '酸辣', '重口', '健康', '甜口'])('unlimited requests inherit authorized saved taste %s as a ranking preference', async (taste) => {
  const cookie = await session();
  await settings(cookie, { preferences: { tasteTags: [taste] }, consents: { taste: true } });
  const items = await allDishes(cookie); // No tasteTags field: the frontend's fixed “不限” request.
  expect(items).toHaveLength(39); // Preferences change order, not eligibility.
  expect(items[0]!.dish.tasteTags).toContain(taste);
  const firstNonmatching = items.findIndex((item) => !item.dish.tasteTags?.includes(taste));
  expect(firstNonmatching).toBeGreaterThan(0);
  expect(items.slice(firstNonmatching).some((item) => item.dish.tasteTags?.includes(taste))).toBe(false);
});

test.each(['香辣', '甜口', '清淡'])('unlimited requests move authorized saved less-taste %s to the end without excluding it', async (taste) => {
  const cookie = await session();
  await settings(cookie, { preferences: { lessTasteTags: [taste] }, consents: { taste: true } });
  const items = await allDishes(cookie);
  expect(items).toHaveLength(39);
  const firstMatching = items.findIndex((item) => item.dish.tasteTags?.includes(taste));
  expect(firstMatching).toBeGreaterThan(0);
  expect(items.slice(firstMatching).every((item) => item.dish.tasteTags?.includes(taste))).toBe(true);
});

test.each(['香菜', '葱蒜', '辣椒', '海鲜', '牛羊肉', '乳制品', '鸡蛋', '花生'])('authorized saved avoid tag %s excludes matching dishes across all batches', async (avoid) => {
  const cookie = await session();
  await settings(cookie, { preferences: { avoidTags: [avoid] }, consents: { taste: true } });
  const items = await allDishes(cookie);
  expect(items.length).toBeGreaterThan(0);
  expect(items.length).toBeLessThan(39);
  expect(items.every((item) => item.dish.allergenTags !== null && !item.dish.allergenTags.includes(avoid))).toBe(true);
});

test('temporary tastes and empty request avoid tags cannot override saved exclusions or rewrite saved preferences', async () => {
  const cookie = await session();
  await settings(cookie, { preferences: { tasteTags: ['香辣'], avoidTags: ['辣椒'] }, consents: { taste: true } });
  const before = await settings(cookie);
  const items = await allDishes(cookie, { tasteTags: ['清淡'], avoidTags: [] });
  expect(items.length).toBeGreaterThan(0);
  expect(items.every((item) => item.dish.tasteTags?.includes('清淡') && !item.dish.allergenTags?.includes('辣椒'))).toBe(true);
  expect(await settings(cookie)).toEqual(before);
  expect(await allDishes(cookie, { tasteTags: ['香辣'] })).toEqual([]);
});

test('disabling consent stops saved tastes and exclusions without deleting them or affecting another user', async () => {
  const cookie = await session();
  const other = await session();
  const baseline = await allDishes(cookie);
  await settings(cookie, { preferences: { tasteTags: ['清淡'], avoidTags: ['乳制品'] }, consents: { taste: true } });
  const personalized = await allDishes(cookie);
  expect(personalized[0]!.dish.tasteTags).toContain('清淡');
  expect(personalized.some((item) => item.dish.id === demoId('dish:coffee-1'))).toBe(false);
  expect((await allDishes(other)).map((item) => item.dish.id)).toEqual(baseline.map((item) => item.dish.id));
  await settings(cookie, { consents: { taste: false } });
  expect((await allDishes(cookie)).map((item) => item.dish.id)).toEqual(baseline.map((item) => item.dish.id));
  expect((await settings(cookie)).preferences).toEqual({ tasteTags: ['清淡'], lessTasteTags: [], avoidTags: ['乳制品'] });
  const explicit = await allDishes(cookie, { tasteTags: ['香辣'], avoidTags: ['海鲜'] });
  expect(explicit.length).toBeGreaterThan(0);
  expect(explicit.every((item) => item.dish.tasteTags?.includes('香辣') && !item.dish.allergenTags?.includes('海鲜'))).toBe(true);
});

test('every fictional recipe has explicit labels and each spicy recipe declares chili', () => {
  const dishes = demoShops.flatMap((shop) => shop.dishes);
  expect(dishes).toHaveLength(39);
  for (const dish of dishes) {
    expect(dish.tasteTags.length).toBeGreaterThan(0);
    expect(new Set(dish.tasteTags).size).toBe(dish.tasteTags.length);
    expect(Array.isArray(dish.allergenTags)).toBe(true);
    expect(new Set(dish.allergenTags).size).toBe(dish.allergenTags.length);
    if (dish.tasteTags.includes('香辣') || dish.tasteTags.includes('酸辣')) expect(dish.allergenTags).toContain('辣椒');
  }
});

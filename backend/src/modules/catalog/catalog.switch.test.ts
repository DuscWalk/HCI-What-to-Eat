import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, test, vi } from 'vitest';
import { buildApp } from '../../app.js';
import { createTestDatabase } from '../../testing/database.js';
import { CandidatesService, createCandidateCatalog } from '../candidates/index.js';
import { patchUserSettings } from '../profile/profile.service.js';
import { writeSelection } from '../records/records.service.js';
import { runPending, scan } from '../semantics/jobs.js';

const importer = fileURLToPath(new URL('../../../../scripts/import-meituan-catalog.py', import.meta.url));
const now = new Date('2026-12-24T10:00:00Z');

test('switches a populated menu atomically without losing records, groups or authorized preference evidence', async () => {
  const database = await createTestDatabase();
  const db = database.prisma;
  const app = buildApp({ prisma: db, now: () => now });
  const run = (...args: string[]) => promisify(execFile)(process.platform === 'win32' ? 'python' : 'python3',
    [importer, join(database.directory, 'test.db'), ...args]);
  try {
    const origin = 'http://localhost:5173';
    const session = await app.inject({ method: 'POST', url: '/api/v1/session', headers: { origin }, payload: {} });
    const headers = { origin, cookie: `wte_session=${session.cookies[0]!.value}` };
    const get = (path: string) => app.inject({ url: '/api/v1/' + path, headers });
    const userId = (await db.user.findFirstOrThrow()).id;
    await patchUserSettings(db, userId, { consents: { history: true, taste: true },
      preferences: { tasteWeights: { 旧菜单限定: 65 } } }, { now });
    const { id: shopId } = await db.shop.create({ data: { name: '旧店' } });
    const { id: dishId } = await db.dish.create({ data: { shopId, name: '旧菜单限定炒饭', tasteTagsJson: '["家常"]' } });
    const { id: shopListingId } = await db.shopListing.create({ data: { shopId, platformCode: 'MEITUAN', availability: 'AVAILABLE' } });
    const groups = new CandidatesService(db, createCandidateCatalog(), { now: () => now });
    const group = await groups.createGroup(userId, '工作午餐');
    await groups.add(userId, dishId, group.id);
    await groups.update(userId, dishId, { quantity: 3 }, group.id);
    await groups.chooseGroupShopListing(userId, group.id, shopId, shopListingId);
    const input = { requestId: randomUUID(), shopId, shopListingId, dishIds: [dishId] };
    const select = (requestId: string) => db.$transaction(tx => writeSelection(tx, userId, { ...input, requestId }, now));
    const first = await select(input.requestId);
    await scan(db, now, 'test');
    expect((await get('discovery')).json().data.total).toBe(1);

    await expect(run()).rejects.toThrow(/not empty/);
    // Force a failure in the last table, after both the archive and the candidate update.
    await db.$executeRaw`CREATE TRIGGER reject_import BEFORE INSERT ON dish_listings
      BEGIN SELECT RAISE(ABORT, 'reject_import'); END`;
    await expect(run('--archive-current')).rejects.toThrow(/reject_import/);
    expect(await db.shop.count()).toBe(1);
    expect((await groups.list(userId)).total).toBe(1);
    await db.$executeRaw`DROP TRIGGER reject_import`;

    await run('--archive-current');
    await expect(run('--archive-current')).rejects.toThrow(/already contains snapshot IDs/);
    expect(await db.$queryRaw`PRAGMA foreign_key_check`).toEqual([]);
    expect((await get('shops')).json().data.total).toBe(22);
    expect((await get('dishes')).json().data.total).toBe(367);
    expect((await get('discovery')).json().data.total).toBe(22);
    expect(await db.dish.count({ where: { shop: { archived: false }, tasteTagsJson: null } })).toBe(0);
    const activeDishes = await db.dish.findMany({ where: { shop: { archived: false } } });
    for (const dish of activeDishes) {
      expect(JSON.parse(dish.tasteTagsJson!)).toEqual([expect.stringMatching(/^(家常|清淡|香辣|酸辣|甜口)$/)]);
      expect(JSON.parse(dish.allergenTagsJson!)).toBeInstanceOf(Array);
    }
    expect(activeDishes.find(d => d.name === '卤方干')?.randomEligible).toBe(false);
    expect(activeDishes.find(d => d.name === '经典泰奶')?.allergenTagsJson).toBe('["乳制品"]');
    const kfc = (await get('discovery?view=compact&q=' + encodeURIComponent('肯德基'))).json().data.items[0];
    expect(kfc.dishes).toHaveLength(28);
    expect(kfc.dishes).toContainEqual(expect.objectContaining({
      name: '招牌汉堡4件套', salesLowerBound: true,
      offers: [expect.objectContaining({ salesCount: 200, availability: 'AVAILABLE', price: expect.objectContaining({ components: expect.objectContaining({ dishCents: 3380, deliveryCents: 600 }) }) })],
    }));
    const pizza = (await get('discovery?view=compact&q=' + encodeURIComponent('必胜客'))).json().data;
    expect(pizza.total).toBe(1);
    const pizzaMenu = pizza.items[0].dishes;
    expect(pizzaMenu).toHaveLength(16);
    for (const dish of pizzaMenu) {
      expect(dish.tasteTags).toHaveLength(1);
      expect(dish.offers[0].salesCount).toEqual(expect.any(Number));
    }
    expect(pizzaMenu).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: '椰椰奶香玉米条', salesLowerBound: true }),
      expect.objectContaining({ name: '香草凤尾虾[3只装]', salesLowerBound: true }),
    ]));
    expect(pizza.items[0].shop).toMatchObject({
      name: '必胜客（环亚凯瑟琳店）', category: '汉堡披萨', distanceMeters: 1300,
      platformListings: [{ id: '236bdb3a-203d-4c62-901b-6ca53d21b66e', ratingTenths: 47, etaMinutes: 35, deliveryFeeCents: 0, negativeReviewRatePermille: 0, snapshotDate: '2026-12-26' }],
    });
    expect((await get('dishes?shopId=' + pizza.items[0].shop.id)).json().data.total).toBe(16);
    expect((await get('shops/' + shopId)).statusCode).toBe(404);
    expect((await get('dishes/' + dishId)).statusCode).toBe(404);
    expect((await get('dishes?shopId=' + shopId)).json().data.total).toBe(0);
    expect(await db.candidate.findFirst()).toMatchObject({ groupId: group.id, dishId, quantity: 3, status: 'EXPIRED' });
    expect(await db.candidateGroupShop.count()).toBe(1);
    expect((await groups.listGroups(userId)).items).toMatchObject([{ id: group.id, name: '工作午餐', shops: [] }]);
    expect((await groups.list(userId, { status: 'EXPIRED' })).total).toBe(0);
    expect(await groups.random(userId)).toEqual({ item: null });
    await expect(groups.add(userId, dishId, group.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await get('records')).json().data.items).toMatchObject([first.record]);
    expect(await select(input.requestId)).toEqual({ ...first, created: false });
    await expect(select(randomUUID())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const profile = (await get('me/settings')).json().data;
    expect(profile.derived).toMatchObject({ historyRecordCount: 1, sources: { 家常: ['旧菜单限定炒饭'] }, unmatched: ['旧菜单限定'] });
    await patchUserSettings(db, userId, { consents: { history: false } }, { now });
    expect((await get('me/settings')).json().data.derived.historyRecordCount).toBe(0);

    // A queued job for a retired dish must not spend model budget.
    const menu = vi.fn();
    expect(await runPending(db, now, { version: 'test', dailyLimit: 1, menu })).toMatchObject({ claimed: 1, dishes: 0, failed: 0 });
    expect(menu).not.toHaveBeenCalled();
    expect((await scan(db, now, 'test', true)).dishes).toBe(367);
  } finally {
    await app.close();
    await database.close();
  }
}, 30_000);

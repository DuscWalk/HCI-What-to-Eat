import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildApp } from '../app.js';
import { seedDemo, demoId } from '../demo/seed.js';
import { hashSessionToken } from '../common/auth.js';
import { loadRecommendationHistory } from '../modules/records/records.service.js';
import { createTestDatabase } from './database.js';

// Runs against a real listening server and disposable database, never the developer's database.
const database = await createTestDatabase();
const db = database.prisma;
let historyLoads = 0;
const app = buildApp({ prisma: db, loadRecommendationHistory: async input => {
  historyLoads++;
  return loadRecommendationHistory(input);
} });
const results: { name: string; passed: boolean; error?: string }[] = [];
const shopId = demoId('shop:rice'), otherShopId = demoId('shop:noodles');
const dishIds = [1, 2, 3].map(n => demoId(`dish:rice-${n}`));
const listingId = demoId('shop-listing:rice:MEITUAN');
const origin = 'http://localhost:5173';
let base: string;

type Session = { cookie: string; userId: string; expiresAt: string };
async function call(method: string, path: string, body?: unknown, session?: Session, expected = 200, requestOrigin: string | null = origin) {
  const headers: Record<string, string> = {};
  if (requestOrigin !== null) headers.origin = requestOrigin;
  if (session) headers.cookie = session.cookie;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${base}/api/v1${path}`, { method, headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15_000) });
  const payload = response.status === 204 ? null : await response.json();
  assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(payload)}`);
  return { data: payload?.data, error: payload?.error, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
async function session(): Promise<Session> {
  const response = await call('POST', '/session', {});
  const cookie = response.cookie;
  assert.ok(cookie); assert.ok(cookie.startsWith('wte_session='));
  const token = cookie.slice('wte_session='.length);
  const stored = await db.session.findUniqueOrThrow({ where: { tokenHash: hashSessionToken(token) } });
  return { cookie, userId: stored.userId, expiresAt: response.data.expiresAt };
}
async function check(name: string, run: () => Promise<void>) {
  try { await run(); results.push({ name, passed: true }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, passed: false, error: error instanceof Error ? error.message : String(error) }); console.error(`FAIL ${name}: ${results.at(-1)!.error}`); }
}

try {
  await seedDemo(db);
  base = await app.listen({ port: 0, host: '127.0.0.1' });
  const user = await session();
  let first: any, second: any;
  const selection = { requestId: randomUUID(), shopId, dishIds: dishIds.slice(0, 2) };
  const secondSelection = { requestId: randomUUID(), shopId, dishIds: [dishIds[2]], shopListingId: listingId };

  await check('01 会话、空历史、身份复用及 Origin', async () => {
    assert.equal((await call('POST', '/session', {}, user)).data.expiresAt, user.expiresAt);
    assert.deepEqual((await call('GET', '/records/shops', undefined, user)).data.items, []);
    assert.equal((await call('GET', '/records', undefined, undefined, 401)).error.code, 'SESSION_REQUIRED');
    assert.equal((await call('POST', '/session', {}, undefined, 403, null)).error.code, 'ORIGIN_FORBIDDEN');
    await call('POST', '/session', {}, undefined, 403, 'https://untrusted.invalid');
  });
  await check('02 搜索及预算/时效由同一平台报价满足', async () => {
    const found = (await call('GET', `/discovery?q=${encodeURIComponent('小满食堂')}`)).data;
    assert.equal(found.total, 1); assert.equal(found.items[0].shop.id, shopId);
    const recommendations = (await call('POST', '/recommendations/dishes', { conditions: { maxPriceCents: 2500, maxEtaMinutes: 30, tasteTags: ['清淡'] } }, user)).data;
    assert.ok(recommendations.items.length > 0);
    for (const item of recommendations.items) {
      assert.ok(item.dish.tasteTags.includes('清淡'));
      assert.ok(item.matchingOfferIds.length > 0);
      for (const id of item.matchingOfferIds) {
        const offer = item.dish.offers.find((o: any) => o.id === id);
        assert.equal(offer.availability, 'AVAILABLE'); assert.ok(offer.price.totalCents <= 2500); assert.ok(offer.etaMinutes <= 30);
      }
    }
    assert.equal((await call('POST', '/recommendations/dishes', { conditions: { maxPriceCents: 0 } }, user)).data.total, 0);
  });
  await check('03 候选去重、重查持久化及跨店菜品', async () => {
    const added = await call('PUT', `/candidates/${dishIds[0]}`, {}, user);
    assert.deepEqual((await call('PUT', `/candidates/${dishIds[0]}`, {}, user)).data, added.data);
    await call('PUT', `/candidates/${dishIds[1]}`, {}, user);
    await call('PUT', `/candidates/${demoId('dish:noodles-1')}`, {}, user);
    assert.equal((await call('GET', '/candidates', undefined, user)).data.total, 3);
  });
  await check('04 随机仅建议，不修改候选或生成记录', async () => {
    const before = (await call('GET', '/candidates', undefined, user)).data;
    for (let i = 0; i < 5; i++) {
      const item = (await call('GET', '/candidates/random', undefined, user)).data.item;
      assert.ok(before.items.some((candidate: any) => candidate.dishId === item.id));
    }
    assert.deepEqual((await call('GET', '/candidates', undefined, user)).data, before);
    assert.equal((await call('GET', '/records', undefined, user)).data.total, 0);
  });
  await check('05 同店多菜只写一次，乱序重试200、改菜409', async () => {
    first = (await call('POST', '/selections', selection, user, 201)).data;
    assert.equal(first.dishes.length, 2); assert.equal(first.kind, 'SELECTED'); assert.equal(first.platformCode, null);
    assert.equal('userId' in first, false); assert.equal('deletedAt' in first, false);
    assert.deepEqual((await call('POST', '/selections', { ...selection, dishIds: [...selection.dishIds].reverse() }, user)).data, first);
    assert.equal((await call('POST', '/selections', { ...selection, dishIds: [dishIds[2]] }, user, 409)).error.code, 'REQUEST_ID_REUSED');
    assert.equal((await call('GET', '/records', undefined, user)).data.total, 1);
    assert.equal((await call('GET', '/candidates', undefined, user)).data.total, 3);
  });
  await check('06 同店不同次、不同平台聚合为同一家店', async () => {
    second = (await call('POST', '/selections', secondSelection, user, 201)).data;
    assert.equal(second.platformCode, 'MEITUAN'); assert.equal(second.dishes.length, 1);
    const shops = (await call('GET', '/records/shops', undefined, user)).data;
    assert.equal(shops.total, 1); assert.equal(shops.items[0].counts.selected, 2);
  });
  await check('07 修改/清除原因、关闭推荐仍保留展示计数', async () => {
    await call('PATCH', `/records/${first.id}`, { reason: '赶时间', useForRecommendation: false }, user);
    const records = (await call('GET', '/records', undefined, user)).data.items;
    assert.equal(records.find((r: any) => r.id === first.id).reason, '赶时间');
    assert.equal(records.find((r: any) => r.id === first.id).useForRecommendation, false);
    assert.equal(records.find((r: any) => r.id === second.id).reason, null);
    assert.equal((await call('GET', '/records/shops', undefined, user)).data.items[0].counts.selected, 2);
    assert.equal((await call('PATCH', `/records/${first.id}`, { reason: null }, user)).data.reason, null);
  });
  await check('08 整次删除、其他次保留、重复删204、旧确认410', async () => {
    await call('DELETE', `/records/${first.id}`, undefined, user, 204);
    await call('DELETE', `/records/${first.id}`, undefined, user, 204);
    const remaining = (await call('GET', '/records', undefined, user)).data;
    assert.equal(remaining.total, 1); assert.equal(remaining.items[0].id, second.id); assert.equal(remaining.items[0].dishes.length, 1);
    assert.equal((await call('GET', '/records/shops', undefined, user)).data.items[0].counts.selected, 1);
    assert.equal((await call('POST', '/selections', selection, user, 410)).error.code, 'RECORD_DELETED');
    await call('PATCH', `/records/${first.id}`, { reason: '不能复活' }, user, 404);
    assert.equal((await call('GET', '/candidates', undefined, user)).data.total, 3);
  });
  await check('09 降低上限不删旧候选，禁止增量但允许满额替换', async () => {
    await call('PATCH', '/me/settings', { settings: { candidateLimit: 2, showRandom: false } }, user);
    assert.equal((await call('GET', '/candidates', undefined, user)).data.total, 3);
    assert.equal((await call('PUT', `/candidates/${dishIds[2]}`, {}, user, 409)).error.code, 'CANDIDATE_LIMIT_REACHED');
    await call('POST', '/candidates/replace', { fromDishId: dishIds[0], toDishId: dishIds[2] }, user);
    const after = (await call('GET', '/candidates', undefined, user)).data;
    assert.equal(after.total, 3); assert.ok(after.items.some((c: any) => c.dishId === dishIds[2]));
    assert.equal((await call('GET', '/me/settings', undefined, user)).data.settings.showRandom, false);
  });
  await check('10 平台下架保留候选选择，成功确认仍能原样重试', async () => {
    const offerId = demoId('dish-listing:rice-2:MEITUAN');
    await call('PATCH', `/candidates/${dishIds[1]}`, { chosenListingId: offerId }, user);
    await db.shopListing.update({ where: { id: listingId }, data: { availability: 'UNAVAILABLE' } });
    try {
      const row = (await call('GET', '/candidates', undefined, user)).data.items.find((c: any) => c.dishId === dishIds[1]);
      assert.equal(row.chosenListingId, offerId); assert.equal(row.chosenListingState, 'UNAVAILABLE');
      assert.equal((await call('PATCH', `/candidates/${dishIds[1]}`, { chosenListingId: offerId }, user, 409)).error.code, 'OFFER_NOT_SELECTABLE');
      assert.deepEqual((await call('POST', '/selections', secondSelection, user)).data, second);
    } finally { await db.shopListing.update({ where: { id: listingId }, data: { availability: 'AVAILABLE' } }); }
  });
  await check('11 两个真实 Cookie 会话隔离读写和设置', async () => {
    const stranger = await session();
    assert.equal((await call('GET', '/records', undefined, stranger)).data.total, 0);
    assert.equal((await call('GET', '/candidates', undefined, stranger)).data.total, 0);
    assert.equal((await call('GET', '/me/settings', undefined, stranger)).data.settings.showRandom, true);
    await call('PATCH', `/records/${second.id}`, { reason: '越权' }, stranger, 404);
    await call('DELETE', `/records/${second.id}`, undefined, stranger, 404);
    assert.equal((await call('GET', '/candidates/random', undefined, stranger)).data.item, null);
  });
  await check('12 非法菜品/跨店/重复/空选择/身份覆盖均拒绝', async () => {
    for (const payload of [
      { ...selection, requestId: randomUUID(), dishIds: [] },
      { ...selection, requestId: randomUUID(), dishIds: [dishIds[0], dishIds[0]] },
      { ...selection, requestId: randomUUID(), dishIds: [demoId('dish:noodles-1')] },
      { ...selection, requestId: randomUUID(), userId: randomUUID() },
    ]) await call('POST', '/selections', payload, user, 400);
    await call('GET', '/records?userId=forged', undefined, user, 400);
    await call('GET', '/records?page=1e2', undefined, user, 400);
    await call('PATCH', `/records/${second.id}`, { useForRecommendation: 'false' }, user, 400);
  });
  await check('13 推荐按记忆次数计数，尊重单条禁用、软删和总授权', async () => {
    const historyUser = await session();
    const before = historyLoads;
    await call('POST', '/recommendations', {}, historyUser); assert.equal(historyLoads, before);
    await call('PATCH', '/me/settings', { consents: { history: true } }, historyUser);
    const makeHistory = async () => {
      const row = await db.record.create({ data: { userId: historyUser.userId, requestId: randomUUID(), shopId,
        kind: 'PREVIOUSLY_ORDERED', source: 'MOCK_HISTORY', occurredAt: new Date(), shopNameSnapshot: '小满食堂' } });
      await db.recordDish.createMany({ data: dishIds.slice(0, 2).map(dishId => ({ recordId: row.id, dishId: dishId!, shopId, dishNameSnapshot: '测试历史菜品' })) });
      return row.id;
    };
    const category = async () => (await call('POST', '/recommendations', {}, historyUser)).data.items.find((item: any) => item.shop.id === shopId)?.category;
    const firstHistory = await makeHistory();
    assert.ok(!['FAMILIAR', 'FAMILIAR_SHOP_NEW_DISH'].includes(await category()));
    const secondHistory = await makeHistory();
    assert.equal(await category(), 'FAMILIAR_SHOP_NEW_DISH');
    await call('PATCH', `/records/${firstHistory}`, { useForRecommendation: false }, historyUser);
    assert.ok(!['FAMILIAR', 'FAMILIAR_SHOP_NEW_DISH'].includes(await category()));
    await call('PATCH', `/records/${firstHistory}`, { useForRecommendation: true }, historyUser);
    assert.equal(await category(), 'FAMILIAR_SHOP_NEW_DISH');
    await call('DELETE', `/records/${secondHistory}`, undefined, historyUser, 204);
    assert.ok(!['FAMILIAR', 'FAMILIAR_SHOP_NEW_DISH'].includes(await category()));
    await call('PATCH', '/me/settings', { consents: { history: false } }, historyUser);
    const count = historyLoads; await category(); assert.equal(historyLoads, count);
  });
  await check('14 类型筛店不截断其他类型计数，明细/店铺分页正确', async () => {
    await db.record.create({ data: { userId: user.userId, requestId: randomUUID(), shopId, kind: 'CANDIDATE_NOT_SELECTED', source: 'USER_ACTION', occurredAt: new Date(), shopNameSnapshot: '小满食堂' } });
    await db.record.create({ data: { userId: user.userId, requestId: randomUUID(), shopId: otherShopId, kind: 'CANDIDATE_NOT_SELECTED', source: 'USER_ACTION', occurredAt: new Date(), shopNameSnapshot: '一碗好面' } });
    const filtered = (await call('GET', '/records/shops?kind=SELECTED&pageSize=1', undefined, user)).data;
    assert.equal(filtered.total, 1); assert.equal(filtered.items[0].counts.candidateNotSelected, 1); assert.equal(filtered.items[0].counts.selected, 1);
    const p1 = (await call('GET', '/records/shops?pageSize=1&page=1', undefined, user)).data;
    const p2 = (await call('GET', '/records/shops?pageSize=1&page=2', undefined, user)).data;
    assert.equal(p1.total, 2); assert.notEqual(p1.items[0].shopId, p2.items[0].shopId);
    assert.equal((await call('GET', '/records?pageSize=1', undefined, user)).data.total, 3);
  });
  await check('15 数据库中途失败无半条记录，原请求可安全重试', async () => {
    const isolated = await session();
    const payload = { ...selection, requestId: randomUUID() };
    await db.$executeRawUnsafe(`CREATE TRIGGER acceptance_fail_child BEFORE INSERT ON record_dishes WHEN NEW.dish_id='${dishIds[1]}' BEGIN SELECT RAISE(ABORT, 'acceptance failure'); END`);
    try {
      await call('POST', '/selections', payload, isolated, 500);
      assert.equal(await db.record.count({ where: { userId: isolated.userId } }), 0);
    } finally { await db.$executeRawUnsafe('DROP TRIGGER acceptance_fail_child'); }
    await call('POST', '/selections', payload, isolated, 201);
  });
  await check('16 两个并发 HTTP 确认只生成一次记忆', async () => {
    const isolated = await session(); const payload = { ...selection, requestId: randomUUID() };
    // Either response can win; both must return the same record.
    const send = async () => {
      const response = await fetch(`${base}/api/v1/selections`, { method: 'POST', headers: { origin, cookie: isolated.cookie, 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(15_000) });
      return { status: response.status, body: await response.json() };
    };
    const [a, b] = await Promise.all([send(), send()]);
    assert.deepEqual([a.status, b.status].sort(), [200, 201]); assert.deepEqual(a.body.data, b.body.data);
    assert.equal(await db.record.count({ where: { userId: isolated.userId } }), 1);
  });
  await check('17 未配置能力如实禁用；恢复只撤销用户自己的移除', async () => {
    const candidates = (await call('GET', '/candidates', undefined, user)).data;
    assert.equal(candidates.capabilities.retentionConfigured, false); assert.equal(candidates.capabilities.restoreConfigured, true);
    assert.equal((await call('POST', `/candidates/${dishIds[0]}/restore`, {}, user, 409)).error.code, 'CANDIDATE_STATE_CONFLICT');
    assert.equal((await call('PATCH', '/me/settings', { settings: { candidateRetention: 24 } }, user, 409)).error.code, 'CANDIDATE_POLICY_PENDING');
  });
  await check('18 会话失效返回401，不偷偷创建新身份', async () => {
    const expired = await session(); const count = await db.user.count();
    await db.session.updateMany({ where: { userId: expired.userId }, data: { createdAt: new Date(Date.now() - 2000), expiresAt: new Date(Date.now() - 1000) } });
    await call('GET', '/records', undefined, expired, 401);
    assert.equal(await db.user.count(), count);
  });
} finally {
  await app.close();
  await database.close();
}

const summary = { generatedAt: new Date().toISOString(), transport: 'real HTTP + cookies + SQLite', passed: results.filter(r => r.passed).length, total: results.length, results };
const output = resolve('..', '.local');
await mkdir(output, { recursive: true });
await writeFile(resolve(output, 'acceptance-http.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (results.some(result => !result.passed)) process.exitCode = 1;

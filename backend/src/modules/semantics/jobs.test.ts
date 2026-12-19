import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDatabase } from '../../testing/database.js';
import { buildApp } from '../../app.js';
import { patchUserSettings } from '../profile/profile.service.js';
import { loadCatalog } from '../catalog/catalog.service.js';
import { writeSelection } from '../records/records.service.js';
import { runPending, scan } from './jobs.js';
import { createProvider, validateFeatures, type SemanticProvider } from './provider.js';
import { menuFields } from './evidence.js';

const now = new Date('2026-12-16T04:30:00Z');
const later = (ms: number) => new Date(now.getTime() + ms);
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof buildApp>;
let userId: string;
let headers: { origin: string; cookie: string };
const shopId = randomUUID();
const names = ['玛格丽特披萨', '芝士焗饭', '双层奶酪堡', '无芝士披萨'];
const menu = names.map(name => ({ id: randomUUID(), name, shopId, tasteTagsJson: '["家常"]' }));
const provider = (): SemanticProvider => ({ version: 'test', dailyLimit: 20, menu: vi.fn(async (items: ReturnType<typeof menuFields>[]) => items.map(item => [
  { name: '芝士', quote: item.name, evidence: 'explicit' as const },
])) });
async function settings() {
  const response = await app.inject({ url: '/api/v1/me/settings', headers });
  expect(response.statusCode).toBe(200);
  return response.json().data;
}
async function enable(taste: boolean, history: boolean, tasteWeights: Record<string, number> = {}) {
  await patchUserSettings(database.prisma, userId, { consents: { taste, history }, preferences: { tasteWeights } }, { now });
}
async function meal(i: number) {
  return database.prisma.$transaction(tx => writeSelection(tx, userId, { requestId: randomUUID(), shopId, dishIds: [menu[i]!.id] }, now));
}

beforeAll(async () => {
  database = await createTestDatabase();
  const db = database.prisma;
  app = buildApp({ prisma: db, now: () => now });
  await db.shop.create({ data: { id: shopId, name: '示例菜单' } });
  await db.dish.createMany({ data: menu });
  const offer = await db.shopListing.create({ data: { shopId, platformCode: 'MEITUAN', availability: 'AVAILABLE', deliveryFeeCents: 0 } });
  await db.dishListing.createMany({ data: menu.map(d => ({ shopId, dishId: d.id, shopListingId: offer.id,
    availability: 'AVAILABLE', priceCents: 1500, packagingFeeCents: 0, discountCents: 0 })) });
}, 30000);
afterAll(async () => { await app?.close(); await database?.close(); });
beforeEach(async () => {
  const db = database.prisma;
  await db.semanticJob.deleteMany();
  await db.semanticBudget.deleteMany();
  await db.dietSnapshot.deleteMany();
  await db.dishSemantic.deleteMany();
  await db.userSetting.deleteMany();
  const origin = 'http://localhost:5173';
  const session = await app.inject({ method: 'POST', url: '/api/v1/session', headers: { origin }, payload: {} });
  headers = { origin, cookie: `wte_session=${session.cookies[0]!.value}` };
  userId = (await db.userSetting.findFirstOrThrow()).userId;
});

describe('menu jobs', () => {
  it('is incremental, validates claims, and does not publish a stale response', async () => {
    const db = database.prisma, model = provider();
    expect(await scan(db, now, model.version, true)).toMatchObject({ dishes: 4 });
    expect(await db.semanticJob.count()).toBe(0);
    await scan(db, now, model.version);
    await scan(db, now, model.version);
    expect(await db.semanticJob.count()).toBe(4);
    expect(await runPending(db, now, model)).toMatchObject({ dishes: 4, failed: 0 });
    expect(model.menu).toHaveBeenCalledOnce();
    const first = (await loadCatalog(db)).find(item => item.dish.name === names[0]);
    expect(first?.semanticFeatures?.[0]).toMatchObject({ name: '芝士', evidence: 'related' });
    expect(await scan(db, now, model.version)).toMatchObject({ dishes: 0 });
    const where = { id: menu[0]!.id };
    await db.dish.update({ where, data: { description: '新品' } });
    expect(await scan(db, now, model.version)).toMatchObject({ dishes: 1 });
    expect(await runPending(db, now, { ...model, async menu(rows) {
      await db.dish.update({ where, data: { description: '改配方' } });
      return model.menu(rows);
    } })).toMatchObject({ dishes: 0 });
    expect((await loadCatalog(db)).find(item => item.dish.name === names[0])?.semanticFeatures).toEqual([]);
    await db.dish.update({ where, data: { description: null } });
  });
  it('backs off if model is down, does not lose tasks and reclaims an expired lease', async () => {
    const db = database.prisma, model = provider();
    await scan(db, now, model.version);
    const broken = { ...model, async menu() { throw new Error('offline'); } };
    expect((await runPending(db, now, broken)).failed).toBe(4);
    expect((await runPending(db, now, model)).claimed).toBe(0);
    expect(await db.dishSemantic.count()).toBe(0);
    await db.semanticJob.updateMany({ data: { lease: 'abandoned' } });
    expect((await runPending(db, later(180000), model)).dishes).toBe(4);
  });
});

describe('authorized summaries and settings', () => {
  it('publishes only supported suggestions, honors manual endpoints and withdraws excluded evidence immediately', async () => {
    const db = database.prisma;
    await enable(false, true);
    const first = await meal(1); await meal(2); await meal(1);
    expect((await settings()).derived.suggestions).toEqual([]);
    expect(await runPending(db, now)).toMatchObject({ users: 1 });
    const learned = await settings();
    expect(learned.derived.suggestions).toContain('芝士');
    expect(learned.derived.sources.芝士).toEqual(expect.arrayContaining([names[1], names[2]]));
    expect(learned.preferences.tasteWeights).toEqual({});
    await enable(true, true, { 芝士: 0, 松露: 100 });
    const adjusted = await settings();
    expect(adjusted.derived.effectiveWeights.芝士).toBe(0);
    expect(adjusted.derived.unmatched).toEqual(['松露']);
    expect((await app.inject({ method: 'PATCH', url: `/api/v1/records/${first.record.id}`, headers,
      payload: { useForRecommendation: false } })).statusCode).toBe(200);
    expect((await settings()).derived.historyRecordCount).toBe(2);
    expect((await app.inject({ method: 'DELETE', url: `/api/v1/records/${first.record.id}`, headers })).statusCode).toBe(204);
    await enable(true, false, { 芝士: 100 });
    expect((await settings()).derived).toBeUndefined();
    await enable(false, false);
    expect(await db.dietSnapshot.count()).toBe(0);
    expect(await db.semanticJob.count()).toBe(0);
  });
  it('requires consent, never sends private data, and discards a pending job on withdrawal', async () => {
    const db = database.prisma, model = provider();
    await meal(1); await meal(2); await meal(1);
    expect(await db.semanticJob.count()).toBe(0);
    await enable(false, true);
    expect(await db.semanticJob.count()).toBe(1);
    await enable(false, false);
    expect(await runPending(db, now, model)).toMatchObject({ users: 0, failed: 0, claimed: 0 });
    expect(await db.dietSnapshot.count()).toBe(0);
    expect((await settings()).derived).toBeUndefined();
    await enable(true, true, { 私人偏好: 60 });
    expect((await runPending(db, now, model)).users).toBe(1);
    expect(model.menu).not.toHaveBeenCalled();
    await enable(true, true, { 私人偏好: 70, 咸香: 20 });
    expect((await settings()).derived.suggestions).toContain('芝士');
    expect((await scan(db, later(86400000))).users).toBe(0);
    expect((await runPending(db, later(86400000), model)).users).toBe(0);
    expect(model.menu).not.toHaveBeenCalled();
    expect(await db.semanticBudget.count()).toBe(0);
  });
  it('uses the public menu enrichment for custom preferences without history consent', async () => {
    const db = database.prisma, model = provider();
    await enable(true, false, { 奶香拉丝: 100 });
    expect((await settings()).derived.unmatched).toEqual(['奶香拉丝']);
    const enriched = { ...model, async menu(rows: ReturnType<typeof menuFields>[]) {
      expect(JSON.stringify(rows)).not.toContain('奶香拉丝');
      return rows.map(row => row.name === names[0] ? [{ name: '奶香拉丝', quote: row.name, evidence: 'related' as const }] : []);
    } };
    expect((await scan(db, now, model.version)).users).toBe(0);
    expect(await runPending(db, now, enriched)).toMatchObject({ users: 0, dishes: 4, failed: 0 });
    expect((await settings()).derived).toBeUndefined();
    const response = await app.inject({ method: 'POST', url: '/api/v1/recommendations/dishes', headers, payload: {} });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.items[0].dish.name).toBe(names[0]);
  });
});

describe('cloud boundaries', () => {
  it('preserves prior evidence and enforces a persistent daily cap across workers and retries', async () => {
    const db = database.prisma, model = { ...provider(), dailyLimit: 1 };
    await scan(db, now, model.version);
    await Promise.all([runPending(db, now, model, 2), runPending(db, now, model, 2)]);
    expect(model.menu).toHaveBeenCalledOnce();
    expect(await db.dishSemantic.count()).toBe(2);
    expect(await db.semanticJob.count()).toBe(2);
    await runPending(db, later(600000), { ...model });
    expect(model.menu).toHaveBeenCalledOnce();
    await runPending(db, later(86400000), { ...model });
    expect(model.menu).toHaveBeenCalledTimes(2);
    expect(await db.dishSemantic.count()).toBe(4);
    expect(await db.semanticJob.count()).toBe(0);
  });
  it('rejects fabricated quotes and contradictory or sensitive claims', () => {
    expect(validateFeatures({ name: '普通披萨', tasteTags: [] }, [{ name: '芝士', quote: '虚构', evidence: 'explicit' },
      { name: '香菇', quote: '普通', evidence: 'excluded' }, { name: '治疗', quote: '披萨', evidence: 'related' }])).toEqual([]);
    expect(validateFeatures({ name: '无奶酪三明治', tasteTags: [] }, [{ name: '奶酪', quote: '奶酪', evidence: 'explicit' }]))
      .toEqual([{ name: '芝士', quote: '奶酪', evidence: 'excluded' }]);
  });
  it('keeps inferred ingredients weak, filters invented direct tags, and refuses swapped rows', async () => {
    const facts = ['意式肉酱焗饭', '无奶酪披萨'].map(name => ({ name, tasteTags: [] }));
    const rows = [
      { index: 0, name: facts[0]!.name, features: ['肉酱', '榴莲'], related: ['奶酪'] },
      { index: 1, name: facts[1]!.name, features: [], related: ['奶酪'] },
    ];
    const call = async () => Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ items: rows }) } }] });
    const cloud = createProvider({ WTE_MODEL_ENDPOINT: 'https://menu.invalid/analyze', WTE_MODEL_KEY: 'example-key' }, call)!;
    const evidence = await cloud.menu(facts.map(menuFields));
    expect(validateFeatures(facts[0]!, evidence[0])).toEqual([
      { name: '肉酱', quote: '肉酱', evidence: 'explicit' },
      { name: '芝士', quote: '意式肉酱焗饭', evidence: 'related' },
    ]);
    expect(validateFeatures(facts[1]!, evidence[1])).toEqual([{ name: '芝士', quote: '无奶酪披萨', evidence: 'excluded' }]);
    rows[0]!.name = rows[1]!.name;
    await expect(cloud.menu(facts.map(menuFields))).rejects.toThrow('alignment');
  });
  it('requires an explicit key, sends only menu fields to DeepSeek and rejects incorrect alignment', async () => {
    const call = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json({ choices: [
      { finish_reason: 'stop', message: { content: JSON.stringify({ items: [{ index: 1, name: '披萨', features: [], related: [] }] }) } },
    ] }));
    const env = { WTE_MODEL_ENDPOINT: 'https://menu.invalid/analyze', WTE_MODEL_KEY: 'example-key' };
    const model = createProvider(env, call)!;
    expect(createProvider({})).toBeUndefined();
    for (const endpoint of ['', 'invalid', 'http://menu.invalid', 'https://user@menu.invalid']) {
      expect(createProvider({ ...env, WTE_MODEL_ENDPOINT: endpoint }, call)).toBeUndefined();
    }
    expect(createProvider({ ...env, WTE_MODEL_DAILY_CALLS: '0' })).toBeUndefined();
    const input = { ...menuFields({ name: '披萨', tasteTags: [] }), userId, reason: '私人备注' };
    await expect(model.menu([input])).rejects.toThrow('alignment');
    expect(call).toHaveBeenCalledOnce();
    const [url, options] = call.mock.calls[0]!;
    expect(url).toBe(env.WTE_MODEL_ENDPOINT);
    expect(options?.redirect).toBe('error');
    const body = JSON.parse(String(options?.body));
    expect(body.model).toBe('deepseek-v4.1-flash');
    expect(JSON.parse(body.messages[1].content)).toEqual([{ name: '披萨', index: 0, category: '', description: '', tags: [] }]);
  });
});

import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { buildApp } from '../../app.js';
import { createPrismaClient, initializeDatabase } from '../../db.js';
import { hashSessionToken, SESSION_COOKIE_NAME } from '../../common/auth.js';
import { createTestDatabase } from '../../testing/database.js';
import { fixtureId, makeEntry, makeHistory, RECOMMENDATION_NOW as NOW } from '../../testing/recommendation.js';
import type { RecommendationHistoryLoader, RecommendationHistoryRecord } from './index.js';

const HEADERS = { origin: 'http://localhost:5173', 'content-type': 'application/json' };
const records = new Map<string, RecommendationHistoryRecord[]>();
const loadHistory = vi.fn<RecommendationHistoryLoader>();
const diagnose = vi.fn();
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof buildApp>;

beforeAll(async () => {
  database = await createTestDatabase();
  app = buildApp({ prisma: database.prisma, now: () => NOW,
    loadRecommendationHistory: loadHistory, diagnoseInvalidOffer: diagnose });
  await app.ready();
});
afterAll(async () => { try { await app?.close(); } finally { await database?.close(); } });
beforeEach(async () => {
  const { prisma } = database;
  await prisma.user.deleteMany();
  await prisma.dishListing.deleteMany(); await prisma.dish.deleteMany();
  await prisma.shopListing.deleteMany(); await prisma.shop.deleteMany();
  records.clear(); diagnose.mockClear();
  loadHistory.mockReset().mockImplementation(async ({ tx, userId }) => {
    // An actual transaction is handed to C's boundary, with a server-resolved identity.
    if (!await tx.user.findUnique({ where: { id: userId } })) throw new Error('Unknown user');
    return records.get(userId) ?? [];
  });
  const a = makeEntry(1, 101), a2 = makeEntry(1, 102), b = makeEntry(2, 201), c = makeEntry(3, 301);
  a2.dish.tasteTags = ['清淡']; b.dish.tasteTags = ['清淡']; b.shop.platformListings[0]!.salesCount = 200;
  c.dish.allergenTags = null; c.shop.distanceMeters = null; c.shop.platformListings[0]!.ratingTenths = null;
  const entries = [a, a2, b, c];
  const shops = [...new Map(entries.map(({ shop }) => [shop.id, shop])).values()];
  await prisma.shop.createMany({ data: shops.map(({ id, name, imageUrl, category, distanceMeters }) =>
    ({ id, name, imageUrl, category, distanceMeters })) });
  await prisma.shopListing.createMany({ data: shops.flatMap(({ platformListings }) => platformListings) });
  await prisma.dish.createMany({ data: entries.map(({ dish }) => ({
    id: dish.id, shopId: dish.shopId, name: dish.name, imageUrl: dish.imageUrl, category: dish.category, portion: dish.portion,
    tasteTagsJson: dish.tasteTags === null ? null : JSON.stringify(dish.tasteTags),
    allergenTagsJson: dish.allergenTags === null ? null : JSON.stringify(dish.allergenTags),
  })) });
  await prisma.dishListing.createMany({ data: entries.flatMap(({ dishListings }) => [...dishListings]) });
});

async function startSession(instance = app) {
  const response = await instance.inject({ method: 'POST', url: '/api/v1/session', headers: HEADERS, payload: '{}' });
  expect(response.statusCode).toBe(200);
  const token = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)!.value;
  const session = await database.prisma.session.findUniqueOrThrow({ where: { tokenHash: hashSessionToken(token) } });
  return { cookie: `${SESSION_COOKIE_NAME}=${token}`, userId: session.userId, sessionId: session.id };
}
type Session = Awaited<ReturnType<typeof startSession>>;
function post(session: Session, body: unknown = {}, instance = app) {
  return instance.inject({ method: 'POST', url: '/api/v1/recommendations',
    headers: { ...HEADERS, cookie: session.cookie }, payload: JSON.stringify(body) });
}
async function patch(session: Session, body: unknown, instance = app) {
  const response = await instance.inject({ method: 'PATCH', url: '/api/v1/me/settings',
    headers: { ...HEADERS, cookie: session.cookie }, payload: JSON.stringify(body) });
  expect(response.statusCode).toBe(200);
  return response;
}
function orderedTwice(userId: string, shopId = fixtureId(1)) {
  return [makeHistory({ userId, shopId }), makeHistory({ userId, shopId, id: fixtureId(8002) })];
}

describe('recommendation API with real D profile/session integration', () => {
  test('accepts an empty request, uses saved shop count and returns exact contract DTOs', async () => {
    const session = await startSession();
    const response = await post(session);
    expect(response.statusCode).toBe(200);
    const { data } = response.json();
    expect(Object.keys(data).sort()).toEqual(['items', 'noveltySlotFilled', 'requestedShopCount']);
    expect(data).toMatchObject({ requestedShopCount: 3, noveltySlotFilled: false });
    expect(data.items).toHaveLength(3);
    expect(data.items[0].shop.id).toBe(fixtureId(2));
    for (const group of data.items) {
      expect(Object.keys(group).sort()).toEqual(['category', 'dishes', 'shop']);
      expect(group.dishes.length).toBeGreaterThan(0);
      for (const value of group.dishes) {
        expect(Object.keys(value).sort()).toEqual(['dish', 'lowestMatchingOfferId', 'matchingOfferIds']);
        expect(value.matchingOfferIds.length).toBeGreaterThan(0);
        expect(value.dish.shopId).toBe(group.shop.id);
      }
    }
    expect(loadHistory).not.toHaveBeenCalled();
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.body).not.toContain(session.userId);
    expect(response.body).not.toContain(session.sessionId);
    await patch(session, { settings: { recommendationCount: 1 } });
    expect((await post(session)).json().data).toMatchObject({ requestedShopCount: 1, items: [expect.anything()] });
    expect((await post(session)).json().data.items).toHaveLength(1);
  });
  test('taste authorization and request overrides take effect on the next recommendation', async () => {
    const session = await startSession();
    await patch(session, { preferences: { tasteWeights: { 辣: 100 } } });
    expect((await post(session)).json().data.items[0].shop.id).toBe(fixtureId(2));
    await patch(session, { consents: { taste: true } });
    expect((await post(session)).json().data.items[0].shop.id).toBe(fixtureId(1));
    expect((await post(session, { conditions: { tasteTags: [] } })).json().data.items[0].shop.id).toBe(fixtureId(2));
    expect((await post(session, { conditions: { tasteTags: ['清淡'] } })).json().data.items[0].shop.id).toBe(fixtureId(2));
    await patch(session, { consents: { taste: false } });
    expect((await post(session)).json().data.items[0].shop.id).toBe(fixtureId(2));
    expect((await post(session, { conditions: { tasteTags: ['辣'] } })).json().data.items[0].shop.id).toBe(fixtureId(1));
    const saved = await app.inject({ url: '/api/v1/me/settings', headers: { cookie: session.cookie } });
    expect(saved.json().data.preferences.tasteWeights).toEqual({ 辣: 100 });
  });
  test('excludes requested avoid tags and unknown allergens and honors portion/distance constraints', async () => {
    const session = await startSession();
    await database.prisma.dish.update({ where: { id: fixtureId(101) }, data: { allergenTagsJson: '["花生"]' } });
    await patch(session, { consents: { taste: true } });
    const response = await post(session, { conditions: { avoidTags: ['花生'], maxDistanceMeters: 1000, portion: 'REGULAR' } });
    expect(response.statusCode).toBe(200);
    const dishes = response.json().data.items.flatMap((group: { dishes: { dish: { id: string } }[] }) => group.dishes.map(({ dish }) => dish.id));
    expect(dishes).not.toContain(fixtureId(101));
    expect(dishes).not.toContain(fixtureId(301));
    expect(dishes).toContain(fixtureId(102));
  });
  test('normalizes requested tags before passing them to the pure core', async () => {
    const session = await startSession();
    const response = await post(session, { conditions: { tasteTags: [' 辣 ', '辣'] } });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.items[0].shop.id).toBe(fixtureId(1));
  });
  test('history authorization gates loading; disabling it retains saved history without using it', async () => {
    const session = await startSession();
    const fixture = orderedTwice(session.userId); records.set(session.userId, fixture);
    await post(session); expect(loadHistory).not.toHaveBeenCalled();
    await patch(session, { consents: { history: true } });
    let response = await post(session);
    expect(response.statusCode).toBe(200);
    expect(response.json().data.items[0]).toMatchObject({ shop: { id: fixtureId(1) }, category: 'FAMILIAR' });
    expect(loadHistory).toHaveBeenCalledWith({ tx: expect.anything(), userId: session.userId, now: NOW });
    loadHistory.mockClear();
    await patch(session, { consents: { history: false } });
    response = await post(session);
    expect(response.json().data.items.every((group: { category: string }) => group.category === 'GENERAL')).toBe(true);
    expect(loadHistory).not.toHaveBeenCalled();
    expect(records.get(session.userId)).toEqual(fixture);
  });
  test('different real cookie sessions cannot borrow each other\'s history or settings', async () => {
    const a = await startSession(), b = await startSession();
    records.set(a.userId, orderedTwice(a.userId));
    await patch(a, { consents: { history: true }, settings: { recommendationCount: 1 } });
    await patch(b, { consents: { history: true } });
    expect((await post(a)).json().data).toMatchObject({ requestedShopCount: 1,
      items: [{ shop: { id: fixtureId(1) }, category: 'FAMILIAR' }] });
    const other = (await post(b)).json().data;
    expect(other.requestedShopCount).toBe(3);
    expect(other.items.every((group: { category: string }) => group.category === 'GENERAL')).toBe(true);
    expect(other.items[0].shop.id).toBe(fixtureId(2));
  });
  test('defensively excludes foreign, deleted, disabled, duplicate and future history records', async () => {
    const session = await startSession();
    const first = makeHistory({ userId: session.userId });
    records.set(session.userId, [first, first,
      makeHistory({ id: fixtureId(8002), userId: fixtureId(9999) }),
      makeHistory({ id: fixtureId(8003), userId: session.userId, deletedAt: NOW }),
      makeHistory({ id: fixtureId(8004), userId: session.userId, useForRecommendation: false }),
      makeHistory({ id: fixtureId(8005), userId: session.userId, occurredAt: new Date(NOW.getTime() + 1) }),
    ]);
    await patch(session, { consents: { history: true } });
    expect((await post(session)).json().data.items.every((group: { category: string }) => group.category === 'GENERAL')).toBe(true);
  });
  test('default host supplies real C history, including an empty authorized history', async () => {
    const withoutC = buildApp({ prisma: database.prisma, now: () => NOW });
    try {
      const session = await startSession(withoutC);
      expect((await post(session, {}, withoutC)).statusCode).toBe(200);
      await patch(session, { consents: { history: true } }, withoutC);
      const response = await post(session, {}, withoutC);
      expect(response.statusCode).toBe(200);
      expect(response.json().data.items.every((group: { category: string }) => group.category === 'GENERAL')).toBe(true);
    } finally { await withoutC.close(); }
  });
  test('does not silently accept a failed or malformed history adapter', async () => {
    const session = await startSession();
    await patch(session, { consents: { history: true } });
    loadHistory.mockRejectedValueOnce(new Error('private SQL/token information'));
    const response = await post(session);
    expect(response.statusCode).toBe(500); expect(response.body).not.toContain('private');
    loadHistory.mockResolvedValueOnce([{ ...makeHistory({ userId: session.userId }), source: 'USER_ACTION' }]);
    expect((await post(session)).statusCode).toBe(500);
  });
  test('queries do not modify the directory, settings, session expiry or provider history', async () => {
    const session = await startSession();
    const before = { dishes: await database.prisma.dishListing.findMany(),
      settings: await database.prisma.userSetting.findMany(), sessions: await database.prisma.session.findMany() };
    await post(session, { conditions: { tasteTags: ['辣'] } });
    expect(await database.prisma.dishListing.findMany()).toEqual(before.dishes);
    expect(await database.prisma.userSetting.findMany()).toEqual(before.settings);
    expect(await database.prisma.session.findMany()).toEqual(before.sessions);
  });
  test('returns DATABASE_BUSY after bounded retries against a real competing SQLite transaction', async () => {
    const session = await startSession();
    const url = `${database.databaseUrl}?connection_limit=1&socket_timeout=0`;
    const holder = createPrismaClient(url), contender = createPrismaClient(url);
    const waitingApp = buildApp({ prisma: contender, now: () => NOW });
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const locked = new Promise<void>((resolve) => { started = resolve; });
    await initializeDatabase(holder); await waitingApp.ready();
    const transaction = holder.$transaction(async () => { started(); await gate; });
    await locked;
    try {
      const response = await post(session, {}, waitingApp);
      expect(response.statusCode).toBe(503); expect(response.json().error.code).toBe('DATABASE_BUSY');
    } finally {
      release(); await transaction; await waitingApp.close();
      await Promise.all([holder.$disconnect(), contender.$disconnect()]);
    }
  });
  test('returns empty results without inventing matches, and isolates corrupt prices with diagnostics', async () => {
    const session = await startSession();
    const empty = await post(session, { conditions: { maxPriceCents: 0 } });
    expect(empty.statusCode).toBe(200);
    expect(empty.json().data).toEqual({ items: [], requestedShopCount: 3, noveltySlotFilled: false });
    await database.prisma.dishListing.update({ where: { id: fixtureId(3101) }, data: { discountCents: 99999 } });
    const response = await post(session);
    expect(response.statusCode).toBe(200);
    expect(response.json().data.items.find((group: { shop: { id: string } }) => group.shop.id === fixtureId(1)).dishes)
      .toHaveLength(1);
    expect(diagnose).toHaveBeenCalledOnce();
    expect(diagnose).toHaveBeenCalledWith({ offerId: fixtureId(3101), code: 'DISCOUNT_EXCEEDS_SUBTOTAL' });
    await database.prisma.dishListing.deleteMany(); await database.prisma.dish.deleteMany();
    expect((await post(session)).json().data).toEqual({ items: [], requestedShopCount: 3, noveltySlotFilled: false });
  });
});

describe('recommendation HTTP contract and authentication', () => {
  test('requires a valid, unexpired session without silently creating a new one', async () => {
    const response = await app.inject({ method: 'POST', url: '/api/v1/recommendations', headers: HEADERS, payload: '{}' });
    expect(response.statusCode).toBe(401); expect(response.json().error.code).toBe('SESSION_REQUIRED');
    expect(await database.prisma.session.count()).toBe(0);
    const session = await startSession();
    await database.prisma.session.update({ where: { id: session.sessionId },
      data: { createdAt: new Date(NOW.getTime() - 1000), expiresAt: NOW } });
    expect((await post(session)).statusCode).toBe(401);
    const invalid = await app.inject({ method: 'POST', url: '/api/v1/recommendations', headers: {
      ...HEADERS, cookie: `${SESSION_COOKIE_NAME}=invalid`,
    }, payload: '{}' });
    expect(invalid.statusCode).toBe(401);
  });
  test('rechecks a session that expires between authentication and the recommendation snapshot', async () => {
    const session = await startSession();
    await database.prisma.session.update({ where: { id: session.sessionId }, data: { expiresAt: new Date(NOW.getTime() + 1) } });
    let calls = 0;
    const crossing = buildApp({ prisma: database.prisma, now: () => calls++ === 0 ? NOW : new Date(NOW.getTime() + 2) });
    try { expect((await post(session, {}, crossing)).statusCode).toBe(401); }
    finally { await crossing.close(); }
  });
  test.each([null, [], { userId: fixtureId(1) }, { records: [] }, { consents: {} }, { requestedShopCount: 1 },
    { conditions: null }, { conditions: { unknown: true } }, { conditions: { maxPriceCents: null } },
    { conditions: { maxPriceCents: -1 } }, { conditions: { maxPriceCents: '1000' } },
    { conditions: { maxEtaMinutes: 1.5 } }, { conditions: { maxDistanceMeters: 2147483648 } },
    { conditions: { tasteTags: [' '] } }, { conditions: { avoidTags: Array(21).fill('tag') } },
    { conditions: { tasteTags: ['x'.repeat(33)] } }, { conditions: { portion: 'HUGE' } },
  ])('rejects invalid or unauthorized request fields %j', async (body) => {
    const session = await startSession(); const response = await post(session, body);
    expect(response.statusCode).toBe(400); expect(response.json().error.code).toBe('VALIDATION_ERROR');
    expect(loadHistory).not.toHaveBeenCalled();
  });
  test('requires the configured Origin and JSON content type, with a 64 KiB limit', async () => {
    const session = await startSession();
    for (const origin of [undefined, 'null', 'https://other.example']) {
      const response = await app.inject({ method: 'POST', url: '/api/v1/recommendations',
        headers: { 'content-type': 'application/json', cookie: session.cookie, ...(origin ? { origin } : {}) }, payload: '{}' });
      expect(response.statusCode).toBe(403);
    }
    const media = await app.inject({ method: 'POST', url: '/api/v1/recommendations',
      headers: { origin: HEADERS.origin, 'content-type': 'text/plain', cookie: session.cookie }, payload: '{}' });
    expect(media.statusCode).toBe(415);
    const tooLarge = await app.inject({ method: 'POST', url: '/api/v1/recommendations',
      headers: { ...HEADERS, cookie: session.cookie }, payload: JSON.stringify({ text: 'a'.repeat(65536) }) });
    expect(tooLarge.statusCode).toBe(413);
    const query = await app.inject({ method: 'POST', url: '/api/v1/recommendations?page=1',
      headers: { ...HEADERS, cookie: session.cookie }, payload: '{}' });
    expect(query.statusCode).toBe(400);
  });
});

test('the live drawer combines custom filters and novelty, keeps consent independent and never writes a one-off choice', async () => {
  const session = await startSession();
  const { prisma } = database;
  await prisma.dish.update({ where: { id: fixtureId(102) }, data: { name: '鲜虾仁意面' } });
  await prisma.dish.update({ where: { id: fixtureId(201) }, data: { description: '三文鱼和牛油果' } });
  await prisma.shopListing.update({ where: { id: fixtureId(2002) }, data: { ratingTenths: 48, salesCount: 1200, negativeReviewRatePermille: null } });
  records.set(session.userId, orderedTwice(session.userId).map(row => ({ ...row, dishIds: [fixtureId(101)] })));
  const query = async (maxPriceCents: number) => {
    const response = await app.inject({ method: 'POST', url: '/api/v1/recommendations/dishes',
      headers: { ...HEADERS, cookie: session.cookie }, payload: { conditions: { tasteTags: ['海鲜', '清淡'], maxEtaMinutes: 20, maxPriceCents } } });
    expect(response.statusCode).toBe(200);
    return response.json().data;
  };
  const anonymous = await query(1000);
  expect(anonymous.total).toBe(2);
  expect(anonymous.items.map((item: { novelty?: string }) => item.novelty)).toEqual([undefined, 'HIGH_RATED_PICK']);
  expect(loadHistory).not.toHaveBeenCalled();
  await patch(session, { consents: { history: true } });
  const settings = await prisma.userSetting.findUnique({ where: { userId: session.userId } });
  const personalized = await query(1000);
  expect(personalized.items).toContainEqual(expect.objectContaining({ novelty: 'FAMILIAR_SHOP_NEW_DISH', dish: expect.objectContaining({ id: fixtureId(102) }) }));
  expect((await query(999)).total).toBe(0);
  expect(await prisma.userSetting.findUnique({ where: { userId: session.userId } })).toEqual(settings);
  await patch(session, { consents: { history: false } });
  expect(await query(1000)).toEqual(anonymous);
});

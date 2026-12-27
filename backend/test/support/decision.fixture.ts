// B-only fixtures. Nothing here is imported by production modules.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { PrismaClient, type Prisma } from '@prisma/client';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { CandidatesService, type CandidateCatalog } from '../../src/modules/candidates/index.js';
import { SelectionsService, type SelectionCatalog, type SelectionRecords } from '../../src/modules/selections/index.js';
import type { DishDTO } from '../../src/modules/catalog/index.js';
import type { RecordDTO } from '../../src/contracts/records.js';
import { buildApp } from '../../src/app.js';
import { generateSessionToken, hashSessionToken } from '../../src/common/auth.js';

export const NOW = new Date('2026-12-01T04:00:00.000Z');
export const LATER = new Date('2026-12-01T05:00:00.000Z');
export const clock = { now: NOW };
let databasePath: string;
export let db: PrismaClient;
export let observer: PrismaClient;
export let userId: string;
export let otherUser: string;
export let dishes: DishDTO[];
export let service: CandidatesService;
export let selections: SelectionsService;
export const recordFailure = { enabled: false };
export let databaseUrl: string;

// A's resolved DTO is an input, never recomputed by B. Fixtures have no valid
// comparable prices so tests also catch accidental offer/price-based filtering.
export const catalog: CandidateCatalog & SelectionCatalog = {
  async getDish(_tx, id) { return structuredClone(dishes.find((dish) => dish.id === id) ?? null); },
  async getOfferDishId(_tx, id) { return dishes.find((dish) => dish.offers.some((offer) => offer.id === id))?.id ?? null; },
  async getShop(_tx, id) { return structuredClone(dishes.find((dish) => dish.shopId === id)?.shop ?? null); },
  async getShopListing(_tx, id) { return structuredClone(dishes.flatMap((dish) => dish.shop.platformListings).find((listing) => listing.id === id) ?? null); },
};

// C is absent on this branch. This test-only sink persists within the supplied
// real SQLite transaction, allowing rollback/idempotency to be observed.
export const records: SelectionRecords = {
  async findByRequestId(tx, user, request) {
    const rows = await tx.$queryRaw<{ payload: string; deleted_at: string | null }[]>`
      SELECT payload, deleted_at FROM selection_test_sink WHERE user_id=${user} AND request_id=${request}`;
    const row = rows[0];
    return row ? { record: JSON.parse(row.payload) as RecordDTO, deletedAt: row.deleted_at ? new Date(row.deleted_at) : null } : null;
  },
  async createSelected(tx, input) {
    const time = input.now.toISOString();
    const record: RecordDTO = {
      id: randomUUID(), requestId: input.requestId, shopId: input.shop.id, shopListingId: input.shopListing?.id ?? null,
      platformCode: input.shopListing?.platformCode ?? null, dishes: input.dishIds.map(dishId => ({ dishId, dishNameSnapshot: 'Test dish' })), kind: 'SELECTED', source: 'USER_ACTION',
      occurredAt: time, shopNameSnapshot: input.shop.name, reason: null,
      useForRecommendation: true, createdAt: time, updatedAt: time,
    };
    await tx.$executeRaw`INSERT INTO selection_test_sink(user_id,request_id,payload) VALUES(${input.userId},${input.requestId},${JSON.stringify(record)})`;
    if (recordFailure.enabled) throw new Error('simulated C failure after insert');
    return record;
  },
  async captureAlternatives() { throw new Error('Use the real records service to test candidate snapshots'); },
};

// Each test file explicitly opts in to its own isolated database lifecycle.
export function setupDecisionTests() {
  beforeAll(async () => {
    await mkdir(join(process.cwd(), '.npm-cache'), { recursive: true });
    databasePath = join(process.cwd(), '.npm-cache', `wte-candidates-${randomUUID()}.db`);
    const url = `file:../.npm-cache/${databasePath.split(/[\\/]/).at(-1)}`;
    const cli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
    execFileSync(process.execPath, [cli, 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: url }, stdio: 'inherit' });
    databaseUrl = `${url}?connection_limit=1&socket_timeout=0`;
    db = new PrismaClient({ datasourceUrl: databaseUrl });
    observer = new PrismaClient({ datasourceUrl: databaseUrl });
    await db.$executeRawUnsafe('CREATE TABLE selection_test_sink (user_id TEXT, request_id TEXT, payload TEXT NOT NULL, deleted_at TEXT, PRIMARY KEY(user_id,request_id))');
  });

  beforeEach(async () => {
    clock.now = NOW;
    recordFailure.enabled = false;
    await db.record.deleteMany();
    await db.candidate.deleteMany();
    await db.candidateGroup.deleteMany();
    await db.dishListing.deleteMany();
    await db.dish.deleteMany();
    await db.shopListing.deleteMany();
    await db.shop.deleteMany();
    await db.user.deleteMany();
    await db.$executeRaw`DELETE FROM selection_test_sink`;
    userId = randomUUID(); otherUser = randomUUID();
    for (const id of [userId, otherUser]) {
      await db.user.create({ data: { id } });
      await db.userSetting.create({ data: { userId: id, preferencesJson: '{"tasteTags":[],"avoidTags":[]}',
        consentsJson: '{"history":false,"taste":false,"healthGoal":false}',
        settingsJson: '{"candidateLimit":2,"recommendationCount":3,"autoPopupAfterSeconds":null,"showRandom":true,"candidateRetention":null}' } });
    }
    dishes = [];
    for (let index = 0; index < 4; index++) {
      const shopId = randomUUID(), dishId = randomUUID(), listingId = randomUUID(), offerId = randomUUID();
      await db.shop.create({ data: { id: shopId, name: `Shop ${index}` } });
      await db.dish.create({ data: { id: dishId, shopId, name: `Dish ${index}` } });
      await db.shopListing.create({ data: { id: listingId, shopId, platformCode: 'MEITUAN', availability: 'AVAILABLE' } });
      await db.dishListing.create({ data: { id: offerId, dishId, shopId, shopListingId: listingId, availability: 'AVAILABLE' } });
      dishes.push({ id: dishId, shopId, name: `Dish ${index}`, imageUrl: null, category: null, randomEligible: true,
        tasteTags: null, allergenTags: null, portion: null, lowestComparableOfferId: null,
        shop: { id: shopId, name: `Shop ${index}`, imageUrl: null, category: null, distanceMeters: null, source: 'MOCK',
          platformListings: [{ id: listingId, shopId, platformCode: 'MEITUAN', availability: 'AVAILABLE', etaMinutes: null,
            deliveryFeeCents: null, ratingTenths: null, salesCount: null, negativeReviewRatePermille: null }] },
        offers: [{ id: offerId, shopListingId: listingId, platformCode: 'MEITUAN', availability: 'AVAILABLE', etaMinutes: null, salesCount: null,
          priceStatus: 'INCOMPLETE', priceIssueCode: null, price: { currency: 'CNY', scope: 'SINGLE_DISH', estimated: true,
            components: { dishCents: null, packagingCents: null, deliveryCents: null, discountCents: null }, totalCents: null,
            missingComponents: ['DISH', 'PACKAGING', 'DELIVERY', 'DISCOUNT'] } }],
      });
    }
    service = new CandidatesService(db, catalog, { now: () => clock.now });
    selections = new SelectionsService(db, catalog, records, () => clock.now);
  });

  afterAll(async () => {
    await Promise.allSettled([db?.$disconnect(), observer?.$disconnect()]);
    if (databasePath) await rm(databasePath, { force: true });
  });
}

export function dish(index: number) { return dishes[index]!; }
export function row(index: number, user = userId) { return db.candidate.findFirstOrThrow({ where: { userId: user, dishId: dish(index).id } }); }
export async function changeLimit(limit: number, tx: Prisma.TransactionClient = db) {
  const { settingsJson } = await tx.userSetting.findUniqueOrThrow({ where: { userId } });
  await tx.userSetting.update({ where: { userId }, data: { settingsJson: JSON.stringify({ ...JSON.parse(settingsJson), candidateLimit: limit }) } });
}

export async function openApi() {
  const token = generateSessionToken();
  await db.session.create({ data: { id: randomUUID(), userId, tokenHash: hashSessionToken(token), createdAt: NOW,
    expiresAt: new Date('2027-01-01T00:00:00.000Z') } });
  const app = buildApp({ prisma: db, now: () => clock.now,
    candidates: { catalog },
    selections: { catalog, records },
  });
  await app.ready();
  return { app, headers: { cookie: `wte_session=${token}`, origin: 'http://localhost:5173' } };
}

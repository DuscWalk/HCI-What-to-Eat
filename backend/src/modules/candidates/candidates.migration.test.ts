import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { NOW, LATER, db, userId } from '../../../test/support/decision.fixture.js';
import { deployMigrations } from '../../testing/database.js';
import { CandidatesService, createCandidateCatalog } from './index.js';

test('migration upgrades a populated D database without losing identities, settings or sessions', async () => {
  await mkdir(join(process.cwd(), '.npm-cache'), { recursive: true });
  const path = join(process.cwd(), '.npm-cache', `upgrade-${randomUUID()}.db`);
  const url = `file:../.npm-cache/${path.split(/[\\/]/).at(-1)}`;
  const previous = new PrismaClient({ datasourceUrl: url });
  const cli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
  try {
    const sql = await readFile('prisma/migrations/20261129073153_init_profile_session/migration.sql', 'utf8');
    for (const statement of sql.split(';').filter((part) => part.trim())) await previous.$executeRawUnsafe(statement);
    const user = await previous.user.create({ data: { id: randomUUID(), createdAt: NOW }, select: { id: true, createdAt: true } });
    const setting = await previous.userSetting.create({ data: { userId: user.id, preferencesJson: '{"tasteTags":[],"avoidTags":[]}',
      consentsJson: '{"history":false,"taste":false,"healthGoal":false}',
      settingsJson: '{"candidateLimit":5,"recommendationCount":3,"autoPopupAfterSeconds":null,"showRandom":true,"candidateRetention":null}' } });
    const session = await previous.session.create({ data: { id: randomUUID(), userId: user.id, tokenHash: 'a'.repeat(64), createdAt: NOW, expiresAt: LATER } });
    await previous.$disconnect();
    execFileSync(process.execPath, [cli, 'migrate', 'resolve', '--applied', '20261129073153_init_profile_session'], { env: { ...process.env, DATABASE_URL: url } });
    execFileSync(process.execPath, [cli, 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: url } });
    expect(await previous.user.findUnique({ where: { id: user.id } })).toEqual({ ...user, username: null, passwordHash: null });
    expect(await previous.userSetting.findUnique({ where: { userId: user.id } })).toEqual(setting);
    expect(await previous.session.findUnique({ where: { id: session.id } })).toEqual(session);
    expect(await previous.candidate.count()).toBe(0);
    expect(await previous.$queryRaw`PRAGMA foreign_key_check`).toEqual([]);
  } finally { await previous.$disconnect(); await rm(path, { force: true }); }
}, 30_000);

test('upgrades a populated A catalog by adding only B candidates and preserving A constraints', async () => {
  const cacheRoot = resolve('.npm-cache');
  await mkdir(cacheRoot, { recursive: true });
  const directory = await mkdtemp(join(cacheRoot, 'upgrade-a-b-'));
  if (dirname(directory) !== cacheRoot) throw new Error('Unexpected test directory');
  const url = `file:${join(directory, 'test.db').replaceAll('\\', '/')}`;
  const prismaRoot = fileURLToPath(new URL('../../../prisma/', import.meta.url));
  const oldSchema = join(directory, 'prisma', 'schema.prisma');
  const oldMigrations = join(directory, 'prisma', 'migrations');
  const client = new PrismaClient({ datasourceUrl: url });
  try {
    await mkdir(oldMigrations, { recursive: true });
    await copyFile(join(prismaRoot, 'schema.prisma'), oldSchema);
    await copyFile(join(prismaRoot, 'migrations', 'migration_lock.toml'), join(oldMigrations, 'migration_lock.toml'));
    for (const name of ['20261129073153_init_profile_session', '20261129100000_add_catalog', '20261130160000_demo_dish_sales']) {
      const folder = join(oldMigrations, name);
      await mkdir(folder);
      await copyFile(join(prismaRoot, 'migrations', name, 'migration.sql'), join(folder, 'migration.sql'));
    }
    await deployMigrations(url, oldSchema);
    const user = await client.user.create({ data: { id: randomUUID(), createdAt: NOW }, select: { id: true, createdAt: true } });
    const setting = await client.userSetting.create({ data: { userId: user.id,
      preferencesJson: '{"tasteTags":[],"avoidTags":[]}', consentsJson: '{"history":false,"taste":false,"healthGoal":false}',
      settingsJson: '{"candidateLimit":5,"recommendationCount":3,"autoPopupAfterSeconds":null,"showRandom":true,"candidateRetention":null}' } });
    const session = await client.session.create({ data: { id: randomUUID(), userId: user.id, tokenHash: 'b'.repeat(64), createdAt: NOW, expiresAt: LATER } });
    // Insert only the original columns: the current client also writes default values for newer fields.
    const shopId = randomUUID();
    await client.$executeRaw`INSERT INTO shops (id, name) VALUES (${shopId}, 'A已有店铺')`;
    const shop = await client.shop.findUniqueOrThrow({ where: { id: shopId }, omit: { archived: true } });
    const dishId = randomUUID();
    await client.$executeRaw`INSERT INTO dishes (id, shop_id, name, taste_tags_json)
      VALUES (${dishId}, ${shop.id}, 'A已有菜品', '["清淡"]')`;
    const dish = await client.dish.findUniqueOrThrow({ where: { id: dishId }, omit: { description: true, randomEligible: true } });
    const listing = await client.shopListing.create({ data: { shopId: shop.id, platformCode: 'MEITUAN', availability: 'AVAILABLE', deliveryFeeCents: 200 } });
    const offer = await client.dishListing.create({ data: { dishId: dish.id, shopId: shop.id, shopListingId: listing.id,
      availability: 'AVAILABLE', priceCents: 1800, packagingFeeCents: 100, discountCents: 100, salesCount: 12 } });
    await client.$disconnect();
    await deployMigrations(url);
    expect(await client.user.findUnique({ where: { id: user.id } })).toEqual({ ...user, username: null, passwordHash: null });
    expect(await client.userSetting.findUnique({ where: { userId: user.id } })).toEqual(setting);
    expect(await client.session.findUnique({ where: { id: session.id } })).toEqual(session);
    expect(await client.shop.findUnique({ where: { id: shop.id } })).toEqual({ ...shop, archived: false });
    expect(await client.dish.findUnique({ where: { id: dish.id } })).toEqual({ ...dish, description: null, randomEligible: true });
    expect(await client.dishListing.findUnique({ where: { id: offer.id } })).toEqual(offer);
    expect(await client.candidate.count()).toBe(0);
    const candidates = new CandidatesService(client, createCandidateCatalog(), { now: () => NOW });
    const added = await candidates.add(user.id, dish.id);
    expect(added.dish.offers[0]).toMatchObject({ id: offer.id, salesCount: 12, price: { totalCents: 2000 } });
    await expect(client.$executeRaw`UPDATE dishes SET id=${randomUUID()} WHERE id=${dish.id}`).rejects.toThrow(/dishes_identity_immutable/);
    expect(await client.$queryRaw`PRAGMA foreign_key_check`).toEqual([]);
  } finally { await client.$disconnect(); await rm(directory, { recursive: true, force: true }); }
}, 30_000);

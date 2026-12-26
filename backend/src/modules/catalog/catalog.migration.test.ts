import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, test } from 'vitest';
import { createPrismaClient, initializeDatabase } from '../../db.js';
import { DEFAULT_USER_SETTINGS, serializeSettings } from '../profile/profile.schemas.js';
import { deployMigrations, prismaCli } from '../../testing/database.js';

const PROFILE_MIGRATION = '20261129073153_init_profile_session';
const prismaDirectory = fileURLToPath(new URL('../../../prisma/', import.meta.url));

test('upgrades an existing profile database without losing settings, sessions, or their CHECK constraints', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wte-catalog-upgrade-'));
  const databaseUrl = `file:${join(directory, 'upgrade.db')}`;
  const originalSchema = join(directory, 'prisma', 'schema.prisma');
  const originalMigration = join(directory, 'prisma', 'migrations', PROFILE_MIGRATION);
  const prisma = createPrismaClient(databaseUrl);
  try {
    // First run only D's actual migration, then apply the current migration history.
    await mkdir(originalMigration, { recursive: true });
    await copyFile(join(prismaDirectory, 'schema.prisma'), originalSchema);
    await copyFile(join(prismaDirectory, 'migrations', 'migration_lock.toml'), join(directory, 'prisma', 'migrations', 'migration_lock.toml'));
    await copyFile(join(prismaDirectory, 'migrations', PROFILE_MIGRATION, 'migration.sql'), join(originalMigration, 'migration.sql'));
    await deployMigrations(databaseUrl, originalSchema);
    await initializeDatabase(prisma);
    const userId = randomUUID();
    const now = new Date('2026-11-29T08:00:00.000Z');
    const user = await prisma.user.create({ data: { id: userId, createdAt: now }, select: { id: true, createdAt: true } });
    const settings = await prisma.userSetting.create({ data: { userId,
      ...serializeSettings({ ...DEFAULT_USER_SETTINGS, settings: { ...DEFAULT_USER_SETTINGS.settings, recommendationCount: 5 } }),
      updatedAt: now,
    } });
    const session = await prisma.session.create({ data: { id: randomUUID(), userId, tokenHash: 'a'.repeat(64),
      createdAt: now, expiresAt: new Date(now.getTime() + 86400000) } });
    await prisma.$disconnect();

    await deployMigrations(databaseUrl);
    await initializeDatabase(prisma);
    expect(await prisma.user.findUnique({ where: { id: userId } })).toEqual({ ...user, username: null, passwordHash: null });
    expect(await prisma.userSetting.findUnique({ where: { userId } })).toEqual(settings);
    expect(await prisma.session.findUnique({ where: { id: session.id } })).toEqual(session);
    expect(await prisma.shop.count()).toBe(0);
    expect(await prisma.dish.count()).toBe(0);
    expect(await prisma.shopListing.count()).toBe(0);
    expect(await prisma.dishListing.count()).toBe(0);
    const migrations = await prisma.$queryRaw<{ migration_name: string }[]>`
      SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name
    `;
    expect(migrations.map(({ migration_name }) => migration_name)).toEqual([
      PROFILE_MIGRATION, '20261129100000_add_catalog', '20261130160000_demo_dish_sales',
      '20261201000100_candidates_catalog_contract',
      '20261201010000_records',
      '20261215140000_candidate_quantity',
      '20261216120000_candidate_groups', '20261217120000_user_accounts',
      '20261218160000_diet_semantics', '20261218163000_semantic_budget',
      '20261225123000_dish_random_eligibility', '20261226110000_backfill_menu_taste_tags',
      '20261226120000_complete_dish_tags', '20261226130000_refine_dish_tags',
      '20261226140000_archive_legacy_catalog',
      '20261226140000_exclude_hotpot_addons',
      '20261226150000_exclude_non_tea_drinks',
      '20261226160000_restore_coffee_drinks',
      '20261226170000_add_pizza_hut',
      '20261226180000_clear_pizza_hut_home_style',
      '20261226190000_enable_meituan_dishes',
      '20261226200000_kfc_meals_and_menu_tastes',
      '20261226210000_normalize_menu_and_fees',
    ]);
    await expect(prisma.$executeRaw`
      INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at)
      VALUES (${randomUUID()}, ${userId}, ${'b'.repeat(64)}, ${now}, ${now})
    `).rejects.toThrow(/sessions_expiry_check/);
    await expect(prisma.$executeRaw`
      INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at)
      VALUES (${randomUUID()}, ${userId}, ${'short'}, ${now}, ${session.expiresAt})
    `).rejects.toThrow(/sessions_token_hash_length_check/);

    // Prisma checks supported columns/relations/indexes. Custom CHECKs/triggers are tested separately.
    await promisify(execFile)(process.execPath, [prismaCli, 'migrate', 'diff', '--from-url', databaseUrl,
      '--to-schema-datamodel', join(prismaDirectory, 'schema.prisma'), '--exit-code'], {
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });
  } finally {
    await prisma.$disconnect();
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);

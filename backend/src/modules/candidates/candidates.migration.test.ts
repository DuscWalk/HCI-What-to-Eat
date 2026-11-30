import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { NOW, LATER, db, userId } from '../../../test/support/decision.fixture.js';

test('migration upgrades a populated D database without losing identities, settings or sessions', async () => {
  await mkdir(join(process.cwd(), '.npm-cache'), { recursive: true });
  const path = join(process.cwd(), '.npm-cache', `upgrade-${randomUUID()}.db`);
  const url = `file:../.npm-cache/${path.split(/[\\/]/).at(-1)}`;
  const previous = new PrismaClient({ datasourceUrl: url });
  const cli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
  try {
    const sql = await readFile('prisma/migrations/20261129073153_init_profile_session/migration.sql', 'utf8');
    for (const statement of sql.split(';').filter((part) => part.trim())) await previous.$executeRawUnsafe(statement);
    const user = await previous.user.create({ data: { id: randomUUID(), createdAt: NOW } });
    const setting = await previous.userSetting.create({ data: { userId: user.id, preferencesJson: '{"tasteTags":[],"avoidTags":[]}',
      consentsJson: '{"history":false,"taste":false,"healthGoal":false}',
      settingsJson: '{"candidateLimit":5,"recommendationCount":3,"autoPopupAfterSeconds":null,"showRandom":true,"candidateRetention":null}' } });
    const session = await previous.session.create({ data: { id: randomUUID(), userId: user.id, tokenHash: 'a'.repeat(64), createdAt: NOW, expiresAt: LATER } });
    await previous.$disconnect();
    execFileSync(process.execPath, [cli, 'migrate', 'resolve', '--applied', '20261129073153_init_profile_session'], { env: { ...process.env, DATABASE_URL: url } });
    execFileSync(process.execPath, [cli, 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: url } });
    expect(await previous.user.findUnique({ where: { id: user.id } })).toEqual(user);
    expect(await previous.userSetting.findUnique({ where: { userId: user.id } })).toEqual(setting);
    expect(await previous.session.findUnique({ where: { id: session.id } })).toEqual(session);
    expect(await previous.candidate.count()).toBe(0);
    expect(await previous.$queryRaw`PRAGMA foreign_key_check`).toEqual([]);
  } finally { await previous.$disconnect(); await rm(path, { force: true }); }
}, 30_000);

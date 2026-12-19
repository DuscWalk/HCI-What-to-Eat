import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../app.js';
import { createPrismaClient, initializeDatabase } from '../db.js';
import { generateSessionToken, hashSessionToken, requireSession, SESSION_COOKIE_NAME, SESSION_TTL_MS } from './auth.js';
import { BODY_LIMIT_BYTES } from './http.js';
import { runSqliteWriteTransaction } from './sqliteLock.js';

const ORIGIN = 'http://localhost:5173';
const JSON_HEADERS = { origin: ORIGIN, 'content-type': 'application/json' };
const NOW = new Date('2026-11-25T08:00:00.000Z');
const CREATED_AT = new Date(NOW.getTime() - 1_000);
const EXPIRES_AT = new Date(NOW.getTime() + SESSION_TTL_MS);
const COOKIE_PATH = '/api/v1/auth-fixture';
const PRIVATE_ERROR = 'SELECT token_hash FROM sessions; /private/backend/src/app.ts password=secret';

let directory: string | undefined;
let prisma: PrismaClient;
let holder: PrismaClient;
let app: ReturnType<typeof buildApp>;
let writeAttempts = 0;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'wte-stage1-'));
  const databasePath = join(directory, 'test.db');
  await expect(access(databasePath)).rejects.toMatchObject({ code: 'ENOENT' });

  const cli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
  const databaseUrl = `file:${databasePath}`;
  await promisify(execFile)(process.execPath, [cli, 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });

  // Separate pools against one file; no SQLite busy wait hides application retries.
  const connectionUrl = `${databaseUrl}?connection_limit=1&socket_timeout=0`;
  const contender = new PrismaClient({
    datasourceUrl: connectionUrl, log: [{ emit: 'event', level: 'query' }],
  });
  contender.$on('query', (event) => {
    if (event.query === 'BEGIN IMMEDIATE') writeAttempts++;
  });
  prisma = contender;
  holder = createPrismaClient(connectionUrl);
  await initializeDatabase(holder);

  app = buildApp({
    prisma,
    allowedOrigins: [ORIGIN],
    cookieSecure: true,
    now: () => NOW,
    registerApi: async (api, deps) => {
      api.route({
        method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
        url: '/http-fixture',
        handler: async (request) => ({ data: request.body ?? null }),
      });
      api.get('/config-fixture', async () => ({ data: { cookieSecure: deps.cookieSecure } }));
      api.get('/error-fixture', async () => { throw new Error(PRIVATE_ERROR); });
      api.post('/validation-fixture', async (request) => {
        const schema = z.object({ count: z.number() }).strict();
        return { data: schema.parse(request.body) };
      });
      api.route({
        method: ['GET', 'POST'],
        url: '/auth-fixture',
        preHandler: requireSession(deps.prisma, deps.now),
        handler: async (request) => ({ data: request.auth }),
      });
      api.post('/lock-fixture', async () => {
        await runSqliteWriteTransaction(deps.prisma, async (tx) => {
          await tx.user.create({ data: { id: randomUUID() } });
        }, { maxRetries: 2, initialDelayMs: 1 });
        return { data: null };
      });
    },
  });
  await app.ready();
});

afterAll(async () => {
  try {
    await app?.close();
  } finally {
    await Promise.allSettled([prisma?.$disconnect(), holder?.$disconnect()]);
    if (directory) await rm(directory, { recursive: true, force: true });
  }
});

async function makeSession(expiresAt = EXPIRES_AT) {
  const userId = randomUUID();
  const token = generateSessionToken();
  await prisma.user.create({ data: { id: userId } });
  const session = await prisma.session.create({
    data: { id: randomUUID(), userId, tokenHash: hashSessionToken(token), createdAt: CREATED_AT, expiresAt },
  });
  return { session, token };
}

describe('initial migration', () => {
  test('deploys on an empty file with profile and catalog tables', async () => {
    const tables = await prisma.$queryRaw<{ name: string }[]>`
      SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name
    `;
    expect(tables.map(({ name }) => name)).toEqual([
      '_prisma_migrations', 'candidate_group_shops', 'candidate_groups', 'candidates', 'diet_snapshots', 'dish_listings', 'dish_semantics', 'dishes', 'record_dishes', 'records', 'semantic_budgets', 'semantic_jobs', 'sessions', 'shop_listings', 'shops', 'user_settings', 'users',
    ]);
    for (const client of [prisma, holder]) {
      const [pragma] = await client.$queryRaw<{ foreign_keys: bigint | number }[]>`PRAGMA foreign_keys`;
      expect(Number(pragma?.foreign_keys)).toBe(1);
    }
  });

  test('enforces both SQLite CHECK constraints on raw inserts', async () => {
    const { session } = await makeSession();
    const insert = (tokenHash: string, expiresAt: Date) => prisma.$executeRaw`
      INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at)
      VALUES (${randomUUID()}, ${session.userId}, ${tokenHash}, ${CREATED_AT}, ${expiresAt})
    `;
    await expect(insert('b'.repeat(64), CREATED_AT)).rejects.toMatchObject({
      code: 'P2010', meta: { code: '275', message: expect.stringContaining('sessions_expiry_check') },
    });
    await expect(insert('short', EXPIRES_AT)).rejects.toMatchObject({
      code: 'P2010', meta: { code: '275', message: expect.stringContaining('sessions_token_hash_length_check') },
    });
  });

  test('rejects duplicate token hashes', async () => {
    const { session } = await makeSession();
    await expect(prisma.session.create({
      data: { ...session, id: randomUUID() },
    })).rejects.toMatchObject({ code: 'P2002' });
  });

  test('enforces foreign keys and cascades deletion of sessions and settings', async () => {
    const { session } = await makeSession();
    const settings = { preferencesJson: '{}', consentsJson: '{}', settingsJson: '{}' };
    await expect(holder.session.create({
      data: { ...session, id: randomUUID(), userId: randomUUID(), tokenHash: 'c'.repeat(64) },
    })).rejects.toMatchObject({ code: 'P2003' });
    await expect(holder.userSetting.create({
      data: { ...settings, userId: randomUUID() },
    })).rejects.toMatchObject({ code: 'P2003' });
    await prisma.userSetting.create({ data: { ...settings, userId: session.userId } });
    await expect(holder.user.update({
      where: { id: session.userId }, data: { id: randomUUID() },
    })).rejects.toMatchObject({ code: 'P2003' });

    await holder.user.delete({ where: { id: session.userId } });
    await expect(prisma.session.findUnique({ where: { id: session.id } })).resolves.toBeNull();
    await expect(prisma.userSetting.findUnique({ where: { userId: session.userId } })).resolves.toBeNull();
  });
});

describe('common HTTP validation', () => {
  const url = '/api/v1/http-fixture';

  test.each([undefined, 'null', 'https://other.example', `${ORIGIN}/`])('rejects Origin %s', async (origin) => {
    const response = await app.inject({
      method: 'POST', url, headers: { 'content-type': 'application/json', ...(origin === undefined ? {} : { origin }) },
      payload: '{}',
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error).toMatchObject({ code: 'ORIGIN_FORBIDDEN' });
  });

  test.each(['PUT', 'PATCH', 'DELETE'] as const)('%s also requires Origin', async (method) => {
    const response = await app.inject({ method, url });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('ORIGIN_FORBIDDEN');
  });

  test.each(['POST', 'PUT', 'PATCH'] as const)('%s requires a JSON Content-Type even without a body', async (method) => {
    const response = await app.inject({ method, url, headers: { origin: ORIGIN } });
    expect(response.statusCode).toBe(415);
    expect(response.json().error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  test('rejects non-JSON media types on requests with a body', async () => {
    for (const method of ['POST', 'DELETE'] as const) {
      const response = await app.inject({
        method, url, headers: { origin: ORIGIN, 'content-type': 'text/plain' }, payload: '{}',
      });
      expect(response.statusCode).toBe(415);
      expect(response.json().error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    }
  });

  test('allows bodyless GET and DELETE without Content-Type or a dummy JSON body', async () => {
    const responses = await Promise.all([
      app.inject({ method: 'GET', url }),
      app.inject({ method: 'DELETE', url, headers: { origin: ORIGIN } }),
      app.inject({ method: 'DELETE', url, headers: { ...JSON_HEADERS, 'content-length': '0' } }),
    ]);
    for (const response of responses) {
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ data: null });
    }
  });

  test('accepts application/json with a charset parameter', async () => {
    const response = await app.inject({
      method: 'POST', url, headers: { ...JSON_HEADERS, 'content-type': 'application/json; charset=utf-8' },
      payload: '{"count":2}',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: { count: 2 } });
  });

  test('accepts exactly 65536 bytes and rejects a declared body one byte larger', async () => {
    for (const delta of [0, 1]) {
      const payload = JSON.stringify('x'.repeat(BODY_LIMIT_BYTES - 2 + delta));
      const response = await app.inject({ method: 'POST', url, headers: JSON_HEADERS, payload });
      expect(response.statusCode).toBe(delta ? 413 : 200);
      if (delta) expect(response.json().error.code).toBe('PAYLOAD_TOO_LARGE');
    }
  });

  test('limits streamed bodies without Content-Length', async () => {
    const response = await app.inject({
      method: 'POST', url, headers: { ...JSON_HEADERS, 'transfer-encoding': 'chunked' },
      payload: Readable.from(['"', Buffer.alloc(BODY_LIMIT_BYTES, 120), '"']),
    });
    expect(response.statusCode).toBe(413);
    expect(response.json().error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  test.each(['{"broken":', ''])('maps malformed or empty JSON (%j) to 400', async (payload) => {
    const response = await app.inject({ method: 'POST', url, headers: JSON_HEADERS, payload });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Invalid request.' } });
  });

  test('returns structured Zod issues without internal messages', async () => {
    const response = await app.inject({
      method: 'POST', url: '/api/v1/validation-fixture', headers: JSON_HEADERS, payload: '{"count":"2"}',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.details).toEqual([{ path: 'count', code: 'INVALID_TYPE' }]);
  });

  test('returns a fixed 500 without SQL, paths, credentials, or stack traces', async () => {
    const response = await app.inject('/api/v1/error-fixture');
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } });
  });

  test('uses the API prefix and forwards module dependencies', async () => {
    const response = await app.inject('/api/v1/config-fixture');
    expect(response.json()).toEqual({ data: { cookieSecure: true } });
    const missing = await app.inject('/config-fixture');
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('NOT_FOUND');
  });
});

describe('session authentication', () => {
  const sessionCookie = (token: string) => `${SESSION_COOKIE_NAME}=${token}`;

  test('generates 32 random bytes and hashes tokens as lowercase SHA-256 hex', () => {
    const token = generateSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(generateSessionToken()).not.toBe(token);
    expect(hashSessionToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  test('requires the correct Cookie name and rejects invalid tokens', async () => {
    const { token } = await makeSession();
    const responses = await Promise.all([
      app.inject({ url: COOKIE_PATH, headers: { authorization: `Bearer ${token}` } }),
      app.inject({ url: COOKIE_PATH, headers: { cookie: `other=${token}` } }),
      app.inject({ url: COOKIE_PATH, headers: { cookie: sessionCookie(generateSessionToken()) } }),
    ]);
    for (const response of responses) {
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe('SESSION_REQUIRED');
    }
  });

  test.each([new Date(NOW.getTime() - 1), NOW])('rejects sessions expiring at %s', async (expiresAt) => {
    const { token } = await makeSession(expiresAt);
    const response = await app.inject({ url: COOKIE_PATH, headers: { cookie: sessionCookie(token) } });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('SESSION_REQUIRED');
  });

  test('derives identity from the Cookie and ignores client-supplied user IDs', async () => {
    const { session, token } = await makeSession();
    const claimedUserId = randomUUID();
    const response = await app.inject({
      method: 'POST', url: `${COOKIE_PATH}?userId=${claimedUserId}`,
      headers: { ...JSON_HEADERS, cookie: sessionCookie(token), 'x-user-id': claimedUserId },
      payload: JSON.stringify({ userId: claimedUserId }),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: { userId: session.userId, sessionId: session.id, expiresAt: EXPIRES_AT.toISOString() },
    });
  });
});

function latch() {
  let open!: () => void;
  const ready = new Promise<void>((resolve) => { open = resolve; });
  return { ready, open };
}

describe('SQLite write transactions', () => {
  test('rolls back the entire transaction on an exception', async () => {
    const userId = randomUUID();
    const failure = new Error('rollback requested');
    await expect(runSqliteWriteTransaction(prisma, async (tx) => {
      await tx.user.create({ data: { id: userId } });
      await tx.userSetting.create({
        data: { userId, preferencesJson: '{}', consentsJson: '{}', settingsJson: '{}' },
      });
      throw failure;
    })).rejects.toBe(failure);
    await expect(holder.user.findUnique({ where: { id: userId } })).resolves.toBeNull();
    await expect(holder.userSetting.findUnique({ where: { userId } })).resolves.toBeNull();
  });

  test('retries across clients and enters the callback only after the lock is released', async () => {
    const acquired = latch();
    const release = latch();
    const attemptsBefore = writeAttempts;
    const userId = randomUUID();

    // The holder does not issue any DML: the engine itself must acquire the write lock.
    const holding = holder.$transaction(async () => {
      acquired.open();
      await release.ready;
    });
    const entered = vi.fn();
    try {
      await Promise.race([acquired.ready, holding]);
      const pending = runSqliteWriteTransaction(prisma, async (tx) => {
        // Record entry before touching the database, so a deferred BEGIN would fail this test.
        entered();
        return tx.user.create({ data: { id: userId } });
      }, { maxRetries: 10, initialDelayMs: 20 });
      const finished = Promise.allSettled([pending]);
      try {
        await vi.waitFor(() => expect(writeAttempts - attemptsBefore).toBeGreaterThanOrEqual(2), { interval: 5 });
        expect(entered).not.toHaveBeenCalled();
      } finally {
        release.open();
        await holding;
        await finished;
      }
      await expect(pending).resolves.toMatchObject({ id: userId });
      expect(entered).toHaveBeenCalledTimes(1);
      await expect(holder.user.findUnique({ where: { id: userId } })).resolves.toMatchObject({ id: userId });
    } finally {
      release.open();
      await Promise.allSettled([holding]);
    }
  });

  test('returns HTTP 503 DATABASE_BUSY after the configured retries are exhausted', async () => {
    const attemptsBefore = writeAttempts;
    await holder.$transaction(async () => {
      const response = await app.inject({
        method: 'POST', url: '/api/v1/lock-fixture', headers: JSON_HEADERS, payload: '{}',
      });
      expect(response.statusCode).toBe(503);
      expect(response.json().error.code).toBe('DATABASE_BUSY');
      expect(writeAttempts - attemptsBefore).toBe(3);
    });
  });
});

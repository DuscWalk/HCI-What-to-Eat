import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { buildApp } from '../../app.js';
import { generateSessionToken, hashSessionToken } from '../../common/auth.js';
import { createPrismaClient, initializeDatabase } from '../../db.js';
import { getTrustedProfileContext, getUserSettings, type BeforeCandidateLimitChange } from './index.js';
import { DEFAULT_USER_SETTINGS } from './profile.schemas.js';

const ORIGIN = 'http://localhost:5173';
const JSON_HEADERS = { origin: ORIGIN, 'content-type': 'application/json' };
const SESSION_URL = '/api/v1/session';
const SETTINGS_URL = '/api/v1/me/settings';
const NOW = new Date('2026-11-29T08:15:12.123Z');
const EXPIRES_AT = new Date('2026-12-29T08:15:12.123Z');
const LATER = new Date('2026-11-29T08:16:12.456Z');
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const beforeLimitChange = vi.fn<BeforeCandidateLimitChange>();
let now: Date;
let directory: string | undefined;
let databasePath: string;
let databaseUrl: string;
let prisma: PrismaClient;
let observer: PrismaClient;
let app: ReturnType<typeof buildApp>;
let writeAttempts = 0;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'wte-stage2-'));
  databasePath = join(directory, 'test.db');
  const cli = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
  await promisify(execFile)(process.execPath, [cli, 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: `file:${databasePath}` },
  });

  // Separate pools with no wait in SQLite, so retry counts reflect the transaction helper.
  databaseUrl = `file:${databasePath}?connection_limit=1&socket_timeout=0`;
  const contender = new PrismaClient({ datasourceUrl: databaseUrl, log: [{ emit: 'event', level: 'query' }] });
  contender.$on('query', ({ query }) => { if (query === 'BEGIN IMMEDIATE') writeAttempts++; });
  prisma = contender;
  observer = createPrismaClient(databaseUrl);
  await initializeDatabase(observer);
  app = buildApp({ prisma, allowedOrigins: [ORIGIN], cookieSecure: true, now: () => now,
    onBeforeCandidateLimitChange: beforeLimitChange });
  await app.ready();
});

beforeEach(async () => {
  now = NOW;
  beforeLimitChange.mockReset();
  await prisma.user.deleteMany();
});

afterAll(async () => {
  try {
    await app?.close();
  } finally {
    await Promise.allSettled([prisma?.$disconnect(), observer?.$disconnect()]);
    if (directory) await rm(directory, { recursive: true, force: true });
  }
});

function postSession(cookie?: string, instance = app) {
  return instance.inject({ method: 'POST', url: SESSION_URL, headers: { ...JSON_HEADERS, ...cookieHeader(cookie) }, payload: '{}' });
}

async function startSession(cookie?: string, instance = app) {
  const response = await postSession(cookie, instance);
  expect(response.statusCode).toBe(200);
  const header = response.headers['set-cookie'];
  if (typeof header !== 'string') throw new Error('Expected one session cookie.');
  const [pair] = header.split(';', 1);
  if (!pair?.startsWith('wte_session=')) throw new Error('Expected the wte_session cookie.');
  return { response, header, cookie: pair, token: pair.slice('wte_session='.length) };
}

function cookieHeader(cookie: string | undefined) {
  return cookie === undefined ? {} : { cookie };
}

function getSettings(cookie?: string, instance = app) {
  return instance.inject({ method: 'GET', url: SETTINGS_URL, headers: cookieHeader(cookie) });
}

function patchSettings(cookie: string | undefined, body: unknown, instance = app) {
  return instance.inject({ method: 'PATCH', url: SETTINGS_URL, headers: { ...JSON_HEADERS, ...cookieHeader(cookie) },
    payload: JSON.stringify(body) });
}

function sessionFor(token: string) {
  return prisma.session.findUniqueOrThrow({ where: { tokenHash: hashSessionToken(token) } });
}

function settingsRow(userId: string) {
  return prisma.userSetting.findUniqueOrThrow({ where: { userId } });
}

describe('POST /api/v1/session', () => {
  test('issues a fixed 30-day cookie, stores only its digest, and initializes settings', async () => {
    const { response, header, cookie, token } = await startSession();
    expect(response.json()).toEqual({ data: { expiresAt: '2026-12-29T08:15:12.123Z' } });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(header.split('; ')).toEqual(expect.arrayContaining([
      cookie, 'Path=/api/v1', 'HttpOnly', 'SameSite=Lax', 'Secure', `Expires=${EXPIRES_AT.toUTCString()}`,
    ]));
    expect(header).not.toMatch(/;\s*Domain=/i);

    const session = await prisma.session.findFirstOrThrow();
    expect(await prisma.session.count()).toBe(1);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.userSetting.count()).toBe(1);
    expect(session.id).toMatch(UUID_V4);
    expect(session.userId).toMatch(UUID_V4);
    expect(session.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(session.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(session.createdAt).toEqual(NOW);
    expect(session.expiresAt).toEqual(EXPIRES_AT);
    expect((await readFile(databasePath)).includes(Buffer.from(token))).toBe(false);
    expect(await prisma.user.findFirstOrThrow()).toEqual({ id: session.userId, createdAt: NOW, username: null, passwordHash: null });
    const row = await settingsRow(session.userId);
    expect(row.updatedAt).toEqual(NOW);
    expect({ preferences: JSON.parse(row.preferencesJson), consents: JSON.parse(row.consentsJson),
      settings: JSON.parse(row.settingsJson) }).toEqual(DEFAULT_USER_SETTINGS);
  });

  test('reuses a valid session without changing the original expiry or creating new rows', async () => {
    const original = await startSession();
    const stored = await sessionFor(original.token);
    now = LATER;
    const reused = await startSession(original.cookie);
    expect(reused.response.json()).toEqual(original.response.json());
    expect(reused.header).toBe(original.header);
    expect(await sessionFor(original.token)).toEqual(stored);
    expect(await prisma.session.count()).toBe(1);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.userSetting.count()).toBe(1);
  });

  test.each(['unknown', 'expired'])('issues a new identity for an %s cookie', async (kind) => {
    const original = await startSession();
    const invalidCookie = kind === 'expired' ? original.cookie : `wte_session=${generateSessionToken()}`;
    now = kind === 'expired' ? EXPIRES_AT : LATER;
    const renewed = await startSession(invalidCookie);
    expect(renewed.cookie).not.toBe(original.cookie);
    expect(renewed.cookie).not.toBe(invalidCookie);
    const old = await sessionFor(original.token);
    const fresh = await sessionFor(renewed.token);
    expect(fresh.userId).not.toBe(old.userId);
    expect(fresh.id).not.toBe(old.id);
    expect(fresh.createdAt).toEqual(now);
    expect(fresh.expiresAt.getTime() - now.getTime()).toBe(30 * 24 * 60 * 60 * 1000);
    expect(await prisma.session.count()).toBe(2);
    expect(await prisma.user.count()).toBe(2);
    expect(await prisma.userSetting.count()).toBe(2);
  });

  test.each(['{"unexpected":1}', '{"userId":"fake"}', '[]', 'null', '42', '"text"', 'false', ''])
    ('rejects a non-empty-object body (%s) without creating an identity', async (payload) => {
      const response = await app.inject({ method: 'POST', url: SESSION_URL, headers: JSON_HEADERS, payload });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(await prisma.user.count()).toBe(0);
    });

  test.each([undefined, 'null', 'http://other.example'])('rejects Origin %s', async (origin) => {
    const headers = { 'content-type': 'application/json', ...(origin === undefined ? {} : { origin }) };
    const response = await app.inject({ method: 'POST', url: SESSION_URL, headers, payload: '{}' });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('ORIGIN_FORBIDDEN');
    expect(await prisma.session.count()).toBe(0);
  });

  test('rejects a non-JSON Content-Type', async () => {
    const response = await app.inject({ method: 'POST', url: SESSION_URL,
      headers: { ...JSON_HEADERS, 'content-type': 'text/plain' }, payload: '{}' });
    expect(response.statusCode).toBe(415);
    expect(response.json().error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(await prisma.session.count()).toBe(0);
  });

  test('rolls back user and settings creation if the session insert fails', async () => {
    await prisma.$executeRaw`
      CREATE TRIGGER fail_profile_session BEFORE INSERT ON sessions
      BEGIN SELECT RAISE(ABORT, 'session insert failed'); END
    `;
    try {
      const response = await postSession();
      expect(response.statusCode).toBe(500);
      expect(response.json().error.code).toBe('INTERNAL_ERROR');
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(await prisma.user.count()).toBe(0);
      expect(await prisma.userSetting.count()).toBe(0);
      expect(await prisma.session.count()).toBe(0);
    } finally {
      await prisma.$executeRaw`DROP TRIGGER fail_profile_session`;
    }
  });
});

describe('/api/v1/me/settings authentication and storage', () => {
  test.each(['missing', 'unknown', 'expired'])('rejects GET and PATCH with a %s session', async (kind) => {
    const session = await startSession();
    const cookie = kind === 'missing' ? undefined : kind === 'unknown' ? `wte_session=${generateSessionToken()}` : session.cookie;
    if (kind === 'expired') now = EXPIRES_AT;
    for (const response of [await getSettings(cookie), await patchSettings(cookie, { settings: { showRandom: false } })]) {
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe('SESSION_REQUIRED');
    }
    expect(await prisma.session.count()).toBe(1);
  });

  test('returns the complete technical defaults and no storage or identity fields', async () => {
    const { cookie } = await startSession();
    const response = await getSettings(cookie);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: {
      preferences: { tasteWeights: {} },
      consents: { history: false, taste: false, healthGoal: false },
      settings: { candidateLimit: 5, groupLimit: 5, recommendationCount: 3, autoPopupAfterSeconds: null,
        showRandom: true, candidateRetention: null },
    } });
  });

  test('merges leaves, replaces the weight map, and persists across app restart', async () => {
    const openApp = () => buildApp({ databaseUrl, now: () => now });
    let instance = openApp();
    try {
      const { header, cookie, token } = await startSession(undefined, instance);
      expect(header).not.toMatch(/;\s*Secure\b/i);
      const first = await patchSettings(cookie, {
        preferences: { tasteWeights: { old: 100 } },
        consents: { history: true, taste: true },
        settings: { candidateLimit: 7, recommendationCount: 4 },
      }, instance);
      expect(first.statusCode).toBe(200);

      now = LATER;
      const response = await patchSettings(cookie, {
        preferences: { tasteWeights: { spicy: 90, mild: 0, fresh: 50 } },
        consents: { taste: false, healthGoal: true },
        settings: { autoPopupAfterSeconds: 90, showRandom: false },
      }, instance);
      const expected = { data: {
        preferences: { tasteWeights: { spicy: 90, mild: 0, fresh: 50 } },
        consents: { history: true, taste: false, healthGoal: true },
        settings: { candidateLimit: 7, groupLimit: 5, recommendationCount: 4, autoPopupAfterSeconds: 90,
          showRandom: false, candidateRetention: null },
      } };
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(expected);
      expect((await getSettings(cookie, instance)).json()).toEqual(expected);
      expect((await settingsRow((await sessionFor(token)).userId)).updatedAt).toEqual(LATER);

      await instance.close();
      instance = openApp();
      const reloaded = await getSettings(cookie, instance);
      expect(reloaded.statusCode).toBe(200);
      expect(reloaded.json()).toEqual(expected);
    } finally {
      await instance.close();
    }
  });

  test('isolates cookies and rejects claimed user IDs in bodies and query strings', async () => {
    const a = await startSession();
    const b = await startSession();
    const userB = (await sessionFor(b.token)).userId;
    const expectedA = { ...DEFAULT_USER_SETTINGS, settings: { ...DEFAULT_USER_SETTINGS.settings, showRandom: false } };
    const expectedB = { ...DEFAULT_USER_SETTINGS, consents: { ...DEFAULT_USER_SETTINGS.consents, history: true } };
    expect((await patchSettings(a.cookie, { settings: { showRandom: false } })).json()).toEqual({ data: expectedA });
    expect((await patchSettings(b.cookie, { consents: { history: true } })).json()).toEqual({ data: expectedB });

    const spoofedPatch = await patchSettings(a.cookie, { userId: userB, settings: { candidateLimit: 2 } });
    const spoofedGet = await app.inject({ url: `${SETTINGS_URL}?userId=${userB}`, headers: { cookie: a.cookie } });
    for (const response of [spoofedPatch, spoofedGet]) {
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    }
    expect((await getSettings(a.cookie)).json()).toEqual({ data: expectedA });
    expect((await getSettings(b.cookie)).json()).toEqual({ data: expectedB });
  });

  test('returns NOT_FOUND rather than synthesizing settings for a missing row', async () => {
    const { cookie, token } = await startSession();
    const { userId } = await sessionFor(token);
    await prisma.userSetting.delete({ where: { userId } });
    const response = await getSettings(cookie);
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('NOT_FOUND');
    await expect(getUserSettings(prisma, userId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test.each([
    ['malformed JSON', { preferencesJson: '{private-data' }],
    ['invalid preference shape', { preferencesJson: '{"tasteTags":[" spicy"],"avoidTags":[]}' }],
    ['duplicate preferences', { preferencesJson: '{"tasteTags":["spicy","spicy"],"avoidTags":[]}' }],
    ['a legacy taste at both levels', { preferencesJson: '{"tasteTags":["spicy"],"lessTasteTags":["spicy"],"avoidTags":[]}' }],
    ['an out-of-range weight', { preferencesJson: '{"tasteWeights":{"spicy":101},"avoidTags":[]}' }],
    ['weights mixed with legacy tags', { preferencesJson: '{"tasteWeights":{},"tasteTags":[],"avoidTags":[]}' }],
    ['missing consent fields', { consentsJson: '{"history":false}' }],
    ['unconfigured stored policy', { settingsJson: JSON.stringify({ ...DEFAULT_USER_SETTINGS.settings, candidateRetention: 'DAY' }) }],
  ])('does not expose or overwrite %s in the database', async (_name, data) => {
    const { cookie, token } = await startSession();
    const { userId } = await sessionFor(token);
    const corrupt = await prisma.userSetting.update({ where: { userId }, data });
    for (const response of [await getSettings(cookie), await patchSettings(cookie, { settings: { candidateLimit: 2 } })]) {
      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } });
    }
    await expect(getTrustedProfileContext(prisma, userId)).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
    expect(await settingsRow(userId)).toEqual(corrupt);
  });
});

describe('PATCH /api/v1/me/settings validation', () => {
  test.each([
    ['empty root', {}],
    ['empty settings object', { settings: {} }],
    ['empty groups', { preferences: {}, consents: {}, settings: {} }],
    ['array root', []],
    ['null root', null],
    ['null group', { preferences: null }],
    ['unknown root property', { unknown: true, settings: { showRandom: false } }],
    ['claimed identity', { userId: 'fake', settings: { showRandom: false } }],
    ['unknown preference property', { preferences: { tasteWeights: { hot: 100 }, unknown: true } }],
    ['legacy taste tags', { preferences: { tasteTags: ['hot'] } }],
    ['legacy less-taste tags', { preferences: { lessTasteTags: ['hot'] } }],
    ['unknown consent property', { consents: { taste: true, extra: false } }],
    ['unsupported health field', { settings: { healthGoalCalories: 2000, showRandom: false } }],
    ['retired avoid list', { preferences: { avoidTags: ['香菜'] } }],
    ['retired empty avoid list', { preferences: { avoidTags: [] } }],
    ['retired avoid list beside weights', { preferences: { tasteWeights: { 辣: 80 }, avoidTags: [] } }],
    ['empty taste name', { preferences: { tasteWeights: { '': 80 } } }],
    ['untrimmed taste name', { preferences: { tasteWeights: { ' 辣 ': 80 } } }],
    ['taste name longer than 32 characters', { preferences: { tasteWeights: { ['x'.repeat(33)]: 80 } } }],
    ['weight above 100', { preferences: { tasteWeights: { 辣: 101 } } }],
    ['negative weight', { preferences: { tasteWeights: { 辣: -1 } } }],
    ['fractional weight', { preferences: { tasteWeights: { 辣: 50.5 } } }],
    ['string weight', { preferences: { tasteWeights: { 辣: '80' } } }],
    ['more than 20 weighted tastes', { preferences: { tasteWeights: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`t${i}`, 80])) } }],
    ['array weights', { preferences: { tasteWeights: [] } }],
    ['null weights', { preferences: { tasteWeights: null } }],
    ['null consent', { consents: { healthGoal: null } }],
    ['coercible consent', { consents: { history: 'true' } }],
    ['null random visibility', { settings: { showRandom: null } }],
    ['coercible random visibility', { settings: { showRandom: 1 } }],
    ['candidate limit below minimum', { settings: { candidateLimit: 0 } }],
    ['candidate limit above maximum', { settings: { candidateLimit: 21 } }],
    ['fractional candidate limit', { settings: { candidateLimit: 1.5 } }],
    ['null candidate limit', { settings: { candidateLimit: null } }],
    ['coercible candidate limit', { settings: { candidateLimit: '5' } }],
    ['recommendation count below minimum', { settings: { recommendationCount: 0 } }],
    ['recommendation count above maximum', { settings: { recommendationCount: 6 } }],
    ['fractional recommendation count', { settings: { recommendationCount: 3.5 } }],
    ['null recommendation count', { settings: { recommendationCount: null } }],
    ['popup timing below minimum', { settings: { autoPopupAfterSeconds: 9 } }],
    ['popup timing above maximum', { settings: { autoPopupAfterSeconds: 3601 } }],
    ['fractional popup timing', { settings: { autoPopupAfterSeconds: 10.5 } }],
    ['coercible popup timing', { settings: { autoPopupAfterSeconds: '10' } }],
    ['policy accompanied by an invalid field', { settings: { candidateRetention: 'MEAL', candidateLimit: 21 } }],
    ['policy accompanied by an unknown field', { settings: { candidateRetention: 'DAY' }, consents: { extra: true } }],
  ])('rejects %s without changing the row', async (_label, payload) => {
    const { cookie, token } = await startSession();
    const { userId } = await sessionFor(token);
    const original = await settingsRow(userId);
    now = LATER;
    const response = await patchSettings(cookie, payload);
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_ERROR');
    expect(await settingsRow(userId)).toEqual(original);
  });

  test.each([
    ['liked and less-liked tastes', '{"tasteTags":["清淡","香辣"],"lessTasteTags":["甜口"],"avoidTags":["香菜"]}',
      { 清淡: 100, 香辣: 100, 甜口: 0 }],
    ['liked tastes from before less-tastes', '{"tasteTags":["清淡"],"avoidTags":["香菜"]}', { 清淡: 100 }],
    ['weights with a retired avoid list', '{"tasteWeights":{"清淡":70},"avoidTags":["香菜"]}', { 清淡: 70 }],
    ['a malformed retired avoid list', '{"tasteWeights":{},"avoidTags":[1," x "]}', {}],
  ])('reads %s saved by an older version and rewrites the row on the next save', async (_name, preferencesJson, tasteWeights) => {
    const { cookie, token } = await startSession();
    const { userId } = await sessionFor(token);
    await prisma.userSetting.update({ where: { userId }, data: { preferencesJson } });
    expect((await getSettings(cookie)).json().data.preferences).toEqual({ tasteWeights });
    const saved = await patchSettings(cookie, { consents: { taste: true } });
    expect(saved.json().data.preferences).toEqual({ tasteWeights });
    expect(await getTrustedProfileContext(prisma, userId)).toMatchObject({ authorizedPreferences: { tasteWeights } });
    expect(JSON.parse((await settingsRow(userId)).preferencesJson)).toEqual({ tasteWeights });
  });

  test('replaces the whole weight map, so a taste left out returns to the default', async () => {
    const { cookie } = await startSession();
    const weights = async (tasteWeights: Record<string, number>) =>
      (await patchSettings(cookie, { preferences: { tasteWeights } })).json().data.preferences.tasteWeights;
    expect(await weights({ 清淡: 80, 香辣: 0 })).toEqual({ 清淡: 80, 香辣: 0 });
    expect(await weights({ 清淡: 100 })).toEqual({ 清淡: 100 });
    expect(await weights({})).toEqual({});
  });

  test('accepts inclusive limits and nullable popup timing', async () => {
    const { cookie } = await startSession();
    const tags = Array.from({ length: 20 }, (_, index) => String(index).repeat(16).padEnd(32, 'x'));
    const tasteWeights = Object.fromEntries(tags.map((tag, index) => [tag, index % 2 ? 100 : 0]));
    const low = await patchSettings(cookie, { preferences: { tasteWeights },
      settings: { candidateLimit: 1, recommendationCount: 1, autoPopupAfterSeconds: 10 } });
    expect(low.statusCode).toBe(200);
    expect(low.json().data).toMatchObject({ preferences: { tasteWeights },
      settings: { candidateLimit: 1, recommendationCount: 1, autoPopupAfterSeconds: 10 } });

    const high = await patchSettings(cookie, { settings: { candidateLimit: 20, recommendationCount: 5, autoPopupAfterSeconds: 3600 } });
    expect(high.statusCode).toBe(200);
    expect(high.json().data.settings).toMatchObject({ candidateLimit: 20, recommendationCount: 5, autoPopupAfterSeconds: 3600 });

    const cleared = await patchSettings(cookie, { settings: { autoPopupAfterSeconds: null } });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().data).toMatchObject({
      settings: { candidateLimit: 20, recommendationCount: 5, autoPopupAfterSeconds: null } });
  });

  test.each([['MEAL'], ['DAY'], [''], [0], [true], [{}], [[]]])('rejects non-null candidateRetention %j atomically', async (candidateRetention) => {
    const { cookie, token } = await startSession();
    const { userId } = await sessionFor(token);
    const original = await settingsRow(userId);
    now = LATER;
    const response = await patchSettings(cookie, { settings: { candidateRetention, candidateLimit: 2 } });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('CANDIDATE_POLICY_PENDING');
    expect(await settingsRow(userId)).toEqual(original);
    expect(beforeLimitChange).not.toHaveBeenCalled();
  });

  test('accepts candidateRetention: null as a supplied leaf', async () => {
    const { cookie, token } = await startSession();
    const { userId } = await sessionFor(token);
    now = LATER;
    const response = await patchSettings(cookie, { settings: { candidateRetention: null } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: DEFAULT_USER_SETTINGS });
    expect((await settingsRow(userId)).updatedAt).toEqual(LATER);
  });
});

describe('profile cross-module collaboration', () => {
  test('runs a limit change hook in the same transaction before lowering the limit', async () => {
    const { cookie, token } = await startSession();
    const { userId } = await sessionFor(token);
    now = LATER;
    beforeLimitChange.mockImplementation(async (tx, change) => {
      expect(change).toEqual({ userId, previousLimit: 5, nextLimit: 2, now: LATER });
      expect((await getUserSettings(tx, userId)).settings.candidateLimit).toBe(5);
      await tx.user.update({ where: { id: userId }, data: { createdAt: change.now } });
      expect((await observer.user.findUniqueOrThrow({ where: { id: userId } })).createdAt).toEqual(NOW);
    });
    const response = await patchSettings(cookie, { settings: { candidateLimit: 2 } });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.settings.candidateLimit).toBe(2);
    expect(beforeLimitChange).toHaveBeenCalledTimes(1);
    expect((await observer.user.findUniqueOrThrow({ where: { id: userId } })).createdAt).toEqual(LATER);
    expect((await getUserSettings(observer, userId)).settings.candidateLimit).toBe(2);

    const unchanged = await patchSettings(cookie, { settings: { candidateLimit: 2, showRandom: false } });
    expect(unchanged.statusCode).toBe(200);
    expect(beforeLimitChange).toHaveBeenCalledTimes(1);
  });

  test('rolls back the hook writes and the multi-field patch if the hook throws', async () => {
    const { cookie, token } = await startSession();
    const { userId } = await sessionFor(token);
    const original = await settingsRow(userId);
    now = LATER;
    beforeLimitChange.mockImplementation(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { createdAt: LATER } });
      expect((await tx.user.findUniqueOrThrow({ where: { id: userId } })).createdAt).toEqual(LATER);
      throw new Error('hook failed');
    });
    const response = await patchSettings(cookie, { settings: { candidateLimit: 2 }, consents: { taste: true } });
    expect(response.statusCode).toBe(500);
    expect(response.json().error.code).toBe('INTERNAL_ERROR');
    expect(beforeLimitChange).toHaveBeenCalledTimes(1);
    expect(await settingsRow(userId)).toEqual(original);
    expect((await observer.user.findUniqueOrThrow({ where: { id: userId } })).createdAt).toEqual(NOW);
  });

  test('revoking authorization preserves preferences but gates trusted context and history loading', async () => {
    const { cookie, token } = await startSession();
    const { userId } = await sessionFor(token);
    const preferences = { tasteWeights: { spicy: 100, sweet: 0 } };
    const enabled = await patchSettings(cookie, { preferences, consents: { taste: true, history: true } });
    expect(enabled.statusCode).toBe(200);
    expect(await getTrustedProfileContext(prisma, userId)).toEqual({ userId,
      consents: { history: true, taste: true, healthGoal: false },
      settings: DEFAULT_USER_SETTINGS.settings, authorizedPreferences: preferences });
    const before = await settingsRow(userId);

    const revoked = await patchSettings(cookie, { consents: { taste: false, history: false } });
    expect(revoked.statusCode).toBe(200);
    expect((await settingsRow(userId)).preferencesJson).toBe(before.preferencesJson);
    expect((await getSettings(cookie)).json().data.preferences).toEqual(preferences);
    expect(await getTrustedProfileContext(prisma, userId)).toEqual({ userId,
      consents: { history: false, taste: false, healthGoal: false },
      settings: DEFAULT_USER_SETTINGS.settings, authorizedPreferences: { tasteWeights: {} } });
  });

  test('returns DATABASE_BUSY after exhausting write retries across connections', async () => {
    const { cookie, token } = await startSession();
    const { userId } = await sessionFor(token);
    const original = await settingsRow(userId);
    now = LATER;
    await observer.$transaction(async () => {
      const attemptsBefore = writeAttempts;
      const response = await patchSettings(cookie, { settings: { candidateLimit: 3 } });
      expect(response.statusCode).toBe(503);
      expect(response.json().error.code).toBe('DATABASE_BUSY');
      expect(writeAttempts - attemptsBefore).toBe(4);
      expect(beforeLimitChange).not.toHaveBeenCalled();
    });
    expect(await settingsRow(userId)).toEqual(original);
  });
});

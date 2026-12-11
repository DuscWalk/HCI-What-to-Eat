import { createHash, randomBytes } from 'node:crypto';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import type { PrismaClient } from '@prisma/client';
import { ApiError } from './errors.js';
import { registerRecords } from './modules/records/records.controller.js';

declare module 'fastify' { interface FastifyRequest { userId: string } }
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Minimal A/D integration host; replace with their shared bootstrap/session module on merge. */
export async function createApp(db: PrismaClient, origin = 'http://localhost:5173') {
  const app = Fastify({ bodyLimit: 64 * 1024, ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } });
  await app.register(cookie);
  app.decorateRequest('userId', '');
  app.addHook('onRequest', async req => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin !== origin) {
      throw new ApiError(403, 'ORIGIN_FORBIDDEN', '请求来源不受允许');
    }
    const token = req.cookies.wte_session;
    const session = token && /^[A-Za-z0-9_-]{43}$/.test(token)
      ? await db.session.findUnique({ where: { tokenHash: hash(token) } }) : null;
    if (session && session.expiresAt > new Date()) req.userId = session.userId;
    if (req.routeOptions.url !== '/api/v1/session' && !req.userId) {
      throw new ApiError(401, 'SESSION_REQUIRED', '会话已失效，请刷新页面重新开始');
    }
  });
  // Query numbers arrive as strings; body booleans/strings remain strictly typed.
  app.addHook('preValidation', async req => {
    const query = req.query as Record<string, unknown>;
    for (const key of ['page', 'pageSize']) {
      if (typeof query[key] === 'string' && /^\d+$/.test(query[key])) query[key] = Number(query[key]);
    }
  });
  app.setErrorHandler<{ validation?: unknown; statusCode?: number } & Error>((error, _req, reply) => {
    const status = error instanceof ApiError ? error.status : error.validation ? 400 : (error.statusCode ?? 500);
    const code = error instanceof ApiError ? error.code : status === 400 ? 'VALIDATION_ERROR' : status === 413 ? 'PAYLOAD_TOO_LARGE' : status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : status === 404 ? 'NOT_FOUND' : 'INTERNAL_ERROR';
    if (status >= 500) app.log.error(error);
    reply.code(status).send({ error: { code, message: error instanceof ApiError ? error.message : status >= 500 ? '服务器暂时无法处理请求' : '请求格式不符合接口约定' } });
  });
  app.post('/api/v1/session', { schema: { body: { type: 'object', additionalProperties: false } } }, async (req, reply) => {
    if (req.userId) {
      const session = await db.session.findUniqueOrThrow({ where: { tokenHash: hash(req.cookies.wte_session!) } });
      return { data: { expiresAt: session.expiresAt.toISOString() } };
    }
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await db.user.create({ data: {
      sessions: { create: { tokenHash: hash(token), expiresAt } },
      settings: { create: {
        preferencesJson: JSON.stringify({ tasteTags: [], avoidTags: [] }),
        consentsJson: JSON.stringify({ history: false, taste: false, healthGoal: false }),
        settingsJson: JSON.stringify({ candidateLimit: 5, recommendationCount: 3, autoPopupAfterSeconds: null, showRandom: true, candidateRetention: null }),
      } },
    } });
    reply.setCookie('wte_session', token, { httpOnly: true, sameSite: 'lax', secure: origin.startsWith('https:'), path: '/api/v1', expires: expiresAt });
    return { data: { expiresAt: expiresAt.toISOString() } };
  });
  registerRecords(app, db);
  return app;
}

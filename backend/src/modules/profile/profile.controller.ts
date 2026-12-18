import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireSession, SESSION_COOKIE_NAME } from '../../common/auth.js';
import { AppError } from '../../common/errors.js';
import { accountCredentialsSchema, sessionBodySchema, settingsPatchSchema, type DerivedTastePreferences, type SessionResponseDTO, type SettingsDTO, type SettingsResponseDTO } from './profile.schemas.js';
import { currentAccount, loginAccount, registerAccount, revokeAccountSession } from './account.service.js';
import { createOrReuseSession, getUserSettings, patchUserSettings, type BeforeCandidateLimitChange } from './profile.service.js';

export type DerivedTasteLoader = (input: {
  prisma: PrismaClient; userId: string; now: Date; settings: SettingsDTO;
}) => Promise<DerivedTastePreferences | undefined>;

type ProfileControllerOptions = {
  prisma: PrismaClient;
  cookieSecure: boolean;
  now: () => Date;
  onBeforeCandidateLimitChange?: BeforeCandidateLimitChange;
  loadDerivedTaste?: DerivedTasteLoader;
};

const emptyQuerySchema = z.object({}).strict();
function sessionUserId(request: FastifyRequest): string {
  if (!request.auth) throw new AppError('SESSION_REQUIRED');
  return request.auth.userId;
}

export const profileController: FastifyPluginAsync<ProfileControllerOptions> = async (app, options) => {
  const { prisma, cookieSecure, now, onBeforeCandidateLimitChange, loadDerivedTaste } = options;
  const preHandler = requireSession(prisma, now);
  const attachDerived = async (userId: string, settings: SettingsDTO, at: Date): Promise<SettingsResponseDTO> => {
    if (!settings.consents.history || !loadDerivedTaste) return settings;
    const derived = await loadDerivedTaste({ prisma, userId, now: at, settings });
    return derived && derived.historyRecordCount > 0 ? { ...settings, derived } : settings;
  };
  const cookieOptions = { httpOnly: true, sameSite: 'lax' as const, path: '/api/v1', secure: cookieSecure };
  const replyWithSession = (reply: FastifyReply, session: { token: string; expiresAt: Date }, data: unknown) =>
    reply.header('Cache-Control', 'no-store').setCookie(SESSION_COOKIE_NAME, session.token, {
      ...cookieOptions, expires: session.expiresAt,
    }).send({ data });

  app.get('/auth/me', async (request, reply) => {
    const data = await currentAccount(prisma, request.cookies[SESSION_COOKIE_NAME], now());
    return reply.header('Cache-Control', 'no-store').send({ data });
  });

  app.post('/auth/register', async (request, reply) => {
    const credentials = accountCredentialsSchema.parse(request.body);
    const { account, session } = await registerAccount(prisma, credentials, now());
    return replyWithSession(reply.code(201), session, account);
  });

  app.post('/auth/login', async (request, reply) => {
    const credentials = accountCredentialsSchema.parse(request.body);
    const { account, session } = await loginAccount(prisma, credentials, now());
    return replyWithSession(reply, session, account);
  });

  app.delete('/auth/session', async (request, reply) => {
    await revokeAccountSession(prisma, request.cookies[SESSION_COOKIE_NAME]);
    return reply.clearCookie(SESSION_COOKIE_NAME, cookieOptions).code(204).send();
  });

  app.post('/session', async (request, reply) => {
    emptyQuerySchema.parse(request.query);
    sessionBodySchema.parse(request.body);
    const result = await createOrReuseSession(prisma, { existingToken: request.cookies[SESSION_COOKIE_NAME], now: now() });
    const data: SessionResponseDTO = { expiresAt: result.expiresAt.toISOString() };
    return replyWithSession(reply, result, data);
  });

  app.get('/me/settings', { preHandler }, async (request) => {
    emptyQuerySchema.parse(request.query);
    const userId = sessionUserId(request);
    const at = now();
    return { data: await attachDerived(userId, await getUserSettings(prisma, userId), at) };
  });

  app.patch('/me/settings', { preHandler }, async (request) => {
    emptyQuerySchema.parse(request.query);
    const patch = settingsPatchSchema.parse(request.body);
    const userId = sessionUserId(request);
    const at = now();
    const updated = await patchUserSettings(prisma, userId, patch, { now: at, onBeforeCandidateLimitChange });
    return { data: await attachDerived(userId, updated, at) };
  });
};

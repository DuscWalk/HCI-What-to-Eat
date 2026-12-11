import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireSession, SESSION_COOKIE_NAME } from '../../common/auth.js';
import { AppError } from '../../common/errors.js';
import { sessionBodySchema, settingsPatchSchema, type SessionResponseDTO } from './profile.schemas.js';
import { createOrReuseSession, getUserSettings, patchUserSettings, type BeforeCandidateLimitChange } from './profile.service.js';

type ProfileControllerOptions = {
  prisma: PrismaClient;
  cookieSecure: boolean;
  now: () => Date;
  onBeforeCandidateLimitChange?: BeforeCandidateLimitChange;
};

const emptyQuerySchema = z.object({}).strict();

function sessionUserId(request: FastifyRequest): string {
  if (!request.auth) throw new AppError('SESSION_REQUIRED');
  return request.auth.userId;
}

export const profileController: FastifyPluginAsync<ProfileControllerOptions> = async (app, options) => {
  const { prisma, cookieSecure, now, onBeforeCandidateLimitChange } = options;
  const preHandler = requireSession(prisma, now);

  app.post('/session', async (request, reply) => {
    emptyQuerySchema.parse(request.query);
    sessionBodySchema.parse(request.body);
    const result = await createOrReuseSession(prisma, { existingToken: request.cookies[SESSION_COOKIE_NAME], now: now() });
    const data: SessionResponseDTO = { expiresAt: result.expiresAt.toISOString() };
    return reply.setCookie(SESSION_COOKIE_NAME, result.token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/api/v1',
      secure: cookieSecure,
      expires: result.expiresAt,
    }).send({ data });
  });

  app.get('/me/settings', { preHandler }, async (request) => {
    emptyQuerySchema.parse(request.query);
    return { data: await getUserSettings(prisma, sessionUserId(request)) };
  });

  app.patch('/me/settings', { preHandler }, async (request) => {
    emptyQuerySchema.parse(request.query);
    const patch = settingsPatchSchema.parse(request.body);
    return { data: await patchUserSettings(prisma, sessionUserId(request), patch, { now: now(), onBeforeCandidateLimitChange }) };
  });
};

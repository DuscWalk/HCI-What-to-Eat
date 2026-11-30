import cookie from '@fastify/cookie';
import type { PrismaClient } from '@prisma/client';
import fastify, { type FastifyPluginAsync } from 'fastify';
import { registerErrorHandling } from './common/errors.js';
import { BODY_LIMIT_BYTES, registerHttpValidation } from './common/http.js';
import { createPrismaClient, initializeDatabase } from './db.js';
import { profileController } from './modules/profile/profile.controller.js';
import type { BeforeCandidateLimitChange } from './modules/profile/index.js';
import { candidatesController, normalizeCandidateExpiry, type CandidateCatalog } from './modules/candidates/index.js';
import { selectionsController, type SelectionCatalog, type SelectionRecords } from './modules/selections/index.js';

type ApiDependencies = {
  prisma: PrismaClient;
  cookieSecure: boolean;
  now: () => Date;
};

export type BuildAppOptions = Partial<ApiDependencies> & {
  databaseUrl?: string;
  allowedOrigins?: readonly string[];
  registerApi?: FastifyPluginAsync<ApiDependencies>;
  onBeforeCandidateLimitChange?: BeforeCandidateLimitChange;
  candidates?: { catalog: CandidateCatalog };
  selections?: { catalog: SelectionCatalog; records: SelectionRecords };
};

export function buildApp(options: BuildAppOptions = {}) {
  const prisma = options.prisma ?? createPrismaClient(options.databaseUrl);
  const app = fastify({ bodyLimit: BODY_LIMIT_BYTES, logger: false });
  const allowedOrigins = options.allowedOrigins ?? ['http://localhost:5173'];

  app.register(cookie);
  app.decorateRequest('auth', null);
  registerHttpValidation(app, allowedOrigins);
  registerErrorHandling(app);
  app.addHook('onReady', () => initializeDatabase(prisma));
  if (!options.prisma) app.addHook('onClose', () => prisma.$disconnect());

  const apiOptions = {
    prefix: '/api/v1',
    prisma,
    cookieSecure: options.cookieSecure ?? false,
    now: options.now ?? (() => new Date()),
  };
  const onBeforeCandidateLimitChange: BeforeCandidateLimitChange | undefined = options.candidates
    ? async (tx, change) => {
      await normalizeCandidateExpiry(tx, change.userId, change.now);
      await options.onBeforeCandidateLimitChange?.(tx, change);
    }
    : options.onBeforeCandidateLimitChange;
  app.register(profileController, { ...apiOptions, onBeforeCandidateLimitChange });
  if (options.candidates) app.register(candidatesController, { ...apiOptions, ...options.candidates });
  if (options.selections) app.register(selectionsController, { ...apiOptions, ...options.selections });
  if (options.registerApi) app.register(options.registerApi, apiOptions);
  return app;
}

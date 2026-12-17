import cookie from '@fastify/cookie';
import type { PrismaClient } from '@prisma/client';
import fastify, { type FastifyPluginAsync } from 'fastify';
import { registerErrorHandling } from './common/errors.js';
import { BODY_LIMIT_BYTES, registerHttpValidation } from './common/http.js';
import { createPrismaClient, initializeDatabase } from './db.js';
import { catalogController, type CatalogDiagnostics } from './modules/catalog/index.js';
import { candidatesController, createCandidateCatalog, normalizeCandidateExpiry, type CandidateCatalog } from './modules/candidates/index.js';
import { selectionsController, createSelectionCatalog, type SelectionCatalog, type SelectionRecords } from './modules/selections/index.js';
import { profileController } from './modules/profile/profile.controller.js';
import type { BeforeCandidateLimitChange } from './modules/profile/index.js';
import { recommendationController, type RecommendationHistoryLoader, type RecommendationPolicy } from './modules/recommendation/index.js';
import { validatePolicy } from './modules/recommendation/recommendation.policy.js';
import { recordsController } from './modules/records/records.controller.js';
import { selectionRecords, loadRecommendationHistory } from './modules/records/records.service.js';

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
  candidates?: false | { catalog?: CandidateCatalog };
  selections?: { catalog?: SelectionCatalog; records: SelectionRecords };
  diagnoseInvalidOffer?: CatalogDiagnostics;
  loadRecommendationHistory?: RecommendationHistoryLoader;
  recommendationPolicy?: RecommendationPolicy;
};

export function buildApp(options: BuildAppOptions = {}) {
  if (options.recommendationPolicy) validatePolicy(options.recommendationPolicy);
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
  const candidateCatalog = options.candidates === false ? null
    : options.candidates?.catalog ?? createCandidateCatalog(options.diagnoseInvalidOffer);
  const onBeforeCandidateLimitChange: BeforeCandidateLimitChange | undefined = candidateCatalog
    ? async (tx, change) => {
      await normalizeCandidateExpiry(tx, change.userId, change.now);
      await options.onBeforeCandidateLimitChange?.(tx, change);
    }
    : options.onBeforeCandidateLimitChange;
  app.register(profileController, { ...apiOptions, onBeforeCandidateLimitChange });
  if (candidateCatalog) app.register(candidatesController, { ...apiOptions, catalog: candidateCatalog });
  app.register(recordsController, apiOptions);
  app.register(selectionsController, { ...apiOptions,
    catalog: options.selections?.catalog ?? createSelectionCatalog(), records: options.selections?.records ?? selectionRecords,
  });
  const recommendationHistory = options.loadRecommendationHistory ?? loadRecommendationHistory;
  app.register(catalogController, { ...apiOptions, diagnoseInvalidOffer: options.diagnoseInvalidOffer, loadRecommendationHistory: recommendationHistory });
  app.register(recommendationController, { ...apiOptions,
    diagnoseInvalidOffer: options.diagnoseInvalidOffer,
    loadRecommendationHistory: recommendationHistory,
    recommendationPolicy: options.recommendationPolicy,
  });
  if (options.registerApi) app.register(options.registerApi, apiOptions);
  return app;
}

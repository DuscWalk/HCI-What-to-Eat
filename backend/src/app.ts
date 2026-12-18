import cookie from '@fastify/cookie';
import type { PrismaClient } from '@prisma/client';
import fastify, { type FastifyPluginAsync } from 'fastify';
import { registerErrorHandling } from './common/errors.js';
import { BODY_LIMIT_BYTES, registerHttpValidation } from './common/http.js';
import { createPrismaClient, initializeDatabase } from './db.js';
import { catalogController, type CatalogDiagnostics } from './modules/catalog/index.js';
import { candidatesController, createCandidateCatalog, normalizeCandidateExpiry, type CandidateCatalog } from './modules/candidates/index.js';
import { selectionsController, createSelectionCatalog, type SelectionCatalog, type SelectionRecords } from './modules/selections/index.js';
import { profileController, type DerivedTasteLoader } from './modules/profile/profile.controller.js';
import type { BeforeCandidateLimitChange } from './modules/profile/index.js';
import { buildDerivedTastePreferences, computeHistoryTasteDeltas, recommendationController, type RecommendationHistoryLoader, type RecommendationPolicy } from './modules/recommendation/index.js';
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
  const recommendationHistory = options.loadRecommendationHistory ?? loadRecommendationHistory;
  const loadDerivedTaste: DerivedTasteLoader = async ({ prisma: db, userId, now, settings }) => {
    const records = await recommendationHistory({ tx: db, userId, now });
    const eligible = records.filter((record) => record.userId === userId && record.deletedAt === null
      && record.useForRecommendation && record.occurredAt <= now
      && (record.kind === 'SELECTED' || record.kind === 'PREVIOUSLY_ORDERED'));
    if (!eligible.length) return undefined;
    const dishIds = [...new Set(eligible.flatMap((record) => record.dishIds ?? (record.dishId ? [record.dishId] : [])))];
    if (!dishIds.length) return undefined;
    const dishes = await db.dish.findMany({ where: { id: { in: dishIds } }, select: { id: true, tasteTagsJson: true } });
    const dishTagsById = new Map<string, readonly string[] | null>();
    for (const dish of dishes) {
      if (!dish.tasteTagsJson) { dishTagsById.set(dish.id, null); continue; }
      try {
        const parsed: unknown = JSON.parse(dish.tasteTagsJson);
        dishTagsById.set(dish.id, Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === 'string') : null);
      } catch {
        dishTagsById.set(dish.id, null);
      }
    }
    const { historyRecordCount, historyDeltas } = computeHistoryTasteDeltas(eligible, dishTagsById, now);
    if (!historyRecordCount) return undefined;
    return buildDerivedTastePreferences(settings.preferences.tasteWeights, historyRecordCount, historyDeltas);
  };
  app.register(profileController, { ...apiOptions, onBeforeCandidateLimitChange, loadDerivedTaste });
  if (candidateCatalog) app.register(candidatesController, { ...apiOptions, catalog: candidateCatalog });
  app.register(recordsController, apiOptions);
  app.register(selectionsController, { ...apiOptions,
    catalog: options.selections?.catalog ?? createSelectionCatalog(), records: options.selections?.records ?? selectionRecords,
  });
  app.register(catalogController, { ...apiOptions, diagnoseInvalidOffer: options.diagnoseInvalidOffer, loadRecommendationHistory: recommendationHistory });
  app.register(recommendationController, { ...apiOptions,
    diagnoseInvalidOffer: options.diagnoseInvalidOffer,
    loadRecommendationHistory: recommendationHistory,
    recommendationPolicy: options.recommendationPolicy,
  });
  if (options.registerApi) app.register(options.registerApi, apiOptions);
  return app;
}

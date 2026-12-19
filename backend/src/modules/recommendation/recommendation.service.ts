import type { PrismaClient } from '@prisma/client';
import { loadDiet } from '../semantics/profile.js';
import { z } from 'zod';
import type { AuthSession } from '../../common/auth.js';
import { AppError } from '../../common/errors.js';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import { readCatalogSnapshot, reportInvalidOffer, type CatalogDiagnostics } from '../catalog/index.js';
import { getTrustedProfileContext } from '../profile/index.js';
import { computeDishRecommendations, computeRecommendation } from './recommendation.core.js';
import { historyRecordSchema, type Conditions } from './recommendation.schemas.js';
import type {
  RecommendationContext, RecommendationDTO, RecommendationHistoryLoader, RecommendationPolicy,
} from './recommendation.types.js';

export type RecommendationDependencies = {
  prisma: PrismaClient;
  loadRecommendationHistory?: RecommendationHistoryLoader;
  recommendationPolicy?: RecommendationPolicy;
  diagnoseInvalidOffer?: CatalogDiagnostics;
};

async function loadRecommendationSnapshot(dependencies: RecommendationDependencies, input: {
  session: AuthSession; conditions: Conditions; now: Date;
}) {
  const { prisma, loadRecommendationHistory } = dependencies;
  const { session, conditions, now } = input;
  return runSqliteWriteTransaction(prisma, async (tx) => {
    // Recheck identity/expiry inside the same snapshot as settings and history.
    const liveSession = await tx.session.findFirst({
      where: { id: session.sessionId, userId: session.userId, expiresAt: { gt: now } }, select: { id: true },
    });
    if (!liveSession) throw new AppError('SESSION_REQUIRED');
    const profile = await getTrustedProfileContext(tx, session.userId);
    const context: RecommendationContext = { ...profile };
    if (profile.consents.history) {
      // Missing C integration must not masquerade as an empty history.
      if (!loadRecommendationHistory) throw new AppError('INTERNAL_ERROR');
      const loaded = await loadRecommendationHistory({ tx, userId: session.userId, now });
      const parsed = z.array(historyRecordSchema).safeParse(loaded);
      if (!parsed.success) throw new AppError('INTERNAL_ERROR');
      context.records = parsed.data.filter((record) => record.userId === session.userId
        && record.deletedAt === null && record.useForRecommendation && record.occurredAt <= now);
    }
    const catalog = await readCatalogSnapshot(prisma, tx);
    const diet = await loadDiet(tx, catalog, session.userId, now, profile.authorizedPreferences.tasteWeights, context.records ?? []);
    return { catalog, diet, conditions, context,
      requestedShopCount: profile.settings.recommendationCount };
  });
}

export async function getRecommendations(dependencies: RecommendationDependencies, input: {
  session: AuthSession; conditions: Conditions; now: Date;
}): Promise<RecommendationDTO> {
  const snapshot = await loadRecommendationSnapshot(dependencies, input);
  const computation = computeRecommendation({ ...snapshot, now: input.now, policy: dependencies.recommendationPolicy });
  // Logging occurs once, outside the retriable SQLite transaction.
  for (const diagnostic of computation.diagnostics) (dependencies.diagnoseInvalidOffer ?? reportInvalidOffer)(diagnostic);
  return computation.data;
}

export async function getDishRecommendations(dependencies: RecommendationDependencies, input: {
  session: AuthSession; conditions: Conditions; now: Date; offset: number; pageSize: number;
}) {
  const snapshot = await loadRecommendationSnapshot(dependencies, input);
  const computation = computeDishRecommendations({ ...snapshot, now: input.now, policy: dependencies.recommendationPolicy },
    input.offset, input.conditions.tasteTags ?? [], input.pageSize);
  for (const diagnostic of computation.diagnostics) (dependencies.diagnoseInvalidOffer ?? reportInvalidOffer)(diagnostic);
  return computation.data;
}

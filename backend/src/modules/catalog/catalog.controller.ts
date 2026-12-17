import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { resolveSession, SESSION_COOKIE_NAME } from '../../common/auth.js';
import type { RecommendationHistoryLoader } from '../recommendation/recommendation.types.js';
import { discoveryQuerySchema, dishQuerySchema, emptyQuerySchema, idParamsSchema, shopQuerySchema } from './catalog.schemas.js';
import { listDiscovery } from './discovery.js';
import { getDish, getShop, listDishes, listShops } from './catalog.service.js';
import type { CatalogDiagnostics } from './catalog.types.js';

export type CatalogControllerOptions = {
  prisma: PrismaClient;
  diagnoseInvalidOffer?: CatalogDiagnostics;
  now: () => Date;
  loadRecommendationHistory: RecommendationHistoryLoader;
};

export const catalogController: FastifyPluginAsync<CatalogControllerOptions> = async (app, options) => {
  const { prisma, diagnoseInvalidOffer } = options;
  app.get('/discovery', async (request, reply) => {
    const query = discoveryQuerySchema.parse(request.query);
    const now = options.now();
    const session = query.sort === 'QUALITY' && !query.q
      ? await resolveSession(prisma, request.cookies[SESSION_COOKIE_NAME], now) : null;
    reply.header('Cache-Control', 'private, no-store');
    return { data: await listDiscovery(prisma, query, diagnoseInvalidOffer, session ? {
      userId: session.userId, now, loadHistory: options.loadRecommendationHistory,
    } : undefined) };
  });
  app.get('/shops', async (request) => ({ data: await listShops(prisma, shopQuerySchema.parse(request.query)) }));
  app.get('/shops/:id', async (request) => {
    emptyQuerySchema.parse(request.query);
    const { id } = idParamsSchema.parse(request.params);
    return { data: await getShop(prisma, id) };
  });
  app.get('/dishes', async (request) => ({
    data: await listDishes(prisma, dishQuerySchema.parse(request.query), diagnoseInvalidOffer),
  }));
  app.get('/dishes/:id', async (request) => {
    emptyQuerySchema.parse(request.query);
    const { id } = idParamsSchema.parse(request.params);
    return { data: await getDish(prisma, id, diagnoseInvalidOffer) };
  });
};

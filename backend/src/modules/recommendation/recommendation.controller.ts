import type { FastifyPluginAsync } from 'fastify';
import { requireSession } from '../../common/auth.js';
import { AppError } from '../../common/errors.js';
import { emptyQuerySchema } from '../catalog/catalog.schemas.js';
import { getDishRecommendations, getRecommendations, type RecommendationDependencies } from './recommendation.service.js';
import { dishRecommendationBodySchema, recommendationBodySchema } from './recommendation.schemas.js';

export type RecommendationControllerOptions = RecommendationDependencies & { now: () => Date };
export const recommendationController: FastifyPluginAsync<RecommendationControllerOptions> = async (app, options) => {
  app.post('/recommendations/dishes', { preHandler: requireSession(options.prisma, options.now) }, async (request) => {
    emptyQuerySchema.parse(request.query);
    const body = dishRecommendationBodySchema.parse(request.body);
    if (!request.auth) throw new AppError('SESSION_REQUIRED');
    return { data: await getDishRecommendations(options, {
      session: request.auth, conditions: body.conditions ?? {}, now: options.now(), offset: body.offset, pageSize: body.pageSize,
    }) };
  });
  app.post('/recommendations', { preHandler: requireSession(options.prisma, options.now) }, async (request) => {
    emptyQuerySchema.parse(request.query);
    const body = recommendationBodySchema.parse(request.body);
    if (!request.auth) throw new AppError('SESSION_REQUIRED');
    return { data: await getRecommendations(options, {
      session: request.auth, conditions: body.conditions ?? {}, now: options.now(),
    }) };
  });
};

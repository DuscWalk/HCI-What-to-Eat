import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import type { CandidateCatalog } from './candidates.types.js';
import { requireSession } from '../../common/auth.js';
import { AppError } from '../../common/errors.js';
import { CandidatesService } from './candidates.service.js';
import { candidateQuerySchema, chosenListingSchema, dishParamsSchema, emptySchema, replaceSchema } from './candidates.schemas.js';
export type CandidatesControllerOptions = { prisma: PrismaClient; now: () => Date; catalog: CandidateCatalog };
export const candidatesController: FastifyPluginAsync<CandidatesControllerOptions> = async (app, { prisma, now, catalog }) => {
  const candidates = new CandidatesService(prisma, catalog, { now });
  app.addHook('preHandler', requireSession(prisma, now));
  const user = (request: FastifyRequest) => {
    if (!request.auth) throw new AppError('SESSION_REQUIRED');
    return request.auth.userId;
  };
  const params = (request: FastifyRequest) => {
    emptySchema.parse(request.query);
    return dishParamsSchema.parse(request.params).dishId;
  };
  app.get('/candidates', async (request) => ({ data: await candidates.list(user(request), candidateQuerySchema.parse(request.query)) }));
  app.get('/candidates/random', async (request) => {
    emptySchema.parse(request.query); return { data: await candidates.random(user(request)) };
  });
  app.put('/candidates/:dishId', async (request) => {
    const id = params(request); emptySchema.parse(request.body);
    return { data: await candidates.add(user(request), id) };
  });
  app.patch('/candidates/:dishId', async (request) => {
    const id = params(request); const { chosenListingId } = chosenListingSchema.parse(request.body);
    return { data: await candidates.chooseOffer(user(request), id, chosenListingId) };
  });
  app.delete('/candidates/:dishId', async (request, reply) => {
    if (request.body !== undefined) throw new AppError('VALIDATION_ERROR');
    await candidates.remove(user(request), params(request)); return reply.code(204).send();
  });
  app.delete('/candidates', async (request, reply) => {
    emptySchema.parse(request.query);
    if (request.body !== undefined) throw new AppError('VALIDATION_ERROR');
    await candidates.clear(user(request)); return reply.code(204).send();
  });
  app.post('/candidates/:dishId/restore', async (request) => {
    const id = params(request); emptySchema.parse(request.body);
    return { data: await candidates.restore(user(request), id) };
  });
  app.post('/candidates/replace', async (request) => {
    emptySchema.parse(request.query); const { fromDishId, toDishId } = replaceSchema.parse(request.body);
    return { data: await candidates.replace(user(request), fromDishId, toDishId) };
  });
};

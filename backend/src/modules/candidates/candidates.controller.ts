import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import type { CandidateCatalog } from './candidates.types.js';
import { requireSession } from '../../common/auth.js';
import { AppError } from '../../common/errors.js';
import { CandidatesService } from './candidates.service.js';
import {
  candidatePatchSchema, candidateQuerySchema, dishParamsSchema, emptySchema, groupCreateSchema, groupOrderSchema, groupParamsSchema,
  groupQuerySchema, groupRenameSchema, groupShopParamsSchema, groupShopSchema, replaceSchema,
} from './candidates.schemas.js';
export type CandidatesControllerOptions = { prisma: PrismaClient; now: () => Date; catalog: CandidateCatalog };
export const candidatesController: FastifyPluginAsync<CandidatesControllerOptions> = async (app, { prisma, now, catalog }) => {
  const candidates = new CandidatesService(prisma, catalog, { now });
  app.addHook('preHandler', requireSession(prisma, now));
  const user = (request: FastifyRequest) => {
    if (!request.auth) throw new AppError('SESSION_REQUIRED');
    return request.auth.userId;
  };
  // 单菜操作：路径里是菜，查询串里可带 groupId。
  const params = (request: FastifyRequest) => {
    const { groupId } = groupQuerySchema.parse(request.query);
    return { id: dishParamsSchema.parse(request.params).dishId, groupId };
  };
  const noBody = (request: FastifyRequest) => { if (request.body !== undefined) throw new AppError('VALIDATION_ERROR'); };

  app.get('/candidate-groups', async (request) => {
    emptySchema.parse(request.query); return { data: await candidates.listGroups(user(request)) };
  });
  app.post('/candidate-groups', async (request, reply) => {
    emptySchema.parse(request.query); const { name } = groupCreateSchema.parse(request.body);
    return reply.code(201).send({ data: await candidates.createGroup(user(request), name) });
  });
  app.put('/candidate-groups/order', async (request) => {
    emptySchema.parse(request.query); const { groupIds } = groupOrderSchema.parse(request.body);
    return { data: await candidates.reorderGroups(user(request), groupIds) };
  });
  app.patch('/candidate-groups/:groupId', async (request) => {
    emptySchema.parse(request.query); const { groupId } = groupParamsSchema.parse(request.params);
    return { data: await candidates.renameGroup(user(request), groupId, groupRenameSchema.parse(request.body).name) };
  });
  app.delete('/candidate-groups/:groupId', async (request, reply) => {
    emptySchema.parse(request.query); noBody(request);
    await candidates.deleteGroup(user(request), groupParamsSchema.parse(request.params).groupId); return reply.code(204).send();
  });
  app.put('/candidate-groups/:groupId/shops/:shopId', async (request) => {
    emptySchema.parse(request.query); const { groupId, shopId } = groupShopParamsSchema.parse(request.params);
    return { data: await candidates.chooseGroupShopListing(user(request), groupId, shopId, groupShopSchema.parse(request.body).shopListingId) };
  });

  app.get('/candidates', async (request) => ({ data: await candidates.list(user(request), candidateQuerySchema.parse(request.query)) }));
  app.get('/candidates/random', async (request) => {
    emptySchema.parse(request.query); return { data: await candidates.random(user(request)) };
  });
  app.put('/candidates/:dishId', async (request) => {
    const { id, groupId } = params(request); emptySchema.parse(request.body);
    return { data: await candidates.add(user(request), id, groupId) };
  });
  app.patch('/candidates/:dishId', async (request) => {
    const { id, groupId } = params(request);
    return { data: await candidates.update(user(request), id, candidatePatchSchema.parse(request.body), groupId) };
  });
  app.delete('/candidates/:dishId', async (request, reply) => {
    noBody(request); const { id, groupId } = params(request);
    await candidates.remove(user(request), id, groupId); return reply.code(204).send();
  });
  app.delete('/candidates', async (request, reply) => {
    const { groupId } = groupQuerySchema.parse(request.query); noBody(request);
    await candidates.clear(user(request), groupId); return reply.code(204).send();
  });
  app.post('/candidates/:dishId/restore', async (request) => {
    const { id, groupId } = params(request); emptySchema.parse(request.body);
    return { data: await candidates.restore(user(request), id, groupId) };
  });
  app.post('/candidates/replace', async (request) => {
    const { groupId } = groupQuerySchema.parse(request.query); const { fromDishId, toDishId } = replaceSchema.parse(request.body);
    return { data: await candidates.replace(user(request), fromDishId, toDishId, groupId) };
  });
};

import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { requireSession } from '../../common/auth.js';
import { createRecordsService } from './records.service.js';
import { shopsQuery, recordsQuery, patchBody, recordParams, emptyQuery } from './records.schemas.js';

export const recordsController: FastifyPluginAsync<{ prisma: PrismaClient; now: () => Date }> = async (app, { prisma, now }) => {
  const service = createRecordsService(prisma);
  const preHandler = requireSession(prisma, now);
  app.get('/records/shops', { preHandler }, async req => ({ data: await service.shops(req.auth!.userId, shopsQuery.parse(req.query)) }));
  app.get('/records', { preHandler }, async req => ({ data: await service.list(req.auth!.userId, recordsQuery.parse(req.query)) }));
  app.patch('/records/:id', { preHandler }, async req => {
    emptyQuery.parse(req.query);
    return { data: await service.patch(req.auth!.userId, recordParams.parse(req.params).id, patchBody.parse(req.body)) };
  });
  app.delete('/records/:id', { preHandler }, async (req, reply) => {
    emptyQuery.parse(req.query);
    await service.remove(req.auth!.userId, recordParams.parse(req.params).id);
    return reply.code(204).send();
  });
};

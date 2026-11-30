import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { requireSession } from '../../common/auth.js';
import { AppError } from '../../common/errors.js';
import { selectionQuerySchema, selectionSchema } from './selections.schemas.js';
import { SelectionsService } from './selections.service.js';
import type { SelectionCatalog, SelectionRecords } from './selections.types.js';

export type SelectionsControllerOptions = {
  prisma: PrismaClient;
  now: () => Date;
  catalog: SelectionCatalog;
  records: SelectionRecords;
};

export const selectionsController: FastifyPluginAsync<SelectionsControllerOptions> = async (app, { prisma, now, catalog, records }) => {
  const selections = new SelectionsService(prisma, catalog, records, now);
  app.addHook('preHandler', requireSession(prisma, now));
  app.post('/selections', async (request, reply) => {
    if (!request.auth) throw new AppError('SESSION_REQUIRED');
    selectionQuerySchema.parse(request.query);
    const result = await selections.select(request.auth.userId, selectionSchema.parse(request.body));
    return reply.code(result.created ? 201 : 200).send({ data: result.record });
  });
};

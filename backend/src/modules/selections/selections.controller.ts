import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { requireSession } from '../../common/auth.js';
import { AppError } from '../../common/errors.js';
import { candidateSelectionSchema, selectionBatchSchema, selectionQuerySchema } from './selections.schemas.js';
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
    const { recordAlternatives, ...input } = candidateSelectionSchema.parse(request.body);
    const result = await selections.select(request.auth.userId, input, recordAlternatives);
    return reply.code(result.created ? 201 : 200).send({ data: result.record });
  });
  app.post('/selections/batch', async (request, reply) => {
    if (!request.auth) throw new AppError('SESSION_REQUIRED');
    selectionQuerySchema.parse(request.query);
    const { items, recordAlternatives } = selectionBatchSchema.parse(request.body);
    const results = await selections.selectMany(request.auth.userId, items, recordAlternatives);
    return reply.code(results.some(result => result.created) ? 201 : 200).send({ data: { items: results.map(result => result.record) } });
  });
};

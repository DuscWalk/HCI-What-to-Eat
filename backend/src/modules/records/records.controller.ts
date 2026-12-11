import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { createRecordsService } from './records.service.js';
import { listQuery, patchBody, recordParams, type RecordQuery } from './records.schemas.js';

export function registerRecords(app: FastifyInstance, db: PrismaClient) {
  const service = createRecordsService(db);
  app.get<{ Querystring: RecordQuery }>('/api/v1/records/shops', { schema: { querystring: listQuery(false) } }, async req => ({ data: await service.shops(req.userId, req.query) }));
  app.get<{ Querystring: RecordQuery }>('/api/v1/records', { schema: { querystring: listQuery(true) } }, async req => ({ data: await service.list(req.userId, req.query) }));
  app.patch<{ Params: { id: string }; Body: { reason?: string | null; useForRecommendation?: boolean } }>('/api/v1/records/:id', { schema: { params: recordParams, body: patchBody } }, async req => ({ data: await service.patch(req.userId, req.params.id, req.body) }));
  app.delete<{ Params: { id: string } }>('/api/v1/records/:id', { schema: { params: recordParams } }, async (req, reply) => {
    await service.remove(req.userId, req.params.id);
    return reply.code(204).send();
  });
}

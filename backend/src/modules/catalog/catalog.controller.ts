import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync } from 'fastify';
import { discoveryQuerySchema, dishQuerySchema, emptyQuerySchema, idParamsSchema, shopQuerySchema } from './catalog.schemas.js';
import { listDiscovery } from './discovery.js';
import { getDish, getShop, listDishes, listShops } from './catalog.service.js';
import type { CatalogDiagnostics } from './catalog.types.js';

export type CatalogControllerOptions = { prisma: PrismaClient; diagnoseInvalidOffer?: CatalogDiagnostics };

export const catalogController: FastifyPluginAsync<CatalogControllerOptions> = async (app, options) => {
  const { prisma, diagnoseInvalidOffer } = options;
  app.get('/discovery', async (request) => ({
    data: await listDiscovery(prisma, discoveryQuerySchema.parse(request.query), diagnoseInvalidOffer),
  }));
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

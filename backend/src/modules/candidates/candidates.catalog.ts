import { AppError } from '../../common/errors.js';
import { getDish, type CatalogDiagnostics } from '../catalog/index.js';
import type { CandidateCatalog } from './candidates.types.js';

// Adapt A's public business functions to B's nullable lookup boundary. Only
// missing resources become null; invalid data and database failures propagate.
export function createCandidateCatalog(diagnose?: CatalogDiagnostics): CandidateCatalog {
  return {
    async getDish(tx, dishId) {
      try {
        return await getDish(tx, dishId, diagnose);
      } catch (error) {
        if (error instanceof AppError && error.code === 'NOT_FOUND') return null;
        throw error;
      }
    },
    async getOfferDishId(tx, offerId) {
      // Identity-only read: prices/availability are always resolved by A.
      const listing = await tx.dishListing.findUnique({ where: { id: offerId, dish: { shop: { archived: false } } }, select: { dishId: true } });
      return listing?.dishId ?? null;
    },
  };
}

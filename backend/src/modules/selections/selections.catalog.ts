import { AppError } from '../../common/errors.js';
import { getShop } from '../catalog/index.js';
import type { SelectionCatalog } from './selections.types.js';

export function createSelectionCatalog(): SelectionCatalog {
  return {
    async getShop(tx, shopId) {
      try {
        return await getShop(tx, shopId);
      } catch (error) {
        if (error instanceof AppError && error.code === 'NOT_FOUND') return null;
        throw error;
      }
    },
    async getShopListing(tx, listingId) {
      // Resolve the identity in the same transaction, then use A's validated DTO.
      const listing = await tx.shopListing.findUnique({ where: { id: listingId, shop: { archived: false } }, select: { shopId: true } });
      if (!listing) return null;
      const shop = await getShop(tx, listing.shopId);
      return shop.platformListings.find((item) => item.id === listingId) ?? null;
    },
  };
}

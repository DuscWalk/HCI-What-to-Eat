import type { Prisma } from '@prisma/client';
import type { ShopDTO, ShopListingDTO } from '../catalog/index.js';
import type { RecordDTO } from '../../contracts/records.js';

// A supplies shop-level data; this module never depends on candidate queries.
export interface SelectionCatalog {
  getShop(tx: Prisma.TransactionClient, shopId: string): Promise<ShopDTO | null>;
  getShopListing(tx: Prisma.TransactionClient, listingId: string): Promise<ShopListingDTO | null>;
}

export type SelectionResult = { created: boolean; record: RecordDTO };
export type CreateSelectedRecordInput = {
  userId: string; requestId: string; shop: ShopDTO; shopListing: ShopListingDTO | null; dishIds: string[]; now: Date;
};

// C must use the supplied transaction for all calls, including soft-deleted
// request IDs in lookup. Neither function may open an independent transaction.
export type SelectionInput = { requestId: string; shopId: string; shopListingId?: string | null; dishIds: string[] };
export type StoredSelection = { record: RecordDTO; deletedAt: Date | null };
export interface SelectionRecords {
  findByRequestId(tx: Prisma.TransactionClient, userId: string, requestId: string): Promise<StoredSelection | null>;
  createSelected(tx: Prisma.TransactionClient, input: CreateSelectedRecordInput): Promise<RecordDTO>;
  captureAlternatives(tx: Prisma.TransactionClient, userId: string, selectedDishIds: string[], now: Date, parentRequestId?: string): Promise<void>;
}

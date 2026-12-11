import type { PrismaClient } from '@prisma/client';
import { AppError } from '../../common/errors.js';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import type { SelectionCatalog, SelectionInput, SelectionRecords, SelectionResult, StoredSelection } from './selections.types.js';

export class SelectionsService {
  constructor(private readonly db: PrismaClient, private readonly catalog: SelectionCatalog,
    private readonly records: SelectionRecords, private readonly now: () => Date = () => new Date()) {}
  private retry(existing: StoredSelection, input: SelectionInput): SelectionResult {
    const { record, deletedAt } = existing;
    if (record.kind !== 'SELECTED' || record.shopId !== input.shopId || record.shopListingId !== (input.shopListingId ?? null)
      || JSON.stringify(record.dishes.map(d => d.dishId).sort()) !== JSON.stringify([...input.dishIds].sort())) {
      throw new AppError('REQUEST_ID_REUSED');
    }
    if (deletedAt) throw new AppError('RECORD_DELETED');
    return { created: false, record };
  }
  async select(userId: string, input: SelectionInput): Promise<SelectionResult> {
    try {
      return await runSqliteWriteTransaction(this.db, async (tx) => {
        const existing = await this.records.findByRequestId(tx, userId, input.requestId);
        if (existing) return this.retry(existing, input);
        const shop = await this.catalog.getShop(tx, input.shopId);
        if (!shop) throw new AppError('NOT_FOUND');
        const shopListing = input.shopListingId ? await this.catalog.getShopListing(tx, input.shopListingId) : null;
        if (input.shopListingId && !shopListing) throw new AppError('NOT_FOUND');
        if (shopListing && shopListing.shopId !== shop.id) throw new AppError('VALIDATION_ERROR');
        if (shopListing && shopListing.availability !== 'AVAILABLE') throw new AppError('OFFER_NOT_SELECTABLE');
        const record = await this.records.createSelected(tx, { userId, requestId: input.requestId, shop, shopListing, dishIds: input.dishIds, now: this.now() });
        return { created: true, record };
      });
    } catch (error) {
      if (!(error instanceof Error) || (error as Error & { code?: string }).code !== 'P2002') throw error;
      // A failed transaction is rolled back before rereading a competing write.
      return runSqliteWriteTransaction(this.db, async (tx) => {
        const existing = await this.records.findByRequestId(tx, userId, input.requestId);
        if (!existing) throw error;
        return this.retry(existing, input);
      });
    }
  }
}

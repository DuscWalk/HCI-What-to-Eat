import type { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../../common/errors.js';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import { canRecordPlatformSelection } from '../catalog/catalog.types.js';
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
  private async selectIn(tx: Prisma.TransactionClient, userId: string, input: SelectionInput, now: Date): Promise<SelectionResult> {
    const existing = await this.records.findByRequestId(tx, userId, input.requestId);
    if (existing) return this.retry(existing, input);
    const shop = await this.catalog.getShop(tx, input.shopId);
    if (!shop) throw new AppError('NOT_FOUND');
    const shopListing = input.shopListingId ? await this.catalog.getShopListing(tx, input.shopListingId) : null;
    if (input.shopListingId && !shopListing) throw new AppError('NOT_FOUND');
    if (shopListing && shopListing.shopId !== shop.id) throw new AppError('VALIDATION_ERROR');
    if (shopListing && !canRecordPlatformSelection(shopListing)) throw new AppError('OFFER_NOT_SELECTABLE');
    const record = await this.records.createSelected(tx, { userId, requestId: input.requestId, shop, shopListing, dishIds: input.dishIds, now });
    return { created: true, record };
  }
  private async run<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await runSqliteWriteTransaction(this.db, work);
    } catch (error) {
      if (!(error instanceof Error) || (error as Error & { code?: string }).code !== 'P2002') throw error;
      // A failed transaction is rolled back; running it again reads the competing write as a retry.
      return runSqliteWriteTransaction(this.db, work);
    }
  }
  async select(userId: string, input: SelectionInput, recordAlternatives = false): Promise<SelectionResult> {
    const [result] = await this.selectMany(userId, [input], recordAlternatives);
    return result!;
  }
  /** 选定和同批候选未选一起提交。 */
  async selectMany(userId: string, inputs: SelectionInput[], recordAlternatives = false): Promise<SelectionResult[]> {
    return this.run(async (tx) => {
      const now = this.now();
      const results: SelectionResult[] = [];
      for (const input of inputs) results.push(await this.selectIn(tx, userId, input, now));
      if (recordAlternatives && results.some(result => result.created)) {
        await this.records.captureAlternatives(tx, userId, inputs.flatMap(input => input.dishIds), now, inputs[0]?.requestId);
      }
      return results;
    });
  }
}

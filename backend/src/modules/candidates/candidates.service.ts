import type { DishDTO } from '../catalog/index.js';
import { randomInt } from 'node:crypto';
import type { Candidate, Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../../common/errors.js';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import { getUserSettings, type CandidateLimitChange } from '../profile/profile.service.js';
import type { CandidateCatalog, CandidateDTO, CandidateStatus } from './candidates.types.js';

export async function normalizeCandidateExpiry(tx: Prisma.TransactionClient, userId: string, now: Date): Promise<void> {
  await tx.candidate.updateMany({ where: { userId, status: 'ACTIVE', expiresAt: { lte: now } },
    data: { status: 'EXPIRED', updatedAt: now, statusChangedAt: now, removalReason: null } });
}

export class CandidatesService {
  private readonly now: () => Date;
  private readonly draw: (max: number) => number;
  constructor(private readonly db: PrismaClient, private readonly catalog: CandidateCatalog,
    options: { now?: () => Date; randomInt?: (max: number) => number } = {}) {
    this.now = options.now ?? (() => new Date()); this.draw = options.randomInt ?? randomInt;
  }
  private write<T>(userId: string, action: (tx: Prisma.TransactionClient, now: Date) => Promise<T>): Promise<T> {
    return runSqliteWriteTransaction(this.db, async (tx) => {
      const now = this.now(); await normalizeCandidateExpiry(tx, userId, now); return action(tx, now);
    });
  }
  private async getRow(tx: Prisma.TransactionClient, userId: string, dishId: string): Promise<Candidate> {
    const row = await tx.candidate.findUnique({ where: { userId_dishId: { userId, dishId } } });
    if (!row) throw new AppError('NOT_FOUND'); return row;
  }
  private active(row: Candidate): void {
    if (row.status !== 'ACTIVE') throw new AppError('CANDIDATE_STATE_CONFLICT');
  }
  private async dish(tx: Prisma.TransactionClient, dishId: string): Promise<DishDTO> {
    const dish = await this.catalog.getDish(tx, dishId);
    if (!dish) throw new AppError('NOT_FOUND'); return dish;
  }
  private async dto(tx: Prisma.TransactionClient, row: Candidate): Promise<CandidateDTO> {
    const dish = await this.dish(tx, row.dishId);
    const chosen = dish.offers.find((offer) => offer.id === row.chosenListingId);
    // An existing linked offer cannot disappear physically (FK Restrict).
    if (row.chosenListingId && !chosen) throw new AppError('INTERNAL_ERROR');
    return {
      dishId: row.dishId, chosenListingId: row.chosenListingId, quantity: row.quantity,
      chosenListingState: !chosen ? 'NONE' : chosen.priceStatus === 'INVALID' ? 'INVALID' : chosen.availability,
      status: row.status as CandidateStatus, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
      statusChangedAt: row.statusChangedAt.toISOString(), expiresAt: row.expiresAt?.toISOString() ?? null,
      removalReason: row.removalReason as CandidateDTO['removalReason'], dish,
      canRestore: false, restoreBlockedReason: row.status === 'ACTIVE' ? 'NOT_RESTORABLE' : 'POLICY_PENDING',
    };
  }
  async add(userId: string, dishId: string): Promise<CandidateDTO> {
    return this.write(userId, async (tx, now) => {
      const current = await tx.candidate.findUnique({ where: { userId_dishId: { userId, dishId } } });
      if (current?.status === 'ACTIVE') return this.dto(tx, current);
      await this.dish(tx, dishId);
      const { settings } = await getUserSettings(tx, userId);
      const count = await tx.candidate.count({ where: { userId, status: 'ACTIVE' } });
      if (count >= settings.candidateLimit) throw new AppError('CANDIDATE_LIMIT_REACHED');
      // 删掉或过期的菜再次加入时按新候选处理：一份、不指定平台、排到最前。
      const fresh = { status: 'ACTIVE', createdAt: now, updatedAt: now, statusChangedAt: now,
        chosenListingId: null, expiresAt: null, removalReason: null, quantity: 1 };
      return this.dto(tx, current
        ? await tx.candidate.update({ where: { userId_dishId: { userId, dishId } }, data: fresh })
        : await tx.candidate.create({ data: { userId, dishId, ...fresh } }));
    });
  }
  async list(userId: string, { status = 'ACTIVE', page = 1, pageSize = 20 }: {
    status?: CandidateStatus; page?: number; pageSize?: number;
  } = {}) {
    return this.write(userId, async (tx) => {
      const where = { userId, status }; const total = await tx.candidate.count({ where });
      const skip = (page - 1) * pageSize;
      const rows = skip >= total ? [] : await tx.candidate.findMany({ where, skip, take: pageSize,
        orderBy: [{ createdAt: 'desc' }, { dishId: 'desc' }] });
      const items = []; for (const row of rows) items.push(await this.dto(tx, row));
      return { items, page, pageSize, total, capabilities: { retentionConfigured: false, restoreConfigured: false } };
    });
  }
  async chooseOffer(userId: string, dishId: string, chosenListingId: string | null): Promise<CandidateDTO> {
    return this.update(userId, dishId, { chosenListingId });
  }
  async update(userId: string, dishId: string, { chosenListingId, quantity }: { chosenListingId?: string | null; quantity?: number }): Promise<CandidateDTO> {
    if (quantity !== undefined && (!Number.isInteger(quantity) || quantity < 1 || quantity > 9)) throw new AppError('VALIDATION_ERROR');
    return this.write(userId, async (tx, now) => {
      const current = await this.getRow(tx, userId, dishId); this.active(current);
      if (chosenListingId !== undefined && chosenListingId !== null) {
        const owner = await this.catalog.getOfferDishId(tx, chosenListingId);
        if (!owner) throw new AppError('NOT_FOUND');
        if (owner !== dishId) throw new AppError('VALIDATION_ERROR');
        const offer = (await this.dish(tx, dishId)).offers.find((offer) => offer.id === chosenListingId);
        if (!offer) throw new AppError('INTERNAL_ERROR');
        if (offer.availability !== 'AVAILABLE' || offer.priceStatus === 'INVALID') throw new AppError('OFFER_NOT_SELECTABLE');
      }
      return this.dto(tx, await tx.candidate.update({ where: { userId_dishId: { userId, dishId } }, data: { chosenListingId, quantity, updatedAt: now } }));
    });
  }
  async remove(userId: string, dishId: string): Promise<void> {
    return this.write(userId, async (tx, now) => {
      const row = await this.getRow(tx, userId, dishId); if (row.status !== 'ACTIVE') return;
      await tx.candidate.update({ where: { userId_dishId: { userId, dishId } },
        data: { status: 'DELETED', removalReason: 'USER', updatedAt: now, statusChangedAt: now } });
    });
  }
  async clear(userId: string): Promise<void> {
    return this.write(userId, async (tx, now) => {
      await tx.candidate.updateMany({ where: { userId, status: 'ACTIVE' },
        data: { status: 'DELETED', removalReason: 'CLEAR', updatedAt: now, statusChangedAt: now } });
    });
  }
  async restore(userId: string, dishId: string): Promise<CandidateDTO> {
    return this.write(userId, async (tx) => {
      const row = await this.getRow(tx, userId, dishId);
      if (row.status === 'ACTIVE') throw new AppError('CANDIDATE_STATE_CONFLICT');
      throw new AppError('CANDIDATE_POLICY_PENDING');
    });
  }
  async replace(userId: string, fromDishId: string, toDishId: string): Promise<CandidateDTO> {
    if (fromDishId === toDishId) throw new AppError('VALIDATION_ERROR');
    return this.write(userId, async (tx, now) => {
      this.active(await this.getRow(tx, userId, fromDishId)); await this.dish(tx, toDishId);
      const target = await tx.candidate.findUnique({ where: { userId_dishId: { userId, dishId: toDishId } } });
      if (target?.status === 'ACTIVE') throw new AppError('CANDIDATE_STATE_CONFLICT');
      await tx.candidate.update({ where: { userId_dishId: { userId, dishId: fromDishId } },
        data: { status: 'DELETED', removalReason: 'REPLACED', updatedAt: now, statusChangedAt: now } });
      // 换入以前删过的菜同样按新候选处理。
      const fresh = { status: 'ACTIVE', createdAt: now, updatedAt: now, statusChangedAt: now,
        chosenListingId: null, expiresAt: null, removalReason: null, quantity: 1 };
      return this.dto(tx, target
        ? await tx.candidate.update({ where: { userId_dishId: { userId, dishId: toDishId } }, data: fresh })
        : await tx.candidate.create({ data: { userId, dishId: toDishId, ...fresh } }));
    });
  }
  async random(userId: string): Promise<{ item: DishDTO | null }> {
    return this.write(userId, async (tx) => {
      const rows = await tx.candidate.findMany({ where: { userId, status: 'ACTIVE' }, select: { dishId: true }, orderBy: { dishId: 'asc' } });
      if (!rows.length) return { item: null };
      const selected = rows[this.draw(rows.length)]; if (!selected) throw new AppError('INTERNAL_ERROR');
      return { item: await this.dish(tx, selected.dishId) };
    });
  }
  // D calls this within its existing settings write transaction. No nested
  // transaction and no deletion when reducing the limit.
  async beforeLimitChange(tx: Prisma.TransactionClient, change: CandidateLimitChange): Promise<void> {
    await normalizeCandidateExpiry(tx, change.userId, change.now);
  }
}

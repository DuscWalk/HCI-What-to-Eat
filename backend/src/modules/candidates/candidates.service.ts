import type { DishDTO } from '../catalog/index.js';
import { randomInt } from 'node:crypto';
import type { Candidate, CandidateGroup, CandidateGroupShop, Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../../common/errors.js';
import { runSqliteWriteTransaction } from '../../common/sqliteLock.js';
import { getUserSettings, type CandidateLimitChange } from '../profile/profile.service.js';
import { GROUP_LIMIT_MAX } from '../profile/profile.schemas.js';
import type { CandidateCatalog, CandidateDTO, CandidateGroupDTO, CandidateStatus } from './candidates.types.js';

// 分组个数上限来自个性化设置 groupLimit（1..GROUP_LIMIT_MAX）。
export const CANDIDATE_GROUP_LIMIT = GROUP_LIMIT_MAX;
type GroupRow = CandidateGroup & { shops: CandidateGroupShop[] };
const currentMenu = { dish: { shop: { archived: false } } } satisfies Prisma.CandidateWhereInput;
const currentListing = { listing: { shop: { archived: false } } } satisfies Prisma.CandidateGroupShopWhereInput;
const groupInclude = { shops: { where: currentListing } } satisfies Prisma.CandidateGroupInclude;
const groupOrder = [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] as const;

export async function normalizeCandidateExpiry(tx: Prisma.TransactionClient, userId: string, now: Date): Promise<void> {
  await tx.candidate.updateMany({ where: { userId, status: 'ACTIVE', ...currentMenu, expiresAt: { lte: now } },
    data: { status: 'EXPIRED', updatedAt: now, statusChangedAt: now, removalReason: null } });
}

// 候选按分组存放：同一道菜可以在多个分组里，份数、上限都按组算。
// 不带 groupId 的单菜操作落在用户的第一个分组（没有分组时自动建“分组1”）。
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
  private async groups(tx: Prisma.TransactionClient, userId: string, now: Date): Promise<GroupRow[]> {
    const rows = await tx.candidateGroup.findMany({ where: { userId }, include: groupInclude, orderBy: [...groupOrder] });
    if (rows.length) return rows;
    return [await tx.candidateGroup.create({ data: { userId, name: '分组1', position: 0, createdAt: now, updatedAt: now }, include: groupInclude })];
  }
  private async group(tx: Prisma.TransactionClient, userId: string, groupId: string | undefined, now: Date): Promise<GroupRow> {
    if (!groupId) return (await this.groups(tx, userId, now))[0]!;
    const row = await tx.candidateGroup.findFirst({ where: { id: groupId, userId }, include: groupInclude });
    if (!row) throw new AppError('NOT_FOUND'); return row;
  }
  private groupDto(row: GroupRow): CandidateGroupDTO {
    return { id: row.id, name: row.name, position: row.position, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
      shops: [...row.shops].sort((a, b) => a.shopId < b.shopId ? -1 : 1).map(({ shopId, shopListingId }) => ({ shopId, shopListingId })) };
  }
  private async getRow(tx: Prisma.TransactionClient, groupId: string, dishId: string): Promise<Candidate> {
    const row = await tx.candidate.findUnique({ where: { groupId_dishId: { groupId, dishId }, ...currentMenu } });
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
      groupId: row.groupId, dishId: row.dishId, chosenListingId: row.chosenListingId, quantity: row.quantity,
      chosenListingState: !chosen ? 'NONE' : chosen.priceStatus === 'INVALID' ? 'INVALID' : chosen.availability,
      status: row.status as CandidateStatus, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
      statusChangedAt: row.statusChangedAt.toISOString(), expiresAt: row.expiresAt?.toISOString() ?? null,
      removalReason: row.removalReason as CandidateDTO['removalReason'], dish,
      ...await this.restorable(tx, row),
    };
  }
  /** 只有用户自己移走的菜能恢复（撤销）；清空、替换、过期的不能。 */
  private async restorable(tx: Prisma.TransactionClient, row: Candidate): Promise<Pick<CandidateDTO, 'canRestore' | 'restoreBlockedReason'>> {
    if (row.status !== 'DELETED' || row.removalReason !== 'USER') return { canRestore: false, restoreBlockedReason: 'NOT_RESTORABLE' };
    if (await this.full(tx, row.userId, row.groupId)) return { canRestore: false, restoreBlockedReason: 'LIMIT_REACHED' };
    return { canRestore: true, restoreBlockedReason: null };
  }
  private async full(tx: Prisma.TransactionClient, userId: string, groupId: string): Promise<boolean> {
    const { settings } = await getUserSettings(tx, userId);
    return await tx.candidate.count({ where: { groupId, status: 'ACTIVE', ...currentMenu } }) >= settings.candidateLimit;
  }
  private fresh(now: Date) {
    // 删掉或过期的菜再次加入时按新候选处理：一份、不指定平台、排到最前。
    return { status: 'ACTIVE', createdAt: now, updatedAt: now, statusChangedAt: now,
      chosenListingId: null, expiresAt: null, removalReason: null, quantity: 1 };
  }

  async listGroups(userId: string): Promise<{ items: CandidateGroupDTO[]; limit: number }> {
    return this.write(userId, async (tx, now) => {
      const items = (await this.groups(tx, userId, now)).map((row) => this.groupDto(row));
      return { items, limit: (await getUserSettings(tx, userId)).settings.groupLimit };
    });
  }
  async createGroup(userId: string, name?: string): Promise<CandidateGroupDTO> {
    return this.write(userId, async (tx, now) => {
      const rows = await tx.candidateGroup.findMany({ where: { userId }, select: { name: true, position: true } });
      // 降低上限不删已有分组，只是不能再建。
      if (rows.length >= (await getUserSettings(tx, userId)).settings.groupLimit) throw new AppError('CANDIDATE_GROUP_LIMIT_REACHED');
      const taken = new Set(rows.map((row) => row.name));
      for (let i = 1; !name; i++) if (!taken.has(`分组${i}`)) name = `分组${i}`;
      const position = rows.reduce((max, row) => Math.max(max, row.position + 1), 0);
      return this.groupDto(await tx.candidateGroup.create({ data: { userId, name, position, createdAt: now, updatedAt: now }, include: groupInclude }));
    });
  }
  async reorderGroups(userId: string, groupIds: string[]): Promise<{ items: CandidateGroupDTO[] }> {
    return this.write(userId, async (tx, now) => {
      const rows = await this.groups(tx, userId, now);
      const positions = new Map(groupIds.map((id, index) => [id, index]));
      // 必须恰好覆盖当前用户的全部分组，避免覆盖另一端的新增或删除。
      if (positions.size !== rows.length || rows.some(row => !positions.has(row.id))) {
        throw new AppError('CANDIDATE_STATE_CONFLICT');
      }
      const items: CandidateGroupDTO[] = [];
      for (const row of rows) {
        const position = positions.get(row.id)!;
        if (position !== row.position) {
          await tx.candidateGroup.update({ where: { id: row.id }, data: { position, updatedAt: now } });
        }
        items[position] = this.groupDto(position === row.position ? row : { ...row, position, updatedAt: now });
      }
      return { items };
    });
  }
  async renameGroup(userId: string, groupId: string, name: string): Promise<CandidateGroupDTO> {
    return this.write(userId, async (tx, now) => {
      const group = await this.group(tx, userId, groupId, now);
      return this.groupDto(await tx.candidateGroup.update({ where: { id: group.id }, data: { name, updatedAt: now }, include: groupInclude }));
    });
  }
  async deleteGroup(userId: string, groupId: string): Promise<void> {
    return this.write(userId, async (tx, now) => {
      const group = await this.group(tx, userId, groupId, now);
      // 组里的候选和店铺平台随分组一起删掉。
      await tx.candidateGroup.delete({ where: { id: group.id } });
    });
  }
  async chooseGroupShopListing(userId: string, groupId: string, shopId: string, shopListingId: string | null): Promise<CandidateGroupDTO> {
    return this.write(userId, async (tx, now) => {
      const group = await this.group(tx, userId, groupId, now);
      const key = { groupId_shopId: { groupId: group.id, shopId } };
      if (shopListingId === null) await tx.candidateGroupShop.deleteMany({ where: { groupId: group.id, shopId, ...currentListing } });
      else {
        // Identity-only read, like getOfferDishId: A owns everything else about the listing.
        const listing = await tx.shopListing.findUnique({ where: { id: shopListingId, shop: { archived: false } }, select: { shopId: true, availability: true } });
        if (!listing) throw new AppError('NOT_FOUND');
        if (listing.shopId !== shopId) throw new AppError('VALIDATION_ERROR');
        if (listing.availability !== 'AVAILABLE') throw new AppError('OFFER_NOT_SELECTABLE');
        await tx.candidateGroupShop.upsert({ where: key, create: { groupId: group.id, shopId, shopListingId }, update: { shopListingId } });
      }
      await tx.candidateGroup.update({ where: { id: group.id }, data: { updatedAt: now } });
      return this.groupDto(await this.group(tx, userId, group.id, now));
    });
  }

  async add(userId: string, dishId: string, groupId?: string): Promise<CandidateDTO> {
    return this.write(userId, async (tx, now) => {
      const group = await this.group(tx, userId, groupId, now);
      const key = { groupId_dishId: { groupId: group.id, dishId } };
      const current = await tx.candidate.findUnique({ where: key });
      if (current?.status === 'ACTIVE') return this.dto(tx, current);
      await this.dish(tx, dishId);
      if (await this.full(tx, userId, group.id)) throw new AppError('CANDIDATE_LIMIT_REACHED');
      return this.dto(tx, current
        ? await tx.candidate.update({ where: key, data: this.fresh(now) })
        : await tx.candidate.create({ data: { groupId: group.id, userId, dishId, ...this.fresh(now) } }));
    });
  }
  async list(userId: string, { status = 'ACTIVE', page = 1, pageSize = 20, groupId }: {
    status?: CandidateStatus; page?: number; pageSize?: number; groupId?: string;
  } = {}) {
    return this.write(userId, async (tx, now) => {
      if (groupId) await this.group(tx, userId, groupId, now);
      const where = { userId, status, ...currentMenu, ...(groupId ? { groupId } : {}) };
      const total = await tx.candidate.count({ where });
      const skip = (page - 1) * pageSize;
      const rows = skip >= total ? [] : await tx.candidate.findMany({ where, skip, take: pageSize,
        orderBy: [{ createdAt: 'desc' }, { dishId: 'desc' }, { groupId: 'desc' }] });
      // Queue same-shape dish lookups together so Prisma can batch findUnique calls.
      const items = await Promise.all(rows.map(row => this.dto(tx, row)));
      return { items, page, pageSize, total, capabilities: { retentionConfigured: false, restoreConfigured: true } };
    });
  }
  async chooseOffer(userId: string, dishId: string, chosenListingId: string | null, groupId?: string): Promise<CandidateDTO> {
    return this.update(userId, dishId, { chosenListingId }, groupId);
  }
  async update(userId: string, dishId: string, { chosenListingId, quantity }: { chosenListingId?: string | null; quantity?: number }, groupId?: string): Promise<CandidateDTO> {
    if (quantity !== undefined && (!Number.isInteger(quantity) || quantity < 1 || quantity > 9)) throw new AppError('VALIDATION_ERROR');
    return this.write(userId, async (tx, now) => {
      const group = await this.group(tx, userId, groupId, now);
      const current = await this.getRow(tx, group.id, dishId); this.active(current);
      if (chosenListingId !== undefined && chosenListingId !== null) {
        const owner = await this.catalog.getOfferDishId(tx, chosenListingId);
        if (!owner) throw new AppError('NOT_FOUND');
        if (owner !== dishId) throw new AppError('VALIDATION_ERROR');
        const offer = (await this.dish(tx, dishId)).offers.find((offer) => offer.id === chosenListingId);
        if (!offer) throw new AppError('INTERNAL_ERROR');
        if (offer.availability !== 'AVAILABLE' || offer.priceStatus === 'INVALID') throw new AppError('OFFER_NOT_SELECTABLE');
      }
      return this.dto(tx, await tx.candidate.update({ where: { groupId_dishId: { groupId: group.id, dishId } }, data: { chosenListingId, quantity, updatedAt: now } }));
    });
  }
  async remove(userId: string, dishId: string, groupId?: string): Promise<void> {
    return this.write(userId, async (tx, now) => {
      const group = await this.group(tx, userId, groupId, now);
      const row = await this.getRow(tx, group.id, dishId); if (row.status !== 'ACTIVE') return;
      await tx.candidate.update({ where: { groupId_dishId: { groupId: group.id, dishId } },
        data: { status: 'DELETED', removalReason: 'USER', updatedAt: now, statusChangedAt: now } });
    });
  }
  /** 带 groupId 只清空这一组；不带则清空所有分组（分组本身保留）。 */
  async clear(userId: string, groupId?: string): Promise<void> {
    return this.write(userId, async (tx, now) => {
      if (groupId) await this.group(tx, userId, groupId, now);
      await tx.candidate.updateMany({ where: { userId, status: 'ACTIVE', ...currentMenu, ...(groupId ? { groupId } : {}) },
        data: { status: 'DELETED', removalReason: 'CLEAR', updatedAt: now, statusChangedAt: now } });
    });
  }
  async restore(userId: string, dishId: string, groupId?: string): Promise<CandidateDTO> {
    return this.write(userId, async (tx, now) => {
      const group = await this.group(tx, userId, groupId, now);
      const row = await this.getRow(tx, group.id, dishId);
      // 撤销移除：份数、平台选择和原来的排序位置（createdAt）都照旧。
      if (row.status !== 'DELETED' || row.removalReason !== 'USER') throw new AppError('CANDIDATE_STATE_CONFLICT');
      await this.dish(tx, dishId);
      if (await this.full(tx, userId, group.id)) throw new AppError('CANDIDATE_LIMIT_REACHED');
      return this.dto(tx, await tx.candidate.update({ where: { groupId_dishId: { groupId: group.id, dishId } },
        data: { status: 'ACTIVE', removalReason: null, expiresAt: null, updatedAt: now, statusChangedAt: now } }));
    });
  }
  async replace(userId: string, fromDishId: string, toDishId: string, groupId?: string): Promise<CandidateDTO> {
    if (fromDishId === toDishId) throw new AppError('VALIDATION_ERROR');
    return this.write(userId, async (tx, now) => {
      const group = await this.group(tx, userId, groupId, now);
      this.active(await this.getRow(tx, group.id, fromDishId)); await this.dish(tx, toDishId);
      const key = { groupId_dishId: { groupId: group.id, dishId: toDishId } };
      const target = await tx.candidate.findUnique({ where: key });
      if (target?.status === 'ACTIVE') throw new AppError('CANDIDATE_STATE_CONFLICT');
      await tx.candidate.update({ where: { groupId_dishId: { groupId: group.id, dishId: fromDishId } },
        data: { status: 'DELETED', removalReason: 'REPLACED', updatedAt: now, statusChangedAt: now } });
      // 换入以前删过的菜同样按新候选处理。
      return this.dto(tx, target
        ? await tx.candidate.update({ where: key, data: this.fresh(now) })
        : await tx.candidate.create({ data: { groupId: group.id, userId, dishId: toDishId, ...this.fresh(now) } }));
    });
  }
  async random(userId: string): Promise<{ item: DishDTO | null }> {
    return this.write(userId, async (tx) => {
      const rows = await tx.candidate.findMany({ where: { userId, status: 'ACTIVE', ...currentMenu }, select: { dishId: true }, distinct: ['dishId'], orderBy: { dishId: 'asc' } });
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

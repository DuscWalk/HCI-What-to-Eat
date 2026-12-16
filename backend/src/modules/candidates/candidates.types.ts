import type { Prisma } from '@prisma/client';
import type { Availability, DishDTO } from '../catalog/index.js';

export type CandidateStatus = 'ACTIVE' | 'DELETED' | 'EXPIRED';
export type CandidateDTO = {
  groupId: string; dishId: string; chosenListingId: string | null; quantity: number;
  chosenListingState: 'NONE' | Availability | 'INVALID'; status: CandidateStatus;
  createdAt: string; updatedAt: string; statusChangedAt: string; expiresAt: string | null;
  removalReason: 'USER' | 'CLEAR' | 'REPLACED' | null; dish: DishDTO;
  canRestore: boolean; restoreBlockedReason: 'POLICY_PENDING' | 'NOT_RESTORABLE' | 'LIMIT_REACHED' | null;
};

export type CandidateGroupDTO = {
  id: string; name: string; position: number; createdAt: string; updatedAt: string;
  /** 组里明确指定了下单平台的店铺；没列出的店由前端按最低估价自动选。 */
  shops: { shopId: string; shopListingId: string }[];
};

// A supplies current resolved dish DTOs using the supplied transaction.
export interface CandidateCatalog {
  getDish(tx: Prisma.TransactionClient, dishId: string): Promise<DishDTO | null>;
  getOfferDishId(tx: Prisma.TransactionClient, offerId: string): Promise<string | null>;
}

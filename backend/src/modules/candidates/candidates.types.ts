import type { Prisma } from '@prisma/client';
import type { Availability, DishDTO } from '../../contracts/catalog.js';

export type CandidateStatus = 'ACTIVE' | 'DELETED' | 'EXPIRED';
export type CandidateDTO = {
  dishId: string; chosenListingId: string | null;
  chosenListingState: 'NONE' | Availability | 'INVALID'; status: CandidateStatus;
  createdAt: string; updatedAt: string; statusChangedAt: string; expiresAt: string | null;
  removalReason: 'USER' | 'CLEAR' | 'REPLACED' | null; dish: DishDTO;
  canRestore: boolean; restoreBlockedReason: 'POLICY_PENDING' | 'NOT_RESTORABLE' | 'LIMIT_REACHED' | null;
};

// A supplies current resolved dish DTOs using the supplied transaction.
export interface CandidateCatalog {
  getDish(tx: Prisma.TransactionClient, dishId: string): Promise<DishDTO | null>;
  getOfferDishId(tx: Prisma.TransactionClient, offerId: string): Promise<string | null>;
}

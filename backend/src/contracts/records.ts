import type { PlatformCode } from './catalog.js';

// v2 record DTO contract consumed by B; C owns record persistence.
export type RecordDTO = {
  id: string; requestId: string; shopId: string; shopListingId: string | null;
  platformCode: PlatformCode | null; dishId: string | null;
  kind: 'SELECTED' | 'CANDIDATE_NOT_SELECTED' | 'PREVIOUSLY_ORDERED'; source: 'USER_ACTION' | 'MOCK_HISTORY';
  occurredAt: string; shopNameSnapshot: string; dishNameSnapshot: string | null; reason: string | null;
  useForRecommendation: boolean; createdAt: string; updatedAt: string;
};


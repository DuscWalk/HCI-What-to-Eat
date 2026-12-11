import type { PlatformCode } from './catalog.js';

// One occasion with multiple dishes; C owns persistence and whole-occasion editing.
export type RecordDTO = {
  id: string; requestId: string; shopId: string; shopListingId: string | null;
  platformCode: PlatformCode | null; dishes: { dishId: string; dishNameSnapshot: string }[];
  kind: 'SELECTED' | 'CANDIDATE_NOT_SELECTED' | 'PREVIOUSLY_ORDERED'; source: 'USER_ACTION' | 'MOCK_HISTORY';
  occurredAt: string; shopNameSnapshot: string; reason: string | null;
  useForRecommendation: boolean; createdAt: string; updatedAt: string;
};

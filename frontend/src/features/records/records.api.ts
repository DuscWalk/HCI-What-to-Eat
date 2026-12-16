export type RecordKind = 'SELECTED' | 'CANDIDATE_NOT_SELECTED' | 'PREVIOUSLY_ORDERED';
export interface MemoryRecord {
  id: string;
  requestId: string;
  shopId: string;
  shopListingId: string | null;
  platformCode: 'MEITUAN' | 'ELEME' | null;
  dishes: { dishId: string; dishNameSnapshot: string; imageUrl?: string | null }[];
  kind: RecordKind;
  source: 'USER_ACTION' | 'MOCK_HISTORY';
  occurredAt: string;
  shopNameSnapshot: string;
  reason: string | null;
  useForRecommendation: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface ShopHistory {
  shopId: string;
  shopName: string;
  imageUrl?: string | null;
  kinds: RecordKind[];
  counts: { selected: number; candidateNotSelected: number; previouslyOrdered: number };
  lastOccurredAt: string;
}
export interface Page<T> { items: T[]; page: number; pageSize: number; total: number }

import { apiRequest, type ApiRequestOptions } from '../../api/http';
import { requestMessage } from '../../requestMessage';

export async function request<T>(path: string, options?: ApiRequestOptions): Promise<T> {
  try { return await apiRequest<T>(path, options); }
  catch (error) { throw new Error(requestMessage(error)); }
}

export const labels: Record<RecordKind, string> = {
  SELECTED: '最终选定', CANDIDATE_NOT_SELECTED: '候选未选', PREVIOUSLY_ORDERED: '曾点过（模拟）',
};
export const dateLabel = (date: string) => new Intl.DateTimeFormat('zh-CN', {
  month: 'long', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
}).format(new Date(date));

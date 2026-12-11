export type RecordKind = 'SELECTED' | 'CANDIDATE_NOT_SELECTED' | 'PREVIOUSLY_ORDERED';
export interface MemoryRecord {
  id: string;
  requestId: string;
  shopId: string;
  shopListingId: string | null;
  platformCode: 'MEITUAN' | 'ELEME' | null;
  dishes: { dishId: string; dishNameSnapshot: string }[];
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
  kinds: RecordKind[];
  counts: { selected: number; candidateNotSelected: number; previouslyOrdered: number };
  lastOccurredAt: string;
}
export interface Page<T> { items: T[]; page: number; pageSize: number; total: number }

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...init, credentials: 'same-origin',
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
  });
  if (response.status === 204) return undefined as T;
  const body = await response.json();
  if (!response.ok) throw new Error(body.error?.message ?? '请求失败，请稍后重试');
  return body.data;
}

export const labels: Record<RecordKind, string> = {
  SELECTED: '最终选定', CANDIDATE_NOT_SELECTED: '候选未选', PREVIOUSLY_ORDERED: '曾点过（模拟）',
};
export const dateLabel = (date: string) => new Intl.DateTimeFormat('zh-CN', {
  month: 'long', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
}).format(new Date(date));

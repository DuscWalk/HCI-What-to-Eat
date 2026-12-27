import { apiRequest } from './http';
export type PlatformCode = 'MEITUAN' | 'ELEME';
export type Offer = {
  id: string; shopListingId: string; platformCode: PlatformCode; availability: string; etaMinutes: number | null; priceStatus: string;
  price: {
    totalCents: number | null;
    components?: {
      dishCents?: number | null;
      packagingCents?: number | null;
      deliveryCents?: number | null;
      discountCents?: number | null;
    };
  } | null;
};
export type ShopListing = {
  snapshotDate?: string; isSample?: boolean; videoSample?: boolean; id: string; platformCode: PlatformCode;
  availability: string; etaMinutes?: number | null; deliveryFeeCents?: number | null; distanceMeters?: number;
  deliveryFeeMinimumCents?: number; deliveryFeeAtMinimumCents?: number; deliveryFeeApproximate?: boolean;
};
export type CandidateDish = { id: string; name: string; imageUrl: string | null; randomEligible?: boolean; shop: { id: string; name: string; platformListings: ShopListing[] }; offers: Offer[]; lowestComparableOfferId: string | null };
export type Candidate = { groupId: string; dishId: string; dish: CandidateDish; chosenListingId: string | null; chosenListingState: string; status: 'ACTIVE' | 'DELETED' | 'EXPIRED'; canRestore: boolean; restoreBlockedReason: string | null; expiresAt: string | null; quantity: number };
export type CandidatePage = { items: Candidate[]; total: number; page: number; pageSize: number; capabilities: { retentionConfigured: boolean; restoreConfigured: boolean } };
/** 候选分组；shops 是组里明确指定了下单平台的店。 */
export type CandidateGroup = { id: string; name: string; position: number; shops: { shopId: string; shopListingId: string }[] };
export const platformLabels = { MEITUAN: '美团', ELEME: '饿了么' };
export const CANDIDATE_MAX_QUANTITY = 9;
export const CANDIDATE_GROUP_NAME_MAX = 12;
const inGroup = (groupId?: string) => groupId ? `groupId=${encodeURIComponent(groupId)}` : '';
const dishPath = (dishId: string, groupId?: string, suffix = '') => `/candidates/${encodeURIComponent(dishId)}${suffix}${groupId ? `?${inGroup(groupId)}` : ''}`;
/** 不带 groupId 时读所有分组的候选，每条都带 groupId。 */
export async function fetchCandidates(status = 'ACTIVE', groupId?: string, signal?: AbortSignal): Promise<CandidatePage> {
  const query = (page: number) => `/candidates?status=${status}&pageSize=100&page=${page}${groupId ? `&${inGroup(groupId)}` : ''}`;
  const first = await apiRequest<CandidatePage>(query(1), { signal });
  const items = [...first.items];
  for (let page = 2; items.length < first.total; page++) {
    const next = await apiRequest<CandidatePage>(query(page), { signal });
    items.push(...next.items);
    if (!next.items.length) break;
  }
  return { ...first, items };
}
export const fetchCandidateGroups = (signal?: AbortSignal) => apiRequest<{ items: CandidateGroup[]; limit: number }>('/candidate-groups', { signal });
export const createCandidateGroup = (name?: string) => apiRequest<CandidateGroup>('/candidate-groups', { method: 'POST', body: name ? { name } : {} });
export const reorderCandidateGroups = (groupIds: string[]) => apiRequest<{ items: CandidateGroup[] }>('/candidate-groups/order', { method: 'PUT', body: { groupIds } });
export const renameCandidateGroup = (groupId: string, name: string) => apiRequest<CandidateGroup>(`/candidate-groups/${encodeURIComponent(groupId)}`, { method: 'PATCH', body: { name } });
export const deleteCandidateGroup = (groupId: string) => apiRequest<void>(`/candidate-groups/${encodeURIComponent(groupId)}`, { method: 'DELETE' });
export const addCandidate = (dishId: string, groupId?: string) => apiRequest<Candidate>(dishPath(dishId, groupId), { method: 'PUT', body: {} });
export const removeCandidate = (dishId: string, groupId?: string) => apiRequest<void>(dishPath(dishId, groupId), { method: 'DELETE' });
export const chooseCandidateOffer = (dishId: string, chosenListingId: string | null, groupId?: string) => apiRequest<Candidate>(dishPath(dishId, groupId), { method: 'PATCH', body: { chosenListingId } });
export const setCandidateQuantity = (dishId: string, quantity: number, groupId?: string) => apiRequest<Candidate>(dishPath(dishId, groupId), { method: 'PATCH', body: { quantity } });
export const restoreCandidate = (dishId: string, groupId?: string) => apiRequest<Candidate>(dishPath(dishId, groupId, '/restore'), { method: 'POST', body: {} });
export const replaceCandidate = (fromDishId: string, toDishId: string, groupId?: string) => apiRequest<Candidate>(`/candidates/replace${groupId ? `?${inGroup(groupId)}` : ''}`, { method: 'POST', body: { fromDishId, toDishId } });
/** 只清空这一组的菜，分组本身保留。 */
export const clearCandidateGroup = (groupId: string) => apiRequest<void>(`/candidates?${inGroup(groupId)}`, { method: 'DELETE' });
export const randomCandidate = () => apiRequest<{ item: CandidateDish | null }>('/candidates/random');
/** 线上站点是 http，非安全上下文里没有 crypto.randomUUID，退回用 getRandomValues 拼一个 v4 UUID。 */
export function newRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
export type SelectionInput = { requestId: string; shopId: string; shopListingId: string | null; dishIds: string[] };
export const confirmSelection = (input: SelectionInput) =>
  apiRequest<{ id: string }>('/selections', { method: 'POST', body: { ...input, recordAlternatives: true } });
export const cancelSelection = (recordId: string) => apiRequest<void>(`/records/${encodeURIComponent(recordId)}`, { method: 'DELETE' });

/**
 * 份数先在界面上改好，再按 key 逐个写回服务器；连点时只发最后的份数。
 * shown 给刷新列表时用，免得服务器上的旧份数把刚点的数字盖回去。
 */
export function createQuantityQueue(write: (key: string, quantity: number) => Promise<unknown>, onError: (error: unknown) => void | Promise<void>) {
  type Write = { shown: number; wanted?: number; done: Promise<void> };
  const writes = new Map<string, Write>();
  return {
    shown: (key: string) => writes.get(key)?.shown,
    async flush() { await Promise.allSettled([...writes.values()].map(entry => entry.done)); },
    set(key: string, quantity: number) {
      const pending = writes.get(key);
      if (pending) { pending.shown = pending.wanted = quantity; return; }
      const entry: Write = { shown: quantity, wanted: quantity, done: Promise.resolve() };
      entry.done = (async () => {
        try {
          for (let wanted = entry.wanted; wanted !== undefined; wanted = entry.wanted) {
            entry.wanted = undefined;
            await write(key, wanted);
          }
        } catch (error) { writes.delete(key); await onError(error); }
        finally { writes.delete(key); }
      })();
      writes.set(key, entry);
    },
    /** 删除前先等这道菜还在路上的份数写完，并丢掉还没发出的。 */
    async settle(key: string) {
      const pending = writes.get(key);
      if (pending) { pending.wanted = undefined; await pending.done; }
    },
  };
}

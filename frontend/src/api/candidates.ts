import { apiRequest } from './http';
export type Offer = { id: string; shopListingId: string; platformCode: 'MEITUAN' | 'ELEME'; availability: string; etaMinutes: number | null; priceStatus: string; price: { totalCents: number | null } | null };
export type CandidateDish = { id: string; name: string; imageUrl: string | null; shop: { id: string; name: string; platformListings: { id: string; platformCode: 'MEITUAN' | 'ELEME'; availability: string }[] }; offers: Offer[]; lowestComparableOfferId: string | null };
export type Candidate = { dishId: string; dish: CandidateDish; chosenListingId: string | null; chosenListingState: string; status: 'ACTIVE' | 'DELETED' | 'EXPIRED'; canRestore: boolean; restoreBlockedReason: string | null; expiresAt: string | null; quantity: number };
export type CandidatePage = { items: Candidate[]; total: number; page: number; pageSize: number; capabilities: { retentionConfigured: boolean; restoreConfigured: boolean } };
export const platformLabels = { MEITUAN: '美团', ELEME: '饿了么' };
export async function fetchCandidates(status = 'ACTIVE'): Promise<CandidatePage> {
  const first = await apiRequest<CandidatePage>(`/candidates?status=${status}&pageSize=100&page=1`);
  const items = [...first.items];
  for (let page = 2; items.length < first.total; page++) {
    const next = await apiRequest<CandidatePage>(`/candidates?status=${status}&pageSize=100&page=${page}`);
    items.push(...next.items);
    if (!next.items.length) break;
  }
  return { ...first, items };
}
export const addCandidate = (dishId: string) => apiRequest<Candidate>(`/candidates/${encodeURIComponent(dishId)}`, { method: 'PUT', body: {} });
export const removeCandidate = (dishId: string) => apiRequest<void>(`/candidates/${encodeURIComponent(dishId)}`, { method: 'DELETE' });
export const chooseCandidateOffer = (dishId: string, chosenListingId: string | null) => apiRequest<Candidate>(`/candidates/${encodeURIComponent(dishId)}`, { method: 'PATCH', body: { chosenListingId } });
export const CANDIDATE_MAX_QUANTITY = 9;
export const setCandidateQuantity = (dishId: string, quantity: number) => apiRequest<Candidate>(`/candidates/${encodeURIComponent(dishId)}`, { method: 'PATCH', body: { quantity } });
export const restoreCandidate = (dishId: string) => apiRequest<Candidate>(`/candidates/${encodeURIComponent(dishId)}/restore`, { method: 'POST', body: {} });
export const replaceCandidate = (fromDishId: string, toDishId: string) => apiRequest<Candidate>('/candidates/replace', { method: 'POST', body: { fromDishId, toDishId } });
export const randomCandidate = () => apiRequest<{ item: CandidateDish | null }>('/candidates/random');
export type SelectionInput = { requestId: string; shopId: string; shopListingId: string | null; dishIds: string[] };
export const confirmSelection = (input: SelectionInput) => apiRequest<unknown>('/selections', { method: 'POST', body: input });

import { apiRequest, ensureSession } from './http';

type ListingDTO = { id: string; availability: string; etaMinutes: number | null; ratingTenths: number | null;
  salesCount: number | null; negativeReviewRatePermille: number | null };
type ShopDTO = { id: string; name: string; imageUrl: string | null; category: string | null; distanceMeters: number | null;
  platformListings: ListingDTO[] };
type OfferDTO = { id: string; shopListingId: string; availability: string; salesCount: number | null;
  priceStatus: string; price: { totalCents: number | null } | null };
type DishDTO = { category?: string | null; id: string; name: string; imageUrl: string | null; tasteTags: string[] | null;
  shop: ShopDTO; offers: OfferDTO[]; lowestComparableOfferId: string | null };
type Page<T> = { items: T[]; total: number; page: number; pageSize: number };
export type DisplayDish = { category?: string; id: string; name: string; image: string; taste: string; price: number | null;
  sales: number | null; offerId?: string | null; tag?: string };
export type RecommendationReason = { kind: 'TASTE'; tag: string } | { kind: 'FREQUENT' };
export type DisplayShop = { reason?: RecommendationReason; id: string; name: string; category: string; image: string; tags: string[];
  meituan?: { url: string; capturedOn: string; salesLabel: string; deliveryFee: number; featuredIds: string[] };
  distance: number | null; eta: number | null; rating: number | null; sales: number | null;
  negativeReviewRatePermille: number | null; dishes: DisplayDish[]; matchedDishIds?: string[]; nameMatchedDishIds?: string[];
  relatedDishLabels?: Record<string, string> };
export type LiveConditions = { budget: number; eta: number; tasteTags: string[] };
type Novelty = 'FAMILIAR_SHOP_NEW_DISH' | 'LOW_RISK_NEW_SHOP' | 'HIGH_RATED_NEW_SHOP' | 'HIGH_RATED_PICK';
export type RecommendationPage = { items: { shop: DisplayShop; dish: DisplayDish; novelty?: Novelty; reason?: RecommendationReason; matchedTasteTags?: string[] }[]; offset: number; pageSize: number; total: number };

function displayShop(shop: ShopDTO, listing?: ListingDTO): DisplayShop {
  const chosen = listing ?? shop.platformListings.find((item) => item.availability === 'AVAILABLE');
  const category = shop.category?.trim();
  return { id: shop.id, name: shop.name, category: category || '其他', image: shop.imageUrl ?? '/food/fallback.svg',
    tags: category ? [category] : [], distance: shop.distanceMeters, eta: chosen?.etaMinutes ?? null,
    rating: chosen?.ratingTenths == null ? null : chosen.ratingTenths / 10, sales: chosen?.salesCount ?? null,
    negativeReviewRatePermille: chosen?.negativeReviewRatePermille ?? null, dishes: [] };
}
function displayDish(dish: DishDTO, offerId = dish.lowestComparableOfferId) {
  const offer = dish.offers.find((item) => item.id === offerId && item.availability === 'AVAILABLE' && item.priceStatus === 'COMPLETE');
  const value: DisplayDish = { category: dish.category?.trim() || undefined, id: dish.id, name: dish.name, image: dish.imageUrl ?? '/food/fallback.svg',
    taste: dish.tasteTags?.join('、') || '口味未提供', price: offer?.price?.totalCents == null ? null : offer.price.totalCents / 100,
    sales: offer?.salesCount ?? null, offerId: offer?.id ?? null };
  return { value, listing: dish.shop.platformListings.find((item) => item.id === offer?.shopListingId) };
}

export async function fetchDiscovery(input: { query: string; category: string; sort: string; homeSeed?: number }, signal?: AbortSignal, anonymous = false): Promise<DisplayShop[]> {
  const params = new URLSearchParams({ pageSize: '100', view: 'compact', sort: input.sort === '评分优先' ? 'RATING' : input.sort === '距离最近' ? 'DISTANCE' : 'QUALITY' });
  if (input.query.trim()) params.set('q', input.query.trim());
  if (input.category !== '全部美食') params.set('category', input.category);
  if (params.get('sort') === 'QUALITY' && !params.has('q') && !params.has('category')) {
    params.set('refreshSeed', Math.floor((input.homeSeed ?? Math.random()) * 2 ** 32).toString(16).padStart(8, '0'));
  }
  const items: DisplayShop[] = [];
  let total = 0;
  for (let page = 1; page === 1 || items.length < total; page++) {
    params.set('page', String(page));
    const result = await apiRequest<Page<{ shop: ShopDTO; dishes: Omit<DishDTO, 'shop'>[]; reason?: RecommendationReason; matchedDishIds?: string[];
      nameMatchedDishIds?: string[]; relatedDishLabels?: Record<string, string> }>>(`/discovery?${params}`, { signal, anonymous });
    total = result.total;
    for (const row of result.items) {
      const converted = row.dishes.map((dish) => displayDish({ ...dish, shop: row.shop }));
      items.push({ ...displayShop(row.shop, converted[0]?.listing), dishes: converted.map((dish) => dish.value),
        reason: row.reason, matchedDishIds: row.matchedDishIds, nameMatchedDishIds: row.nameMatchedDishIds, relatedDishLabels: row.relatedDishLabels });
    }
    if (!result.items.length) break;
  }
  return items;
}

export async function fetchDishRecommendations(conditions: LiveConditions, offset: number, {
  signal, hasAccount = false, pageSize,
}: { signal?: AbortSignal; hasAccount?: boolean; pageSize?: number } = {}): Promise<RecommendationPage> {
  if (!hasAccount) await ensureSession();
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const data = await apiRequest<{ items: { dish: DishDTO; lowestMatchingOfferId: string | null; novelty?: Novelty; reason?: RecommendationReason; matchedTasteTags?: string[] }[];
    offset: number; pageSize: number; total: number }>('/recommendations/dishes', { method: 'POST', signal, body: {
    conditions: { ...(conditions.budget ? { maxPriceCents: Math.round(conditions.budget * 100) } : {}),
      ...(conditions.eta ? { maxEtaMinutes: conditions.eta } : {}),
      // Omitted means inherit authorized saved tastes; [] would explicitly erase them for this request.
      ...(conditions.tasteTags.length ? { tasteTags: conditions.tasteTags } : {}) }, offset, pageSize,
  } });
  return { ...data, items: data.items.map(({ dish, lowestMatchingOfferId, novelty, reason, matchedTasteTags }) => {
    const converted = displayDish(dish, lowestMatchingOfferId);
    return { shop: displayShop(dish.shop, converted.listing), dish: converted.value, novelty, reason, matchedTasteTags };
  }) };
}

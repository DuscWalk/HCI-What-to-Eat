// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { fetchDiscovery, fetchDishRecommendations } from './discovery';

function row() {
  const listing = { id: 'platform-1', availability: 'AVAILABLE', ratingTenths: 49, salesCount: 200,
    etaMinutes: 25, negativeReviewRatePermille: 20 };
  const shop = { id: 'database-shop', name: '数据库商家', category: '家常炒菜', imageUrl: null,
    distanceMeters: 600, platformListings: [listing] };
  const offer = { id: 'offer-1', shopListingId: listing.id, availability: 'AVAILABLE', etaMinutes: 25,
    salesCount: 55, priceStatus: 'COMPLETE', price: { totalCents: 2690, components: { dishCents: 2290, deliveryCents: 400 } } };
  const dish = { id: 'database-dish', name: '数据库菜品', shop, imageUrl: null, tasteTags: ['家常'],
    offers: [offer], lowestComparableOfferId: offer.id };
  return { shop, dish, offer };
}
it('uses server search and sorting and displays the dish price before delivery and UUIDs', async () => {
  const data = row();
  const { shop, ...compactDish } = data.dish;
  const fetch = vi.fn().mockResolvedValue(Response.json({ data: { items: [{ shop, dishes: [compactDish],
    matchedDishIds: [data.dish.id], nameMatchedDishIds: [] }], total: 1 } }));
  vi.stubGlobal('fetch', fetch);
  const shops = await fetchDiscovery({ query: ' 炒饭 ', category: '家常炒菜', sort: '距离最近' });
  expect(shops[0]).toMatchObject({ id: 'database-shop', tags: ['家常炒菜'], rating: 4.9, sales: 200,
    matchedDishIds: [data.dish.id], nameMatchedDishIds: [],
    dishes: [{ id: 'database-dish', offerId: 'offer-1', price: 22.9, sales: 55 }] });
  const url = new URL(fetch.mock.calls[0]![0], 'http://local');
  expect(url.pathname).toBe('/api/v1/discovery');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({ q: '炒饭', category: '家常炒菜', sort: 'DISTANCE', view: 'compact' });
});
it('keeps unknown metrics and unusable prices null instead of inventing values', async () => {
  const data = row();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data: { items: [{
    shop: { ...data.shop, category: null, distanceMeters: null, platformListings: [] },
    dishes: [{ ...data.dish, shop: { ...data.shop, platformListings: [] }, offers: [], lowestComparableOfferId: null }],
  }], total: 1 } })));
  const shops = await fetchDiscovery({ query: '', category: '全部美食', sort: '综合推荐' });
  expect(shops[0]).toMatchObject({ tags: [], rating: null, sales: null, eta: null, distance: null,
    dishes: [{ price: null, offerId: null, sales: null }] });
});

it('shares one refresh seed across home pages and sends a fresh seed on reload', async () => {
  const { shop, dish } = row();
  const fetch = vi.fn().mockImplementation(async () => Response.json({ data: { items: [{ shop, dishes: [dish] }], total: 2 } }));
  vi.stubGlobal('fetch', fetch);
  const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0.25).mockReturnValueOnce(0.75);
  try {
    const browse = { query: '', category: '全部美食', sort: '综合推荐' };
    await fetchDiscovery(browse);
    await fetchDiscovery(browse);
    const seeds = fetch.mock.calls.map(([url]) => new URL(url, 'http://local').searchParams.get('refreshSeed'));
    expect(seeds).toEqual(['40000000', '40000000', 'c0000000', 'c0000000']);
  } finally {
    random.mockRestore();
  }
});
it('creates a session then requests the next server batch with price in cents', async () => {
  const { dish } = row();
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ data: { expiresAt: '2099-01-01' } }))
    .mockResolvedValueOnce(Response.json({ data: { items: [{ dish, lowestMatchingOfferId: 'offer-1' }], total: 3, offset: 2, pageSize: 2 } }));
  vi.stubGlobal('fetch', fetch);
  const result = await fetchDishRecommendations({ budget: 25, eta: 30, tasteTags: ['家常'] }, 2, { pageSize: 2 });
  expect(fetch.mock.calls[0]![0]).toBe('/api/v1/session');
  expect(fetch.mock.calls[1]![0]).toBe('/api/v1/recommendations/dishes');
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({ conditions: { maxPriceCents: 2500, maxEtaMinutes: 30, tasteTags: ['家常'] }, offset: 2, pageSize: 2 });
  expect(result).toMatchObject({ offset: 2, total: 3, pageSize: 2, items: [{ dish: { id: 'database-dish', price: 22.9 } }] });
});

it('omits tasteTags for unlimited taste so authorized long-term preferences remain effective', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ data: { expiresAt: '2099-01-01' } }))
    .mockResolvedValueOnce(Response.json({ data: { items: [], total: 0, offset: 0, pageSize: 3 } }));
  vi.stubGlobal('fetch', fetch);
  await fetchDishRecommendations({ budget: 0, eta: 0, tasteTags: [] }, 0);
  expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({ conditions: {}, offset: 0 });
});

it('passes all selected preferences without saving them, and preserves the server novelty marker', async () => {
  const { dish } = row();
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ data: { items: [{ dish, lowestMatchingOfferId: 'offer-1',
    novelty: 'HIGH_RATED_NEW_SHOP', matchedTasteTags: ['家常', '海鲜'] }], total: 1, offset: 0, pageSize: 3 } }));
  vi.stubGlobal('fetch', fetch);
  const page = await fetchDishRecommendations({ budget: 25, eta: 30, tasteTags: ['家常', '海鲜', '芝士'] }, 0, { hasAccount: true, pageSize: 3 });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetch.mock.calls[0]![1].body).conditions).toEqual({ maxPriceCents: 2500, maxEtaMinutes: 30, tasteTags: ['家常', '海鲜', '芝士'] });
  expect(page.items[0]?.novelty).toBe('HIGH_RATED_NEW_SHOP');
  expect(page.items[0]?.matchedTasteTags).toEqual(['家常', '海鲜']);
});

it('carries the server reason through both discovery adapters without inferring it from the dish', async () => {
  const { shop, dish } = row();
  const reason = { kind: 'TASTE', tag: '海鲜' };
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ data: { items: [{ shop, dishes: [dish], reason }], total: 1 } }))
    .mockResolvedValueOnce(Response.json({ data: { items: [{ dish, reason }], total: 1, offset: 0, pageSize: 3 } }));
  vi.stubGlobal('fetch', fetch);
  const shops = await fetchDiscovery({ query: '', category: '全部美食', sort: '综合推荐' });
  expect(shops[0]?.reason).toEqual(reason);
  const page = await fetchDishRecommendations({ budget: 0, eta: 0, tasteTags: [] }, 0, { hasAccount: true });
  expect(page.items[0]?.reason).toEqual(reason);
});

it('holds the same home order across tab refreshes without locking other searches to it', async () => {
  const fetch = vi.fn().mockImplementation(async () => Response.json({ data: { items: [], total: 0 } }));
  vi.stubGlobal('fetch', fetch);
  const browse = { query: '', category: '全部美食', sort: '综合推荐', homeSeed: 0.25 };
  await fetchDiscovery(browse);
  await fetchDiscovery({ ...browse, query: '芝士' });
  await fetchDiscovery(browse);
  expect(fetch.mock.calls.map(([url]) => new URL(url, 'http://local').searchParams.get('refreshSeed')))
    .toEqual(['40000000', null, '40000000']);
});

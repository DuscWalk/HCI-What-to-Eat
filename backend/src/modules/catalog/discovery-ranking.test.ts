import { expect, it } from 'vitest';
import type { RecommendationReason } from '../semantics/profile.js';
import { discoveryQualityScore } from './discovery.js';
import { rankDiscovery } from './discovery-ranking.js';
import type { DishDTO, ShopDTO, ShopListingDTO } from './catalog.types.js';
import type { RecommendationHistoryRecord } from '../recommendation/recommendation.types.js';

const now = new Date('2026-12-17T00:00:00Z');

it('shares personalized positions across tastes by slider weight, leaving room for quality and exploration', () => {
  const group = (tag: string) => Array.from({ length: 30 }, (_, i) => shop(tag + i, tag));
  const shops = [...group('其他'), ...group('甲'), ...group('乙')];
  const rank = (甲: number, 乙: number) => rankDiscovery(shops, { sort: 'QUALITY', refreshSeed: '12345678' },
    item => item.shop.id.startsWith('其他') ? 1 : 0.6,
    { 家常: 0, 清淡: 0, 甜口: 0, 香辣: 0, 酸辣: 0, 甲, 乙 }, [], now).slice(0, 20);
  for (const [first, second] of [[100, 40], [40, 100]] as const) {
    const feed = rank(first, second);
    const count = (tag: string) => feed.filter(item => item.shop.id.startsWith(tag)).length;
    expect(count('甲')).toBeGreaterThanOrEqual(first / 10);
    expect(count('乙')).toBeGreaterThanOrEqual(second / 10);
    expect(count('其他')).toBeGreaterThanOrEqual(5);
    expect(new Set(feed).size).toBe(20);
  }
});

it('reduces category personalization when only a small minority of shops match', () => {
  const others = Array.from({ length: 20 }, (_, i) => shop(String(i), '其他'));
  const match = shop('匹配', '清淡');
  const rank = (shops: typeof others) => rankDiscovery(shops, { sort: 'QUALITY', category: '家常炒菜' },
    item => item === match ? 0.9 : 1, { 清淡: 100 }, [], now);
  expect(rank([...others, match])[0]).toBe(others[0]);
  expect(rank([others[0]!, match])[0]).toBe(match);
});

function shop(id: string, taste: string, category = '家常炒菜') {
  return {
    shop: { id, name: id, category } as ShopDTO,
    dishes: [{ name: '小炒', category: '家常炒菜', tasteTags: [taste], offers: [{ availability: 'AVAILABLE' }] }] as DishDTO[],
  };
}

it('does not spend category preference positions on default tastes when a preferred taste is available', () => {
  const shops = Array.from({ length: 20 }, (_, i) => shop(String(i), i < 10 ? '家常' : '酸辣'));
  const feed = rankDiscovery(shops, { sort: 'QUALITY', category: '家常炒菜' },
    row => Number(row.shop.id) < 10 ? 1 : 0.95,
    { 酸辣: 100, 清淡: 100 }, [], now);
  expect(feed.slice(0, 10).filter(row => row.dishes[0]!.tasteTags!.includes('酸辣')).length).toBeGreaterThanOrEqual(3);
});

it('interleaves other flavors even when the user has one maximum preference', () => {
  const shops = ['辣1', '辣2', '辣3', '辣4', '辣5'].map(id => shop(id, '香辣'));
  shops.push(shop('清淡', '清淡'), shop('家常', '家常'));
  const ranked = rankDiscovery(shops, { sort: 'QUALITY' }, () => 1, { 香辣: 100 }, [], now);
  const firstOtherTaste = (items: typeof shops) => items.findIndex(item => !item.shop.id.startsWith('辣'));
  expect(firstOtherTaste(ranked)).toBeGreaterThan(0);
  expect(firstOtherTaste(ranked)).toBeLessThan(5);
  const strongerMatches = rankDiscovery(shops, { sort: 'QUALITY' }, item => item.shop.id.startsWith('辣') ? 1 : 0.9,
    { 香辣: 100 }, [], now);
  expect(firstOtherTaste(strongerMatches)).toBeGreaterThan(firstOtherTaste(ranked));
  expect(firstOtherTaste(strongerMatches)).toBeLessThan(5);
  expect(new Set(ranked).size).toBe(shops.length);
});

it('boosts relevant food categories and ignores meal tastes for drink categories and explicit sorts', () => {
  const food = [shop('甲', '清淡'), shop('乙', '香辣')];
  expect(rankDiscovery(food, { sort: 'QUALITY', category: '家常炒菜' }, () => 1, { 香辣: 100 }, [], now)[0]).toBe(food[1]);
  expect(rankDiscovery(food, { sort: 'QUALITY', category: '奶茶咖啡' }, () => 1, { 香辣: 100 }, [], now)).toEqual(food);
  expect(rankDiscovery(food, { sort: 'RATING' }, () => 1, { 香辣: 100 }, [], now)).toEqual(food);
  expect(rankDiscovery(food, { sort: 'QUALITY' }, () => 1, {}, [], now)).toEqual(food);
});

it.each(['清淡', '甜口', '自定义'])('scales the boost for %s by its share of available dishes', (tag) => {
  const broad = shop('甲', tag);
  const sparse = shop('乙', tag);
  const matchingDish = shop('匹配模板', tag).dishes[0]!;
  const unrelatedDish = shop('菜单模板', '其他').dishes[0]!;
  broad.dishes.push(...['2', '3', '4'].map(id => ({ ...matchingDish, id })));
  sparse.dishes.push(...['2', '3', '4'].map(id => ({ ...unrelatedDish, id })));

  const quality = (item: typeof broad) => item === broad ? 0.7 : 0.91;
  expect(rankDiscovery([sparse, broad], { sort: 'QUALITY' }, quality, { [tag]: 100 }, [], now))
    .toEqual([broad, sparse]);
});

it('smooths small-sample taste affinity so a 1/1 side dish does not outrank a deeper menu match', () => {
  const single = shop('单品店', '清淡');
  const dedicated = shop('专营店', '清淡');
  dedicated.dishes.push(
    { ...shop('t', '清淡').dishes[0]!, id: '2' },
    { ...shop('t', '家常').dishes[0]!, id: '3' },
  );
  expect(rankDiscovery([single, dedicated], { sort: 'QUALITY', category: '家常炒菜' }, () => 0.8, { 清淡: 100 }, [], now))
    .toEqual([dedicated, single]);
});

it('does not use dishes outside the selected category as taste evidence', () => {
  const unrelated = shop('甲', '香辣');
  unrelated.dishes[0]!.name = '香辣拌面';
  unrelated.dishes[0]!.category = '粉面饺子';
  const matching = shop('乙', '香辣');

  expect(rankDiscovery([unrelated, matching], { sort: 'QUALITY', category: '家常炒菜' }, () => 1,
    { 香辣: 100 }, [], now)).toEqual([matching, unrelated]);
});

it('expands related tags and infers softer taste evidence for untagged dishes and cuisines', () => {
  const explicit = shop('明标辣店', '香辣');
  const heavy = shop('重口店', '重口');
  const byDishName = shop('菜名推断店', '其他', '中餐');
  byDishName.dishes[0] = { ...byDishName.dishes[0]!, name: '水煮鱼', category: '招牌', tasteTags: [] };
  const byCuisine = shop('未标注川菜', '其他', '川菜');
  byCuisine.dishes[0] = { ...byCuisine.dishes[0]!, name: '招牌菜', category: '招牌', tasteTags: null };
  const neutral = shop('普通店', '清淡');

  const prefs = { 香辣: 100, 家常: 0, 清淡: 0, 酸辣: 0, 甜口: 0 };
  const chain = [explicit, heavy, byDishName, byCuisine, neutral];
  for (let index = 0; index < chain.length - 1; index++) {
    const stronger = chain[index]!;
    const weaker = chain[index + 1]!;
    expect(rankDiscovery([weaker, stronger], { sort: 'QUALITY' }, () => 1, prefs, [], now))
      .toEqual([stronger, weaker]);
  }
});

it('puts two preferred high-match shops first before interleaving quality and keeps 0-weight shops demoted', () => {
  const mild1 = shop('清淡1', '清淡');
  const mild2 = shop('清淡2', '清淡');
  const mild3 = shop('清淡3', '清淡');
  const neutral = shop('其他高分', '其他');
  const disliked = shop('重口高分', '重口');
  const ranked = rankDiscovery([disliked, neutral, mild3, mild2, mild1], { sort: 'QUALITY', refreshSeed: '12345678' },
    item => item === disliked ? 0.99 : item === neutral ? 0.95 : item === mild1 ? 0.92 : item === mild2 ? 0.86 : 0.78,
    { 清淡: 100, 香辣: 0, 家常: 0, 酸辣: 0, 甜口: 0 }, [], now);

  expect(ranked.slice(0, 2)).toEqual([mild1, mild2]);
  expect(ranked[2]).toBe(neutral);
  expect(ranked.at(-1)).toBe(disliked);
  expect(ranked).toHaveLength(5);
});

it('does not promote a lower-quality shop via frozen exploration on category pages without refreshSeed', () => {
  const better = shop('bc9d8b06-dbb2-4574-8ac6-a030c89c582c', '清淡');
  const worse = shop('6ba40bf6-768e-47ff-8bd4-61552fcf6570', '清淡');
  const third = shop('42c16dc9-bd77-47c5-8ee6-4874812e05b7', '清淡');
  const scores = new Map([[better, 0.85], [worse, 0.75], [third, 0.70]]);
  expect(rankDiscovery([worse, third, better], { sort: 'QUALITY', category: '家常炒菜' },
    item => scores.get(item)!, { 清淡: 100 }, [], now)).toEqual([better, worse, third]);
});

it('calibrates discoveryQualityScore with log-compressed sales, effective rating/defect ranges and light proximity', () => {
  const listing = (salesCount: number, ratingTenths: number, negativeReviewRatePermille: number, etaMinutes: number): ShopListingDTO =>
    ({ salesCount, ratingTenths, negativeReviewRatePermille, etaMinutes } as ShopListingDTO);
  const highQuality = discoveryQualityScore({ distanceMeters: 1100 }, listing(1288, 49, 18, 30), 3250)!;
  const highSales = discoveryQualityScore({ distanceMeters: 1300 }, listing(3250, 47, 45, 32), 3250)!;
  const farther = discoveryQualityScore({ distanceMeters: 4500 }, listing(1288, 49, 18, 55), 3250)!;
  expect(highQuality).toBeGreaterThan(highSales);
  expect(highQuality).toBeGreaterThan(farther);
  expect(discoveryQualityScore({ distanceMeters: 500 }, listing(100, 48, 10, 20), 100)).not.toBeNull();
  expect(discoveryQualityScore({ distanceMeters: 500 }, { ...listing(100, 48, 10, 20), salesCount: null }, 100)).toBeNull();
});

it('uses selections as a bounded history boost and treats unselected candidates as weaker interest', () => {
  const shops = [shop('甲', '清淡'), shop('乙', '香辣'), shop('丙', '家常')];
  const record = { id: 'first', userId: 'user', shopId: '乙', dishId: null, source: 'USER_ACTION',
    occurredAt: now, deletedAt: null, useForRecommendation: true } as const;
  const history: RecommendationHistoryRecord[] = [
    { ...record, kind: 'SELECTED' }, { ...record, id: 'second', shopId: '丙', kind: 'CANDIDATE_NOT_SELECTED' },
  ];
  expect(rankDiscovery(shops, { sort: 'QUALITY' }, () => 0.5, {}, history, now)).toEqual([shops[1], shops[2], shops[0]]);
  expect(rankDiscovery(shops, { sort: 'QUALITY' }, item => item === shops[0] ? 0.7 : 0.5, {}, history, now)[0]).toBe(shops[0]);
});

it('varies close matches with the refresh seed and keeps the same seed stable', () => {
  const shops = Array.from({ length: 8 }, (_, index) => shop(`店${index}`, '家常'));
  const rank = (refreshSeed: string) => rankDiscovery(shops, { sort: 'QUALITY', refreshSeed }, () => 0.8, {}, [], now);
  const first = rank('00000001');
  expect(rank('00000001')).toEqual(first);
  expect(rank('00000002')).not.toEqual(first);
  expect(new Set(first)).toEqual(new Set(shops));
});

it('reports only actual preferred placements or repeat orders without changing ranking or shop objects', () => {
  const food = [shop('甲', '清淡'), shop('乙', '香辣')];
  const history: RecommendationHistoryRecord[] = [1, 2].map(i => ({
    id: `order-${i}`, userId: 'user', shopId: '甲', dishId: null, kind: 'SELECTED',
    source: 'USER_ACTION', occurredAt: now, deletedAt: null, useForRecommendation: true,
  }));
  const reasons = new Map<string, RecommendationReason>();
  const ranked = rankDiscovery(food, { sort: 'QUALITY' }, () => 1, { 香辣: 90 }, history, now, undefined, reasons);
  expect(ranked[0]).toBe(food[1]);
  expect(ranked[1]).toBe(food[0]);
  expect(reasons.get('乙')).toEqual({ kind: 'TASTE', tag: '香辣' });
  expect(reasons.get('甲')).toEqual({ kind: 'FREQUENT' });
  for (const query of [{ sort: 'RATING' }, { sort: 'DISTANCE' }, { sort: 'QUALITY', q: '小炒' }] as const) {
    reasons.clear();
    rankDiscovery(food, query, () => 1, { 香辣: 90 }, history, now, undefined, reasons);
    expect(reasons.size).toBe(0);
  }
  rankDiscovery(food, { sort: 'QUALITY' }, () => 1, { 香辣: 50, 清淡: 0 },
    [history[0]!, { ...history[1]!, kind: 'CANDIDATE_NOT_SELECTED' }], now, undefined, reasons);
  expect(reasons.size).toBe(0);
});

import { expect, it } from 'vitest';
import { rankDiscovery } from './discovery-ranking.js';
import type { DishDTO, ShopDTO } from './catalog.types.js';
import type { RecommendationHistoryRecord } from '../recommendation/recommendation.types.js';

const now = new Date('2026-12-17T00:00:00Z');

function shop(id: string, taste: string, category = '家常炒菜') {
  return {
    shop: { id, name: id, category } as ShopDTO,
    dishes: [{ name: '小炒', category: '家常炒菜', tasteTags: [taste], offers: [{ availability: 'AVAILABLE' }] }] as DishDTO[],
  };
}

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

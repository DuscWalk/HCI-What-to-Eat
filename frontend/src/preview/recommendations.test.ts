import { expect, it } from 'vitest';
import { shops, type PreviewShop } from './catalog';
import { rankPreviewDishes } from './recommendations';

function shop(id: string, patch: Partial<PreviewShop> = {}): PreviewShop {
  return { ...shops[0]!, id, sales: 1000, rating: 4.5, negativeReviewRatePermille: 20,
    dishes: [{ ...shops[0]!.dishes[0]!, id: `${id}-dish`, price: 20 }], ...patch };
}
const unrestricted = { budget: 0, eta: 0, tasteTags: [] };

it('uses the agreed equal-weight formula and includes all eligible dishes', () => {
  const first = shop('a');
  first.dishes.push({ ...first.dishes[0]!, id: 'a-second' });
  const reference = shop('b', { sales: 2000, rating: 1, negativeReviewRatePermille: 1000 });
  const catalog = [reference, first];
  const before = structuredClone(catalog);
  const result = rankPreviewDishes(catalog, unrestricted);
  expect(result.map(({ dish }) => dish.id)).toEqual(['a-dish', 'a-second', 'b-dish']);
  expect(result[0]!.qualityScore).toBeCloseTo((0.5 + 0.9 + 0.98) / 3);
  expect(catalog).toEqual(before);
});

it('excludes filtered shops and unknown quality from the sales denominator', () => {
  const valid = shop('valid');
  const unknown = shop('unknown', { sales: 100000, negativeReviewRatePermille: null });
  const expensive = shop('expensive', { sales: 200000,
    dishes: [{ ...valid.dishes[0]!, id: 'expensive-dish', price: 80 }] });
  const result = rankPreviewDishes([unknown, expensive, valid], { ...unrestricted, budget: 20 });
  expect(result.map(({ shop }) => shop.id)).toEqual(['valid', 'unknown']);
  expect(result[0]!.qualityScore).toBeCloseTo((1 + 0.9 + 0.98) / 3);
  expect(result[1]!.qualityScore).toBeNull();
});

it('handles zero sales and applies all three conditions without filling an empty result', () => {
  const catalog = [shop('zero', { sales: 0, eta: 25 })];
  expect(rankPreviewDishes(catalog, unrestricted)[0]!.qualityScore).toBeCloseTo((0.9 + 0.98) / 3);
  expect(rankPreviewDishes(catalog, { budget: 19, eta: 30, tasteTags: ['家常'] })).toEqual([]);
  expect(rankPreviewDishes(catalog, { budget: 20, eta: 24, tasteTags: ['家常'] })).toEqual([]);
  expect(rankPreviewDishes(catalog, { budget: 20, eta: 25, tasteTags: ['清淡'] })).toEqual([]);
});

it('keeps the best nonzero matches on the single-tag preview menu', () => {
  const first = shop('a');
  first.dishes.push({ ...first.dishes[0]!, id: 'light', taste: '清淡' });
  const ids = (...tasteTags: string[]) => rankPreviewDishes([first], { ...unrestricted, tasteTags }).map(({ dish }) => dish.id);
  expect(ids('家常', '甜口')).toEqual(['a-dish']);
  expect(ids('家常', '清淡')).toEqual(['a-dish', 'light']);
  expect(ids('甜口', '辣')).toEqual([]);
});

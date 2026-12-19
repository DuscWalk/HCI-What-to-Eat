import { describe, test, expect } from 'vitest';
import { fixtureId, makeContext, makeEntry, makeHistory, RECOMMENDATION_NOW as now } from '../../testing/recommendation.js';
import { computeDishRecommendations } from './recommendation.core.js';
import { DEFAULT_DRAWER_POLICY } from './recommendation.policy.js';
import type { RecommendInput } from './recommendation.types.js';
import { newShopPick, reserveNovelty } from './novelty.js';

const consents = { taste: true, history: true, healthGoal: false };
const authorized = makeContext({ consents, records: [] });
const entry = (n: number) => makeEntry(n, n * 100 + 1);
function high(n: number) {
  const item = entry(n);
  Object.assign(item.shop.platformListings[0]!, { ratingTenths: 48, salesCount: 1000, negativeReviewRatePermille: null });
  return item;
}
function draw(catalog: ReturnType<typeof entry>[], options: Partial<RecommendInput> = {}, offset = 0, size = 3) {
  const input = { catalog, conditions: {}, now, context: authorized, ...options };
  return computeDishRecommendations(input, offset, input.conditions.tasteTags ?? [], size).data;
}
const regular = (n: number) => [1, 2].map(i => makeHistory({ id: fixtureId(n * 10 + i), shopId: fixtureId(n),
  dishId: fixtureId(n * 100 + 1), occurredAt: new Date(now.getTime() - 10 * 86400000) }));

describe('dish drawer novelty', () => {
  test('promotes one matching new shop, keeping the first choices and displaced dishes available on later pages', () => {
    const catalog = [entry(1), entry(2), entry(3), entry(4), entry(5), high(6), high(7)];
    const first = draw(catalog);
    expect(first.items.map(item => item.dish.shopId)).toEqual([1, 2, 6].map(fixtureId));
    expect(first.items[2]).toMatchObject({ novelty: 'HIGH_RATED_NEW_SHOP', qualityScore: null });
    expect(draw(catalog, {}, 3).items.map(item => item.dish.shopId)).toEqual([3, 4, 7].map(fixtureId));
    expect(draw(catalog, {}, 6).items.map(item => item.dish.shopId)).toEqual([fixtureId(5)]);
    expect(draw(catalog, {}, 7).items).toEqual([]);
    expect(draw(catalog, {}, 1).items.map(item => item.dish.shopId)).toEqual([2, 6, 3].map(fixtureId));
    expect(draw(catalog, {}, 0, 1).items[0]?.dish.shopId).toBe(fixtureId(1));
  });
  test('marks only one familiar untried dish; requires known dishes and two eligible meals', () => {
    const catalog = [entry(1), makeEntry(1, 102), high(2)];
    const records = regular(1);
    const items = draw(catalog, { context: makeContext({ consents, records }) }).items;
    expect(items.filter(item => item.novelty).map(item => [item.dish.id, item.novelty])).toEqual([[fixtureId(102), 'FAMILIAR_SHOP_NEW_DISH']]);
    for (const patch of [{ deletedAt: now }, { useForRecommendation: false }, { dishId: null }, { userId: fixtureId(999) },
      { occurredAt: new Date(+now + 1) }, { id: records[0]!.id }, { kind: 'CANDIDATE_NOT_SELECTED' as const }]) {
      const context = makeContext({ consents, records: [records[0]!, { ...records[1]!, ...patch }] });
      expect(draw(catalog, { context }).items.some(item => item.novelty === 'FAMILIAR_SHOP_NEW_DISH')).toBe(false);
    }
    expect(draw(catalog, { context: makeContext({ records }) }).items.every(item => !item.novelty)).toBe(true);
  });
  test('only uses the displayed offer; never borrows a higher rating or bypasses budget, ETA, allergens or dislikes', () => {
    const item = high(1), listing = item.shop.platformListings[0]!;
    const cheaper = { ...listing, id: fixtureId(2012), platformCode: 'ELEME' as const, ratingTenths: 42 };
    item.shop.platformListings.push(cheaper);
    item.dishListings = [...item.dishListings, { ...item.dishListings[0]!, id: fixtureId(4022), shopListingId: cheaper.id, priceCents: 800 }];
    expect(draw([item]).items[0]?.novelty).toBeUndefined();
    expect(draw([item], { conditions: { maxPriceCents: 900 } }).items[0]?.novelty).toBeUndefined();
    cheaper.etaMinutes = 40;
    expect(draw([item], { conditions: { maxEtaMinutes: 20 } }).items[0]?.novelty).toBe('HIGH_RATED_NEW_SHOP');
    expect(draw([item], { conditions: { maxPriceCents: 900, maxEtaMinutes: 20 } }).total).toBe(0);
    item.dish.allergenTags = ['虾'];
    expect(draw([item], { conditions: { avoidTags: ['虾'] } }).total).toBe(0);
    const context = makeContext({ consents, records: [], authorizedPreferences: { tasteWeights: { 辣: 0 } } });
    expect(draw([item], { context, conditions: { maxEtaMinutes: 20 } }).items[0]?.novelty).toBeUndefined();
  });
  test('uses documented complete metrics or a separate conservative high-rating fallback', () => {
    const listing = high(1).shop.platformListings[0]!;
    const evaluate = (patch: Partial<typeof listing>) => newShopPick({ ...listing, ...patch }, 1000, DEFAULT_DRAWER_POLICY);
    expect(evaluate({})).toBe('HIGH_RATED_NEW_SHOP');
    expect(evaluate({ negativeReviewRatePermille: 30, ratingTenths: 47, salesCount: 500 })).toBe('LOW_RISK_NEW_SHOP');
    for (const patch of [{ ratingTenths: null }, { salesCount: null }, { ratingTenths: 47 }, { salesCount: 999 },
      { negativeReviewRatePermille: 31 }, { negativeReviewRatePermille: 10, salesCount: 499 },
      { negativeReviewRatePermille: 10, ratingTenths: 46 }]) expect(evaluate(patch)).toBeUndefined();
    expect(newShopPick({ ...listing, negativeReviewRatePermille: 12 }, 1000000, DEFAULT_DRAWER_POLICY)).toBeUndefined();
    expect(newShopPick(listing, 1000, { ...DEFAULT_DRAWER_POLICY, lowRiskMinimumScore: null })).toBeUndefined();
  });
  test('a deterministic permutation for all batch sizes, including same-shop replacements and partial final pages', () => {
    for (const size of [1, 2, 3, 4, 5]) for (let mask = 0; mask < 256; mask++) {
      const list = Array.from({ length: 8 }, (_, i) => ({ value: { dish: { shopId: String(i % 4) } },
        novelty: mask & (1 << i) ? 'HIGH_RATED_NEW_SHOP' as const : undefined }));
      const { result, selected } = reserveNovelty(list, size);
      expect(new Set(result)).toEqual(new Set(list));
      expect(result.length).toBe(list.length);
      if (size === 1 || mask === 0) expect(result).toEqual(list);
      for (let i = 0; i < result.length; i += size) {
        const batch = result.slice(i, i + size);
        const picks = batch.filter(item => selected.has(item));
        expect(picks.length).toBe(batch.some(item => item.novelty) ? 1 : 0);
        if (size > 1 && result.slice(i).some(item => item.novelty)) expect(picks.length).toBe(1);
      }
    }
  });
});

describe('one-off dietary choices', () => {
  test('matches custom aliases, literal menu details and explicit features, not inferred recipes or negated ingredients', () => {
    const catalog = [1, 2, 3, 4, 5, 6].map(entry);
    catalog[0]!.dish.name = '奶酪焗饭';
    catalog[1]!.description = '芝士、松露';
    catalog[2]!.dish.name = '不含芝士的披萨';
    catalog[2]!.dish.tasteTags = ['芝士'];
    catalog[3]!.semanticFeatures = [{ name: '芝士', evidence: 'related', quote: '披萨' }];
    catalog[4]!.semanticFeatures = [{ name: '芝士', evidence: 'excluded', quote: '不含芝士' }];
    catalog[4]!.dish.tasteTags = ['芝士'];
    catalog[5]!.dish.name = '三文鱼沙拉';
    const ids = (...tasteTags: string[]) => draw(catalog, { context: makeContext(), conditions: { tasteTags } }).items.map(item => item.dish.shopId);
    expect(ids('芝士')).toEqual([fixtureId(1), fixtureId(2)]);
    expect(ids('CHEESE')).toEqual(ids('芝士'));
    expect(ids('芝士', '松露')).toEqual([fixtureId(2), fixtureId(1)]);
    expect(ids('海鲜')).toEqual([fixtureId(6)]);
    expect(ids('没有匹配的自定义名称')).toEqual([]);
  });

  test('pairs the full match with complementary partial matches and a high-rated suggestion without history', () => {
    const [burger, cake, toast, beef, rice, soup] = [entry(1), entry(2), entry(3), high(4), high(5), entry(6)] as const;
    burger.dish.name = '培根芝士牛肉堡';
    cake.dish.name = '芝士芋泥蛋糕';
    toast.dish.name = '奶酪吐司';
    beef.dish.name = '广式酱牛肉';
    rice.dish.name = '白米饭';
    soup.dish.name = '牛腩汤';
    const context = makeContext({ consents: { ...consents, history: false }, authorizedPreferences: { tasteWeights: { 芝士: 90 } } });
    Object.defineProperty(context, 'records', { get: () => { throw new Error('History is off'); } });
    const conditions = { tasteTags: ['芝士', '牛肉'] };
    const catalog = [rice, toast, soup, beef, burger, cake];
    const first = draw(catalog, { context, conditions });
    expect(first.total).toBe(5);
    expect(first.items.map(item => [item.dish.name, item.matchedTasteTags, item.novelty])).toEqual([
      [burger.dish.name, ['芝士', '牛肉'], undefined],
      [cake.dish.name, ['芝士'], undefined],
      [beef.dish.name, ['牛肉'], 'HIGH_RATED_PICK'],
    ]);
    expect(draw(catalog, { context, conditions, policy: { ...DEFAULT_DRAWER_POLICY, lowRiskMinimumScore: null } })
      .items.every(item => !item.novelty)).toBe(true);
    expect(draw(catalog, { context, conditions: { ...conditions, maxPriceCents: 999 } }).total).toBe(0);
    beef.shop.platformListings[0]!.ratingTenths = 47;
    expect(draw(catalog, { context, conditions }).items.every(item => !item.novelty)).toBe(true);
  });

  test('keeps a full match from the same shop ahead of a new dish and rotates shops between batches', () => {
    const first = entry(1), second = makeEntry(1, 102), third = makeEntry(1, 103);
    const b = entry(2), c = entry(3), d = entry(4);
    first.dish.name = '芝士牛肉堡';
    for (const item of [second, third, b, c, d]) item.dish.name = '牛肉饭';
    const catalog = [third, second, d, first, c, b];
    const options = { conditions: { tasteTags: ['芝士', '牛肉'] }, context: makeContext({ consents, records: regular(1) }) };
    const firstPage = draw(catalog, options);
    expect(firstPage.items.map(x => x.dish.id)).toEqual([first, b, c].map(x => x.dish.id));
    const nextPage = draw(catalog, options, 3);
    expect(nextPage.items[0]?.dish.id).toBe(d.dish.id);
    expect(nextPage.items.filter(x => x.novelty).map(x => x.novelty)).toEqual(['FAMILIAR_SHOP_NEW_DISH']);
  });

  test('balances preferences even without a perfect match, without counting aliases twice', () => {
    const [a, b, c, d] = [entry(1), entry(2), entry(3), entry(4)] as const;
    a.dish.name = '芝士蛋糕';
    b.dish.name = '奶酪吐司';
    c.dish.name = '芝士焗饭';
    d.dish.name = '牛肉面';
    const conditions = { tasteTags: ['芝士', 'cheese', '牛肉'] };
    const page = draw([c, b, d, a], { conditions });
    expect(page.items.map(item => item.dish.id)).toEqual([a, d, b].map(item => item.dish.id));
    expect(page.items.map(item => item.matchedTasteTags)).toEqual([['芝士', 'cheese'], ['牛肉'], ['芝士', 'cheese']]);
  });

  test('paginates the mixed sequence deterministically for all batch sizes, without displacing the strongest match', () => {
    const catalog = Array.from({ length: 14 }, (_, i) => {
      const item = i % 3 ? entry(i + 1) : high(i + 1);
      item.dish.name = i === 1 ? '芝士牛肉饭' : i % 2 ? '芝士吐司' : '牛肉面';
      return item;
    });
    const conditions = { tasteTags: ['芝士', '牛肉'] };
    const reversed = [...catalog].reverse();
    for (const size of [1, 2, 3, 4, 5]) {
      const pages = Array.from({ length: Math.ceil(catalog.length / size) }, (_, i) =>
        draw(catalog, { conditions }, i * size, size));
      const items = pages.flatMap(p => p.items);
      expect(items[0]?.dish.name).toBe('芝士牛肉饭');
      expect(items.length).toBe(catalog.length);
      expect(new Set(items.map(item => item.dish.id))).toEqual(new Set(catalog.map(item => item.dish.id)));
      for (const page of pages) {
        expect(page.total).toBe(catalog.length);
        expect(page.items.filter(item => item.novelty).length).toBeLessThanOrEqual(1);
      }
      for (const offset of [0, 1, 4, 12, 14, 15]) {
        expect(draw(reversed, { conditions }, offset, size).items).toEqual(items.slice(offset, offset + size));
      }
    }
  });

  test('chooses the best match within the budget and delivery time, not before them', () => {
    const all = entry(1), pair = entry(2), single = entry(3), unrelated = entry(4);
    all.dish.name = '芝士海鲜饭';
    pair.dish.name = '奶酪饭';
    all.dish.tasteTags = pair.dish.tasteTags = single.dish.tasteTags = ['家常'];
    all.dishListings[0]!.packagingFeeCents = 100;
    pair.shop.platformListings[0]!.etaMinutes = 25;
    const tasteTags = ['家常', '芝士', '海鲜'];
    for (const catalog of [[all, pair, single, unrelated], [unrelated, single, pair, all]]) {
      const matches = (maxPriceCents: number, maxEtaMinutes: number) =>
        draw(catalog, { conditions: { tasteTags, maxPriceCents, maxEtaMinutes } }).items.map(item => item.matchedTasteTags);
      expect(matches(1100, 25)).toEqual([tasteTags, ['家常', '芝士'], ['家常']]);
      expect(matches(1099, 25)).toEqual([['家常', '芝士'], ['家常']]);
      expect(matches(1099, 24)).toEqual([['家常']]);
      expect(matches(999, 25)).toEqual([]);
    }
  });

  test('keeps all nonzero matches in tiers after hard constraints, including later pages', () => {
    const [all, pair, otherPair, one, none] = [entry(1), entry(2), entry(3), high(4), high(5)] as const;
    all.dish.name = '芝士三文鱼松露饭';
    all.dish.allergenTags = ['鸡蛋'];
    pair.dish.name = '奶酪松露饭';
    otherPair.dish.name = '三文鱼松露饭';
    one.dish.name = '芝士饭';
    none.dish.name = '米饭';
    const catalog = [none, one, all, pair, otherPair];
    const tasteTags = ['芝士', '海鲜', '松露'];
    const exact = draw(catalog, { conditions: { tasteTags } });
    expect(exact.total).toBe(4);
    expect(exact.items[0]).toMatchObject({ dish: { name: all.dish.name }, matchedTasteTags: tasteTags });
    expect(exact.items.map(item => item.dish.name)).toEqual([all, pair, otherPair].map(x => x.dish.name));
    expect(draw(catalog, { conditions: { tasteTags } }, 3).items[0]).toMatchObject({
      dish: { name: one.dish.name }, novelty: 'HIGH_RATED_NEW_SHOP', matchedTasteTags: ['芝士'],
    });
    const conditions = { tasteTags, avoidTags: ['鸡蛋'] };
    const best = draw(catalog, { conditions });
    expect(best.total).toBe(3);
    expect(best.items.map(item => item.matchedTasteTags)).toEqual([['芝士', '松露'], ['海鲜', '松露'], ['芝士']]);
    for (const offset of [0, 1, 2]) {
      const page = draw(catalog, { conditions }, offset, 1);
      expect(page.total).toBe(3);
      expect(page.items).toEqual(best.items.slice(offset, offset + 1));
    }
    expect(draw([one, none], { conditions }).items.map(item => item.matchedTasteTags)).toEqual([['芝士']]);
    expect(draw([none], { conditions }).items).toEqual([]);
    expect(draw([one, otherPair], { conditions: { tasteTags: [...tasteTags, '奶酪', 'cheese'] } }).items
      .map(item => item.matchedTasteTags)).toEqual([['海鲜', '松露'], ['芝士', '奶酪', 'cheese']]);
  });
});

test('explains the strongest positive contribution only if it actually helps the dish', () => {
  const dish = entry(1);
  dish.dish.name = '芝士牛肉饭';
  const explain = (tasteWeights: Record<string, number>, taste = true) => draw([dish], { context: makeContext({
    consents: { ...consents, taste }, authorizedPreferences: { tasteWeights }, records: [],
  }) }).items[0]?.reason;
  expect(explain({ 芝士: 70, 牛肉: 90 })).toEqual({ kind: 'TASTE', tag: '牛肉' });
  expect(explain({ 芝士: 80, 牛肉: 0 })).toBeUndefined();
  expect(explain({ 芝士: 50 })).toBeUndefined();
  expect(explain({ 芝士: 100 }, false)).toBeUndefined();
  const visits = regular(1);
  expect(draw([dish], { context: makeContext({ consents, records: visits }), conditions: { tasteTags: [] } })
    .items[0]?.reason).toEqual({ kind: 'FREQUENT' });
});

test('keeps an explicit request ahead of conflicting saved weights; uses long-term scores within each tier', () => {
  const [usual, both, single] = [entry(1), entry(2), entry(3)] as const;
  usual.dish.name = '芝士焗饭';
  both.dish.name = '海鲜牛肉饭';
  single.dish.name = '芝士海鲜饭';
  const catalog = [usual, both, single];
  const context = makeContext({ consents: { ...consents, history: false },
    authorizedPreferences: { tasteWeights: { 芝士: 100, 牛肉: 0 } } });
  const choose = (tasteTags?: string[], maxPriceCents?: number) => draw(catalog,
    { context, conditions: { tasteTags, maxPriceCents } }).items;
  expect(choose()[0]?.reason).toEqual({ kind: 'TASTE', tag: '芝士' });
  expect(choose([]).every(x => !x.reason)).toBe(true);
  expect(choose(['海鲜']).map(x => x.dish.name)).toEqual(['芝士海鲜饭', '海鲜牛肉饭']);
  expect(choose(['海鲜', '牛肉']).map(x => x.dish.name)).toEqual(['海鲜牛肉饭', '芝士海鲜饭']);
  both.dishListings[0]!.priceCents = 2500;
  const partial = choose(['海鲜', '牛肉'], 1500);
  expect(partial.map(x => x.matchedTasteTags)).toEqual([['海鲜']]);
  expect(partial[0]?.reason).toBeUndefined();
  expect(choose()[0]?.reason).toEqual({ kind: 'TASTE', tag: '芝士' });
});

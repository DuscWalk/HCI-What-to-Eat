import { describe, expect, test } from 'vitest';
import { makeContext, makeEntry, makeHistory, fixtureId, RECOMMENDATION_NOW as now } from '../../testing/recommendation.js';
import { computeDishRecommendations, computeRecommendation, qualityScore, recommend } from './recommendation.core.js';
import { DEFAULT_QUALITY_WEIGHTS, DEFAULT_RECOMMENDATION_POLICY } from './recommendation.policy.js';
import type { Conditions } from './recommendation.schemas.js';
import type { RecommendationContext, RecommendInput } from './recommendation.types.js';

function input(overrides: Partial<RecommendInput> = {}): RecommendInput {
  return { catalog: [makeEntry()], conditions: {}, context: makeContext(), requestedShopCount: 3, now, ...overrides };
}
function withHistory(records: ReturnType<typeof makeHistory>[]): RecommendationContext {
  return makeContext({ consents: { taste: false, history: true, healthGoal: false }, records });
}

describe('saved preferences', () => {
  test('are never read without taste consent, while this-request conditions still apply', () => {
    const context = makeContext();
    Object.defineProperty(context, 'authorizedPreferences', { get() { throw new Error('unauthorized preference access'); } });
    expect(recommend(input({ context })).items).toHaveLength(1);
    expect(recommend(input({ context, conditions: { tasteTags: ['清淡'] } })).items).toHaveLength(1);
    const shrimp = makeEntry();
    shrimp.dish.allergenTags = ['虾'];
    expect(recommend(input({ context, catalog: [shrimp], conditions: { avoidTags: ['虾'] } })).items).toEqual([]);
  });
});

describe('pure recommendation filtering and DTOs', () => {
  test('drawer budget compares the menu unit price and retains delivery for checkout', () => {
    const meal = makeEntry();
    meal.shop.platformListings[0]!.deliveryFeeCents = 600;
    const request = input({ catalog: [meal], conditions: { maxPriceCents: 1000 } });
    const { data } = computeDishRecommendations(request, 0, [], 1);
    expect(data.total).toBe(1);
    expect(data.items[0]?.dish.offers[0]?.price?.totalCents).toBe(1600);
  });
  test('the drawer skips add-ons before pagination even when their taste matches', () => {
    const addon = makeEntry(1, 101);
    addon.dish.randomEligible = false;
    const meal = makeEntry(1, 102);
    for (const tags of [[], ['辣']]) {
      const { data } = computeDishRecommendations(input({ catalog: [addon, meal] }), 0, tags, 1);
      expect(data.total).toBe(1);
      expect(data.items[0]?.dish.id).toBe(meal.dish.id);
    }
  });

  test('groups logical shops, preserves DTO fields and returns only matching dishes', () => {
    const result = recommend(input({ catalog: [makeEntry(1, 101), makeEntry(1, 102), makeEntry(2, 201)], requestedShopCount: 1 }));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.dishes).toHaveLength(2);
    expect(result.items[0]?.category).toBe('GENERAL');
    for (const item of result.items[0]!.dishes) {
      expect(item.matchingOfferIds).toHaveLength(1);
      expect(item.lowestMatchingOfferId).toBe(item.matchingOfferIds[0]);
      expect(item.dish.shopId).toBe(result.items[0]!.shop.id);
    }
    expect(result.requestedShopCount).toBe(1);
  });
  test('does not fill empty or insufficient results with invented dishes', () => {
    expect(recommend(input({ catalog: [] }))).toEqual({ items: [], requestedShopCount: 3, noveltySlotFilled: false });
    expect(recommend(input()).items).toHaveLength(1);
  });
  test.each([
    { maxPriceCents: 999 }, { maxEtaMinutes: 19 }, { maxDistanceMeters: 999 }, { portion: 'LARGE' },
  ] as Conditions[])('applies hard condition %j', (conditions) => {
    expect(recommend(input({ conditions })).items).toEqual([]);
  });
  test('accepts exact boundary values', () => {
    expect(recommend(input({ conditions: { maxPriceCents: 1000, maxEtaMinutes: 20, maxDistanceMeters: 1000,
      portion: 'REGULAR' } })).items).toHaveLength(1);
  });
  test('does not combine cheap/slow and expensive/fast offers', () => {
    const entry = makeEntry();
    entry.shop.platformListings[0]!.etaMinutes = 50;
    const fast = { ...entry.shop.platformListings[0]!, id: fixtureId(2022), platformCode: 'ELEME' as const, etaMinutes: 20 };
    entry.shop.platformListings.push(fast);
    entry.dishListings = [
      { ...entry.dishListings[0]!, priceCents: 2000 },
      { ...entry.dishListings[0]!, id: fixtureId(4022), shopListingId: fast.id, priceCents: 3000 },
    ];
    expect(recommend(input({ catalog: [entry], conditions: { maxPriceCents: 2500, maxEtaMinutes: 30 } })).items).toEqual([]);
    const result = recommend(input({ catalog: [entry], conditions: { maxEtaMinutes: 30 } }));
    expect(result.items[0]!.dishes[0]).toMatchObject({ matchingOfferIds: [fixtureId(4022)],
      lowestMatchingOfferId: fixtureId(4022), dish: { lowestComparableOfferId: entry.dishListings[0]!.id } });
  });
  test('requires known distance, portion and allergen data when requested', () => {
    const entry = makeEntry();
    entry.shop.distanceMeters = null; entry.dish.portion = null; entry.dish.allergenTags = null;
    for (const conditions of [{ maxDistanceMeters: 5000 }, { portion: 'REGULAR' }, { avoidTags: ['虾'] }] as Conditions[]) {
      expect(recommend(input({ catalog: [entry], conditions })).items).toEqual([]);
    }
    expect(recommend(input({ catalog: [entry] })).items).toHaveLength(1);
    entry.dish.allergenTags = ['虾'];
    expect(recommend(input({ catalog: [entry], conditions: { avoidTags: ['虾'] } })).items).toEqual([]);
  });
  test('unknown price can match without a budget, with a null lowestMatchingOfferId', () => {
    const entry = makeEntry(); entry.dishListings = [{ ...entry.dishListings[0]!, priceCents: null }];
    expect(recommend(input({ catalog: [entry] })).items[0]!.dishes[0]).toMatchObject({ lowestMatchingOfferId: null });
    expect(recommend(input({ catalog: [entry], conditions: { maxPriceCents: 10000 } })).items).toEqual([]);
  });
  test('returns invalid-price diagnostics as data and preserves valid offers', () => {
    const entry = makeEntry();
    entry.dishListings = [{ ...entry.dishListings[0]!, discountCents: 99999 }];
    const result = computeRecommendation(input({ catalog: [entry, makeEntry(2, 201)] }));
    expect(result.data.items.map((item) => item.shop.id)).toEqual([fixtureId(2)]);
    expect(result.diagnostics).toEqual([{ offerId: entry.dishListings[0]!.id, code: 'DISCOUNT_EXCEEDS_SUBTOTAL' }]);
  });
  test('ranks by authorized taste weights, and an explicit taste choice replaces them', () => {
    // Equal quality: without a taste signal shop 1 wins the id tiebreak.
    const spicy = makeEntry(1, 101), mild = makeEntry(2, 201), plain = makeEntry(3, 301);
    spicy.dish.tasteTags = ['香辣']; mild.dish.tasteTags = ['清淡']; plain.dish.tasteTags = ['家常'];
    const consented = { history: false, taste: true, healthGoal: false };
    const shops = (context: RecommendationContext, conditions: Conditions = {}) =>
      recommend(input({ catalog: [spicy, mild, plain], context, conditions })).items.map((item) => item.shop.id);
    const weighted = (tasteWeights: Record<string, number>) =>
      makeContext({ consents: consented, authorizedPreferences: { tasteWeights } });

    expect(shops(weighted({}))).toEqual([fixtureId(1), fixtureId(2), fixtureId(3)]);
    expect(shops(weighted({ 香辣: 0 }))).toEqual([fixtureId(2), fixtureId(3), fixtureId(1)]);
    expect(shops(weighted({ 清淡: 70, 家常: 90 }))).toEqual([fixtureId(3), fixtureId(2), fixtureId(1)]);
    expect(shops(weighted({ 香辣: 0 }), { tasteTags: ['香辣'] })).toEqual([fixtureId(1), fixtureId(2), fixtureId(3)]);

    const revoked = makeContext();
    Object.defineProperty(revoked, 'authorizedPreferences', { get() { throw new Error('unauthorized preference access'); } });
    expect(shops(revoked)).toEqual([fixtureId(1), fixtureId(2), fixtureId(3)]);
  });
  test('ranks taste matches without making taste a hard filter', () => {
    const a = makeEntry(1, 101), b = makeEntry(2, 201); a.dish.tasteTags = null; b.dish.tasteTags = ['清淡'];
    const result = recommend(input({ catalog: [a, b], conditions: { tasteTags: ['清淡'] } }));
    expect(result.items.map((item) => item.shop.id)).toEqual([b.shop.id, a.shop.id]);
  });
  test('does not mutate inputs and produces stable ties regardless of catalog order', () => {
    const original = input({ catalog: [makeEntry(2, 201), makeEntry(1, 101), makeEntry(1, 101)] });
    const snapshot = structuredClone(original);
    Object.freeze(original.catalog);
    const result = recommend(original);
    expect(original).toEqual(snapshot);
    expect(result.items.map((item) => item.shop.id)).toEqual([fixtureId(1), fixtureId(2)]);
    expect(result.items[0]!.dishes).toHaveLength(1);
    expect(recommend({ ...original, catalog: [...original.catalog].reverse() })).toEqual(result);
  });
  test.each([0, 6, 1.5, NaN])('rejects invalid internal shop count %s', (requestedShopCount) => {
    expect(() => recommend(input({ requestedShopCount }))).toThrow(RangeError);
  });
  test('does not swallow broken catalog relationships', () => {
    const entry = makeEntry(); entry.dish.shopId = fixtureId(99);
    expect(() => recommend(input({ catalog: [entry] }))).toThrow(/relationship/);
  });
});

describe('history evidence and familiar/new distinctions', () => {
  test('two valid PREVIOUSLY_ORDERED records qualify the logical shop across platforms', () => {
    const records = [makeHistory(), makeHistory({ id: fixtureId(8002) })];
    expect(recommend(input({ context: withHistory(records) })).items[0]?.category).toBe('FAMILIAR');
    expect(recommend(input({ context: withHistory(records.slice(0, 1)) })).items[0]?.category).toBe('GENERAL');
  });
  test('two valid SELECTED records also qualify the logical shop, while CANDIDATE_NOT_SELECTED does not', () => {
    const selected = [makeHistory({ kind: 'SELECTED', source: 'USER_ACTION' }),
      makeHistory({ id: fixtureId(8002), kind: 'SELECTED', source: 'USER_ACTION' })];
    expect(recommend(input({ context: withHistory(selected) })).items[0]?.category).toBe('FAMILIAR');
    const ignored = [makeHistory({ kind: 'CANDIDATE_NOT_SELECTED', source: 'USER_ACTION' }),
      makeHistory({ id: fixtureId(8003), kind: 'CANDIDATE_NOT_SELECTED', source: 'USER_ACTION' })];
    expect(recommend(input({ context: withHistory(ignored) })).items[0]?.category).toBe('GENERAL');
  });
  test('ignores other users, removed/disabled/future records and duplicate record ids', () => {
    const first = makeHistory();
    const records = [first, first, makeHistory({ id: fixtureId(8002), userId: fixtureId(9999) }),
      makeHistory({ id: fixtureId(8003), deletedAt: now }), makeHistory({ id: fixtureId(8004), useForRecommendation: false }),
      makeHistory({ id: fixtureId(8005), occurredAt: new Date(now.getTime() + 1) })];
    expect(recommend(input({ context: withHistory(records) })).items[0]?.category).toBe('GENERAL');
  });
  test('does not inspect saved history when history consent is off', () => {
    const context = makeContext();
    Object.defineProperty(context, 'records', { get() { throw new Error('unauthorized history access'); } });
    expect(recommend(input({ context })).items[0]?.category).toBe('GENERAL');
  });
  test('does not silently treat an unloaded authorized history as an empty history', () => {
    expect(() => recommend(input({ context: makeContext({ consents: { history: true, taste: false, healthGoal: false } }) })))
      .toThrow(/not loaded/);
  });
  test('a missing dish association never becomes evidence of an uneaten dish', () => {
    const context = withHistory([makeHistory({ dishId: fixtureId(102) }), makeHistory({ id: fixtureId(8002) })]);
    const result = recommend(input({ context }));
    expect(result.items[0]?.category).toBe('FAMILIAR');
    expect(result.noveltySlotFilled).toBe(false);
  });
  test('a familiar-shop new dish requires reliable history with known dish associations', () => {
    const context = withHistory([makeHistory({ dishId: fixtureId(102) }), makeHistory({ id: fixtureId(8002), dishId: fixtureId(102) })]);
    expect(recommend(input({ context })).items[0]?.category).toBe('FAMILIAR_SHOP_NEW_DISH');
    expect(recommend(input({ context })).noveltySlotFilled).toBe(true);
    expect(recommend(input({ context, catalog: [makeEntry(1, 102)] })).items[0]?.category).toBe('FAMILIAR');
  });
});

describe('quality weights and a configurable novelty slot', () => {
  test('each normalized field contributes exactly one third, with log sales and negative reviews reversed', () => {
    const listing = makeEntry().shop.platformListings[0]!;
    const base = { ...listing, salesCount: 0, ratingTenths: 0, negativeReviewRatePermille: 1000 };
    expect(qualityScore(base, 100, DEFAULT_QUALITY_WEIGHTS)).toBe(0);
    expect(qualityScore({ ...base, salesCount: 100 }, 100, DEFAULT_QUALITY_WEIGHTS)).toBeCloseTo(1 / 3);
    expect(qualityScore({ ...base, salesCount: 10 }, 1000, DEFAULT_QUALITY_WEIGHTS))
      .toBeCloseTo((Math.log1p(10) / Math.log1p(1000)) / 3);
    expect(qualityScore({ ...base, ratingTenths: 50 }, 100, DEFAULT_QUALITY_WEIGHTS)).toBeCloseTo(1 / 3);
    expect(qualityScore({ ...base, negativeReviewRatePermille: 0 }, 100, DEFAULT_QUALITY_WEIGHTS)).toBeCloseTo(1 / 3);
    expect(qualityScore({ ...base, salesCount: null }, 100, DEFAULT_QUALITY_WEIGHTS)).toBeNull();
    expect(qualityScore(base, 0, DEFAULT_QUALITY_WEIGHTS)).toBe(0);
  });
  test('does not label a new shop low-risk until an admission threshold is chosen', () => {
    expect(recommend(input({ context: withHistory([]) })).items[0]?.category).toBe('GENERAL');
  });
  test('a configured score threshold can admit a fully documented new shop', () => {
    const policy = { ...DEFAULT_RECOMMENDATION_POLICY, lowRiskMinimumScore: 0.7 };
    const result = recommend(input({ context: withHistory([]), policy }));
    expect(result.items[0]?.category).toBe('LOW_RISK_NEW_SHOP');
    expect(result.noveltySlotFilled).toBe(true);
    const incomplete = makeEntry(); incomplete.shop.platformListings[0]!.ratingTenths = null;
    expect(recommend(input({ context: withHistory([]), catalog: [incomplete], policy })).items[0]?.category).toBe('GENERAL');
    expect(recommend(input({ policy })).items[0]?.category).toBe('GENERAL');
  });
  test('does not combine partial quality fields from different platforms', () => {
    const entry = makeEntry(); entry.shop.platformListings[0]!.ratingTenths = null;
    const other = { ...entry.shop.platformListings[0]!, id: fixtureId(2022), platformCode: 'ELEME' as const,
      salesCount: null, ratingTenths: 50 };
    entry.shop.platformListings.push(other);
    entry.dishListings = [...entry.dishListings, { ...entry.dishListings[0]!, id: fixtureId(4022), shopListingId: other.id }];
    const result = recommend(input({ catalog: [entry], context: withHistory([]),
      policy: { ...DEFAULT_RECOMMENDATION_POLICY, lowRiskMinimumScore: 0 } }));
    expect(result.items[0]?.category).toBe('GENERAL');
  });
  test('nonmatching platform quality cannot inflate a shop score or the sales normalization base', () => {
    const a = makeEntry(), b = makeEntry(2, 201);
    a.shop.platformListings[0]!.salesCount = 0;
    a.shop.platformListings[0]!.ratingTenths = 0;
    a.shop.platformListings[0]!.negativeReviewRatePermille = 1000;
    const expensive = { ...a.shop.platformListings[0]!, id: fixtureId(2022), platformCode: 'ELEME' as const,
      salesCount: 100000, ratingTenths: 50, negativeReviewRatePermille: 0 };
    a.shop.platformListings.push(expensive);
    a.dishListings = [...a.dishListings, { ...a.dishListings[0]!, id: fixtureId(4022),
      shopListingId: expensive.id, priceCents: 5000 }];
    const result = recommend(input({ catalog: [a, b], context: withHistory([]), conditions: { maxPriceCents: 1000 },
      policy: { ...DEFAULT_RECOMMENDATION_POLICY, lowRiskMinimumScore: 0.7 } }));
    expect(result.items[0]?.shop.id).toBe(b.shop.id);
    expect(result.items[0]?.category).toBe('LOW_RISK_NEW_SHOP');
    expect(result.items.find((group) => group.shop.id === a.shop.id)?.category).toBe('GENERAL');
  });
  test('reserves one eligible novelty slot without exceeding the requested shop count', () => {
    const records = [makeHistory(), makeHistory({ id: fixtureId(8002) })];
    const result = recommend(input({ catalog: [makeEntry(), makeEntry(2, 201)], requestedShopCount: 1,
      context: withHistory(records), policy: { ...DEFAULT_RECOMMENDATION_POLICY, lowRiskMinimumScore: 0.7 } }));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.shop.id).toBe(fixtureId(2));
    expect(result.noveltySlotFilled).toBe(true);
  });
  test('invalid internal weights cannot produce silently corrupted scores', () => {
    expect(() => recommend(input({ policy: { qualityWeights: { sales: 1, rating: 1, negativeReview: 1 }, lowRiskMinimumScore: null } })))
      .toThrow(RangeError);
  });
});

import { describe, expect, test } from 'vitest';
import { estimatePrice, resolveDishOffers } from './offers.js';
import { INT_MAX } from './catalog.schemas.js';
import type { OfferDishListing, OfferShopListing } from './catalog.types.js';

const dish = { id: 'dish', shopId: 'shop' };
function platform(id: string, overrides: Partial<OfferShopListing> = {}): OfferShopListing {
  return { id, shopId: dish.shopId, platformCode: 'MEITUAN', availability: 'AVAILABLE',
    etaMinutes: 30, deliveryFeeCents: 300, ...overrides };
}
function listing(id: string, shopListingId: string, overrides: Partial<OfferDishListing> = {}): OfferDishListing {
  return { id, dishId: dish.id, shopId: dish.shopId, shopListingId, availability: 'AVAILABLE',
    priceCents: 1800, packagingFeeCents: 200, discountCents: 100, ...overrides };
}

describe('single-dish price estimates', () => {
  test('uses integer cents and preserves the complete component breakdown', () => {
    expect(estimatePrice({ dishCents: 1800, packagingCents: 200, deliveryCents: 300, discountCents: 100 }))
      .toEqual({ priceStatus: 'COMPLETE', priceIssueCode: null, price: {
        currency: 'CNY', scope: 'SINGLE_DISH', estimated: true, totalCents: 2200,
        components: { dishCents: 1800, packagingCents: 200, deliveryCents: 300, discountCents: 100 },
        missingComponents: [],
      } });
  });
  test('does not confuse known zero with unknown null', () => {
    expect(estimatePrice({ dishCents: 0, packagingCents: 0, deliveryCents: 0, discountCents: 0 }))
      .toMatchObject({ priceStatus: 'COMPLETE', price: { totalCents: 0, missingComponents: [] } });
    expect(estimatePrice({ dishCents: null, packagingCents: null, deliveryCents: null, discountCents: null }))
      .toMatchObject({ priceStatus: 'INCOMPLETE', priceIssueCode: null,
        price: { totalCents: null, missingComponents: ['DISH', 'PACKAGING', 'DELIVERY', 'DISCOUNT'] } });
  });
  test('does not silently treat an unknown discount as zero', () => {
    expect(estimatePrice({ dishCents: 100, packagingCents: 0, deliveryCents: 0, discountCents: null }))
      .toMatchObject({ priceStatus: 'INCOMPLETE', price: { totalCents: null, missingComponents: ['DISCOUNT'] } });
  });
  test.each([-1, 1.5, NaN, Infinity, INT_MAX + 1])('isolates out-of-range component %s', (amount) => {
    expect(estimatePrice({ dishCents: amount, packagingCents: null, deliveryCents: 0, discountCents: 0 }))
      .toEqual({ priceStatus: 'INVALID', price: null, priceIssueCode: 'PRICE_OUT_OF_RANGE' });
  });
  test('rejects an invalid discount rather than clamping the result to zero', () => {
    expect(estimatePrice({ dishCents: 100, packagingCents: 20, deliveryCents: 30, discountCents: 151 }))
      .toEqual({ priceStatus: 'INVALID', price: null, priceIssueCode: 'DISCOUNT_EXCEEDS_SUBTOTAL' });
  });
  test('checks the final total against Prisma Int limits', () => {
    expect(estimatePrice({ dishCents: INT_MAX, packagingCents: 1, deliveryCents: 0, discountCents: 0 }))
      .toMatchObject({ priceStatus: 'INVALID', priceIssueCode: 'PRICE_OUT_OF_RANGE' });
    expect(estimatePrice({ dishCents: INT_MAX, packagingCents: 1, deliveryCents: 0, discountCents: 1 }))
      .toMatchObject({ priceStatus: 'COMPLETE', price: { totalCents: INT_MAX } });
  });
});

describe('resolveDishOffers shared boundary', () => {
  test('resolves a single platform and leaves all inputs untouched', () => {
    const input = { dish, shopListings: [platform('m')], dishListings: [listing('offer', 'm')] };
    const snapshot = structuredClone(input);
    Object.freeze(input.shopListings[0]); Object.freeze(input.dishListings[0]);
    const result = resolveDishOffers(input);
    expect(input).toEqual(snapshot);
    expect(result).toMatchObject({ lowestComparableOfferId: 'offer', matchingOfferIds: ['offer'], lowestMatchingOfferId: 'offer' });
    expect(result.offers[0]).toMatchObject({ platformCode: 'MEITUAN', etaMinutes: 30, price: { totalCents: 2200 } });
  });
  test('cannot combine a cheap slow offer with an expensive fast one', () => {
    const result = resolveDishOffers({ dish,
      shopListings: [platform('m', { etaMinutes: 50, deliveryFeeCents: 0 }),
        platform('e', { platformCode: 'ELEME', etaMinutes: 20, deliveryFeeCents: 0 })],
      dishListings: [listing('cheap', 'm', { priceCents: 2000, packagingFeeCents: 0, discountCents: 0 }),
        listing('fast', 'e', { priceCents: 3000, packagingFeeCents: 0, discountCents: 0 })],
      offerConditions: { maxPriceCents: 2500, maxEtaMinutes: 30 },
    });
    expect(result.lowestComparableOfferId).toBe('cheap');
    expect(result.matchingOfferIds).toEqual([]);
    expect(result.lowestMatchingOfferId).toBeNull();
  });
  test('keeps platform delivery fees separate, including unknown values', () => {
    const result = resolveDishOffers({ dish,
      shopListings: [platform('m'), platform('e', { platformCode: 'ELEME', deliveryFeeCents: null })],
      dishListings: [listing('m-offer', 'm'), listing('e-offer', 'e')],
    });
    expect(result.offers.map(({ id, price }) => [id, price?.components.deliveryCents, price?.totalCents]))
      .toEqual([['e-offer', null, null], ['m-offer', 300, 2200]]);
    expect(result.lowestComparableOfferId).toBe('m-offer');
    expect(result.matchingOfferIds).toEqual(['e-offer', 'm-offer']);
  });
  test('distinguishes the cheapest matching offer from the global cheapest', () => {
    const result = resolveDishOffers({ dish,
      shopListings: [platform('slow', { etaMinutes: 50 }), platform('fast', { platformCode: 'ELEME', etaMinutes: 10 })],
      dishListings: [listing('cheap', 'slow'), listing('matching', 'fast', { priceCents: 2500 })],
      offerConditions: { maxEtaMinutes: 15 },
    });
    expect(result).toMatchObject({ lowestComparableOfferId: 'cheap', matchingOfferIds: ['matching'], lowestMatchingOfferId: 'matching' });
  });
  test('an unknown price can match without a budget but cannot be called the lowest', () => {
    const input = { dish, shopListings: [platform('m')], dishListings: [listing('unknown', 'm', { priceCents: null })] };
    expect(resolveDishOffers(input)).toMatchObject({ lowestComparableOfferId: null,
      matchingOfferIds: ['unknown'], lowestMatchingOfferId: null });
    expect(resolveDishOffers({ ...input, offerConditions: { maxPriceCents: INT_MAX } }).matchingOfferIds).toEqual([]);
  });
  test('unknown ETA fails a time limit, but not a request without that condition', () => {
    const input = { dish, shopListings: [platform('m', { etaMinutes: null })], dishListings: [listing('o', 'm')] };
    expect(resolveDishOffers(input).matchingOfferIds).toEqual(['o']);
    expect(resolveDishOffers({ ...input, offerConditions: { maxEtaMinutes: INT_MAX } }).matchingOfferIds).toEqual([]);
  });
  test.each([
    ['AVAILABLE', 'AVAILABLE', 'AVAILABLE'], ['AVAILABLE', 'UNKNOWN', 'UNKNOWN'],
    ['UNKNOWN', 'AVAILABLE', 'UNKNOWN'], ['UNKNOWN', 'UNKNOWN', 'UNKNOWN'],
    ['UNAVAILABLE', 'AVAILABLE', 'UNAVAILABLE'], ['AVAILABLE', 'UNAVAILABLE', 'UNAVAILABLE'],
    ['UNKNOWN', 'UNAVAILABLE', 'UNAVAILABLE'], ['UNAVAILABLE', 'UNKNOWN', 'UNAVAILABLE'],
    ['UNAVAILABLE', 'UNAVAILABLE', 'UNAVAILABLE'],
  ])('combines availability %s and %s into %s', (shopState, dishState, expected) => {
    const result = resolveDishOffers({ dish, shopListings: [platform('m', { availability: shopState })],
      dishListings: [listing('o', 'm', { availability: dishState })] });
    expect(result.offers[0]?.availability).toBe(expected);
    expect(result.matchingOfferIds).toEqual(expected === 'AVAILABLE' ? ['o'] : []);
    expect(result.lowestComparableOfferId).toBe(expected === 'AVAILABLE' ? 'o' : null);
  });
  test('isolates an invalid price and still returns the other valid offer', () => {
    const result = resolveDishOffers({ dish,
      shopListings: [platform('bad'), platform('good', { platformCode: 'ELEME' })],
      dishListings: [listing('bad-offer', 'bad', { discountCents: 99999 }), listing('good-offer', 'good')],
    });
    expect(result.offers.find(({ id }) => id === 'bad-offer')).toMatchObject({ priceStatus: 'INVALID', price: null });
    expect(result).toMatchObject({ lowestComparableOfferId: 'good-offer', matchingOfferIds: ['good-offer'], lowestMatchingOfferId: 'good-offer' });
  });
  test('uses ETA, platform code and id as deterministic price tie breakers', () => {
    const input = { dish,
      shopListings: [platform('m', { etaMinutes: null }), platform('e', { platformCode: 'ELEME', etaMinutes: 20 })],
      dishListings: [listing('m-offer', 'm'), listing('e-z', 'e'), listing('e-a', 'e')],
    };
    expect(resolveDishOffers(input).lowestComparableOfferId).toBe('e-a');
    expect(resolveDishOffers({ ...input, shopListings: input.shopListings.map((shop) => ({ ...shop, etaMinutes: 20 })) })
      .lowestComparableOfferId).toBe('e-a');
    expect(resolveDishOffers({ ...input, shopListings: input.shopListings.map((shop) => ({ ...shop, etaMinutes: null })) })
      .lowestComparableOfferId).toBe('e-a');
  });
  test('does not synthesize missing platforms or include offers for another dish', () => {
    expect(resolveDishOffers({ dish, shopListings: [], dishListings: [] }))
      .toEqual({ offers: [], lowestComparableOfferId: null, matchingOfferIds: [], lowestMatchingOfferId: null });
    expect(resolveDishOffers({ dish, shopListings: [platform('m')],
      dishListings: [listing('other', 'm', { dishId: 'another' })] }).offers).toEqual([]);
  });
  test('does not disguise broken relations as a known bad price', () => {
    expect(() => resolveDishOffers({ dish, shopListings: [], dishListings: [listing('o', 'missing')] })).toThrow(/relationship/);
    expect(() => resolveDishOffers({ dish, shopListings: [platform('m', { shopId: 'other' })],
      dishListings: [listing('o', 'm')] })).toThrow(/relationship/);
  });
  test.each([{ maxPriceCents: -1 }, { maxEtaMinutes: 1.2 }, { maxPriceCents: INT_MAX + 1 }, { maxEtaMinutes: null }])
    ('rejects malformed internal conditions %j', (offerConditions) => {
      expect(() => resolveDishOffers({ dish, shopListings: [], dishListings: [],
        offerConditions: offerConditions as never })).toThrow();
    });
});

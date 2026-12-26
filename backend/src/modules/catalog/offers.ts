import { availabilitySchema, INT_MAX, nonnegativeIntSchema, offerConditionsSchema, platformCodeSchema } from './catalog.schemas.js';
import type {
  Availability, OfferConditions, OfferDish, OfferDishListing, OfferDTO, OfferShopListing,
  PriceComponents, PriceEstimate, PriceResolution, ResolvedDishOffers,
} from './catalog.types.js';

export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function estimatePrice(components: PriceComponents): PriceResolution {
  const values = Object.values(components);
  const invalid = () => ({ priceStatus: 'INVALID' as const, price: null, priceIssueCode: 'PRICE_OUT_OF_RANGE' as const });
  if (values.some((value) => value !== null && (!Number.isInteger(value) || value < 0 || value > INT_MAX))) {
    return invalid();
  }
  const missingComponents: PriceEstimate['missingComponents'] = [];
  if (components.dishCents === null) missingComponents.push('DISH');
  if (components.packagingCents === null) missingComponents.push('PACKAGING');
  if (components.deliveryCents === null) missingComponents.push('DELIVERY');
  if (components.discountCents === null) missingComponents.push('DISCOUNT');
  let totalCents: number | null = null;
  if (missingComponents.length === 0) {
    const subtotal = components.dishCents! + components.packagingCents! + components.deliveryCents!;
    if (components.discountCents! > subtotal) {
      return { priceStatus: 'INVALID', price: null, priceIssueCode: 'DISCOUNT_EXCEEDS_SUBTOTAL' };
    }
    totalCents = subtotal - components.discountCents!;
    if (totalCents > INT_MAX) return invalid();
  }
  return {
    priceStatus: missingComponents.length === 0 ? 'COMPLETE' : 'INCOMPLETE',
    price: { currency: 'CNY', scope: 'SINGLE_DISH', estimated: true,
      components: { ...components }, totalCents, missingComponents },
    priceIssueCode: null,
  };
}

function effectiveAvailability(shop: string, dish: string): Availability {
  const a = availabilitySchema.parse(shop);
  const b = availabilitySchema.parse(dish);
  if (a === 'UNAVAILABLE' || b === 'UNAVAILABLE') return 'UNAVAILABLE';
  return a === 'AVAILABLE' && b === 'AVAILABLE' ? 'AVAILABLE' : 'UNKNOWN';
}

function compareCompleteOffers(a: OfferDTO, b: OfferDTO): number {
  return a.price!.totalCents! - b.price!.totalCents!
    || (a.etaMinutes ?? Infinity) - (b.etaMinutes ?? Infinity)
    || compareText(a.platformCode, b.platformCode) || compareText(a.id, b.id);
}

function lowestId(offers: readonly OfferDTO[]): string | null {
  return offers.filter((offer) => offer.availability === 'AVAILABLE' && offer.priceStatus === 'COMPLETE')
    .sort(compareCompleteOffers)[0]?.id ?? null;
}

/** Pure shared pricing boundary: no database, HTTP, logging or mutation. */
export function resolveDishOffers({ dish, shopListings, dishListings, offerConditions = {}, excludeDeliveryFromBudget = false }: {
  dish: OfferDish;
  shopListings: readonly OfferShopListing[];
  dishListings: readonly OfferDishListing[];
  offerConditions?: OfferConditions;
  excludeDeliveryFromBudget?: boolean;
}): ResolvedDishOffers {
  const conditions = offerConditionsSchema.parse(offerConditions);
  const shopsById = new Map(shopListings.map((listing) => [listing.id, listing]));
  const offers: OfferDTO[] = dishListings.filter((listing) => listing.dishId === dish.id).map((listing) => {
    const shop = shopsById.get(listing.shopListingId);
    // Foreign-key/data integrity problems are genuine errors, not malformed prices.
    if (!shop || listing.shopId !== dish.shopId || shop.shopId !== dish.shopId) {
      throw new Error('Catalog listing relationship is inconsistent.');
    }
    const pricing = estimatePrice({ dishCents: listing.priceCents, packagingCents: listing.packagingFeeCents,
      deliveryCents: shop.deliveryFeeCents, discountCents: listing.discountCents });
    return {
      id: listing.id, shopListingId: shop.id, platformCode: platformCodeSchema.parse(shop.platformCode),
      availability: effectiveAvailability(shop.availability, listing.availability), etaMinutes: shop.etaMinutes,
      salesCount: nonnegativeIntSchema.nullable().parse(listing.salesCount ?? null),
      ...pricing,
    };
  }).sort((a, b) => compareText(a.platformCode, b.platformCode) || compareText(a.id, b.id));
  const matching = offers.filter((offer) => {
    if (offer.availability !== 'AVAILABLE' || offer.priceStatus === 'INVALID') return false;
    // The drawer defers the shared delivery fee to the candidate order.
    // Per-item packaging and discounts still contribute to the budget.
    const { totalCents, components } = offer.price;
    const amount = excludeDeliveryFromBudget && totalCents !== null
      ? totalCents - (components.deliveryCents ?? 0) : totalCents;
    if (conditions.maxPriceCents !== undefined && (amount === null || amount > conditions.maxPriceCents)) return false;
    if (conditions.maxEtaMinutes !== undefined
      && (offer.etaMinutes === null || offer.etaMinutes > conditions.maxEtaMinutes)) return false;
    return true;
  });
  return { offers, lowestComparableOfferId: lowestId(offers),
    matchingOfferIds: matching.map(({ id }) => id), lowestMatchingOfferId: lowestId(matching) };
}

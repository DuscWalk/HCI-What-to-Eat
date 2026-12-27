import type { Dish, DishListing, Shop, ShopListing } from '@prisma/client';

export const PLATFORM_CODES = ['MEITUAN', 'ELEME'] as const;
export type PlatformCode = (typeof PLATFORM_CODES)[number];
export const PLATFORM_LABELS: Readonly<Record<PlatformCode, string>> = Object.freeze({
  MEITUAN: '美团', ELEME: '饿了么',
});
export type Availability = 'AVAILABLE' | 'UNAVAILABLE' | 'UNKNOWN';
export type Portion = 'SMALL' | 'REGULAR' | 'LARGE';
export type PriceIssueCode = 'DISCOUNT_EXCEEDS_SUBTOTAL' | 'PRICE_OUT_OF_RANGE';

export type ShopListingDTO = Pick<ShopListing,
  'id' | 'shopId' | 'etaMinutes' | 'deliveryFeeCents' | 'ratingTenths' | 'salesCount' | 'negativeReviewRatePermille'
> & {
  platformCode: PlatformCode;
  availability: Availability;
  snapshotDate?: string;
  isSample?: boolean;
  videoSample?: boolean;
  branchUnverified?: boolean;
  distanceMeters?: number;
  deliveryFeeMinimumCents?: number;
  deliveryFeeAtMinimumCents?: number;
  deliveryFeeApproximate?: boolean;
};

export type ShopDTO = Pick<Shop, 'id' | 'name' | 'imageUrl' | 'category' | 'distanceMeters'> & {
  platformListings: ShopListingDTO[];
  source: 'MOCK' | 'MEITUAN_SNAPSHOT';
};

/** A delivery listing can be chosen as a platform without a platform-specific menu. */
export function canRecordPlatformSelection(listing: {
  platformCode: string;
  availability: string;
  etaMinutes: number | null;
  deliveryFeeCents: number | null;
  deliveryFeeMinimumCents?: number | null;
  deliveryFeeAtMinimumCents?: number | null;
}): boolean {
  return listing.availability === 'AVAILABLE'
    || (listing.platformCode === 'ELEME' && listing.availability === 'UNKNOWN'
      && listing.etaMinutes != null
      && (listing.deliveryFeeCents != null
        || (listing.deliveryFeeMinimumCents != null && listing.deliveryFeeAtMinimumCents != null)));
}

export type PriceComponents = {
  dishCents: number | null;
  packagingCents: number | null;
  deliveryCents: number | null;
  discountCents: number | null;
};
export type PriceEstimate = {
  currency: 'CNY';
  scope: 'SINGLE_DISH';
  estimated: true;
  components: PriceComponents;
  totalCents: number | null;
  missingComponents: ('DISH' | 'PACKAGING' | 'DELIVERY' | 'DISCOUNT')[];
};
type OfferBase = {
  id: string;
  shopListingId: string;
  platformCode: PlatformCode;
  availability: Availability;
  etaMinutes: number | null;
  salesCount: number | null;
};
export type PriceResolution =
  | { priceStatus: 'COMPLETE' | 'INCOMPLETE'; price: PriceEstimate; priceIssueCode: null }
  | { priceStatus: 'INVALID'; price: null; priceIssueCode: PriceIssueCode };
export type OfferDTO = OfferBase & PriceResolution;
export type DishDTO = Pick<Dish, 'id' | 'shopId' | 'name' | 'imageUrl' | 'category' | 'randomEligible'> & {
  tasteTags: string[] | null;
  allergenTags: string[] | null;
  portion: Portion | null;
  shop: ShopDTO;
  offers: OfferDTO[];
  lowestComparableOfferId: string | null;
};

export type OfferConditions = { maxPriceCents?: number; maxEtaMinutes?: number };
export type OfferDish = Pick<Dish, 'id' | 'shopId'>;
export type OfferShopListing = Pick<ShopListing,
  'id' | 'shopId' | 'platformCode' | 'availability' | 'etaMinutes' | 'deliveryFeeCents'>;
export type OfferDishListing = Pick<DishListing,
  'id' | 'dishId' | 'shopId' | 'shopListingId' | 'availability' | 'priceCents' | 'packagingFeeCents' | 'discountCents'>
  & { salesCount?: number | null };
export type CatalogEntry = {
  description?: string | null;
  semanticFeatures?: readonly import('../semantics/evidence.js').Feature[];
  dish: Omit<DishDTO, 'shop' | 'offers' | 'lowestComparableOfferId'>;
  shop: ShopDTO;
  dishListings: readonly OfferDishListing[];
};
export type ResolvedDishOffers = {
  offers: OfferDTO[];
  lowestComparableOfferId: string | null;
  matchingOfferIds: string[];
  lowestMatchingOfferId: string | null;
};
export type InvalidOfferDiagnostic = { offerId: string; code: PriceIssueCode };
export type CatalogDiagnostics = (diagnostic: InvalidOfferDiagnostic) => void;
export type Page<T> = { items: T[]; page: number; pageSize: number; total: number };

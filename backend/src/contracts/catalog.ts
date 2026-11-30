// v2 catalog DTO contract consumed by B; A owns catalog and offer resolution.
export type Availability = 'AVAILABLE' | 'UNAVAILABLE' | 'UNKNOWN';
export type PlatformCode = 'MEITUAN' | 'ELEME';
export type ShopListingDTO = {
  id: string; shopId: string; platformCode: PlatformCode; availability: Availability;
  etaMinutes: number | null; deliveryFeeCents: number | null; ratingTenths: number | null;
  salesCount: number | null; negativeReviewRatePermille: number | null;
};
export type ShopDTO = {
  id: string; name: string; imageUrl: string | null; category: string | null;
  distanceMeters: number | null; platformListings: ShopListingDTO[]; source: 'MOCK';
};
export type PriceEstimate = {
  currency: 'CNY'; scope: 'SINGLE_DISH'; estimated: true;
  components: { dishCents: number | null; packagingCents: number | null; deliveryCents: number | null; discountCents: number | null };
  totalCents: number | null; missingComponents: ('DISH' | 'PACKAGING' | 'DELIVERY' | 'DISCOUNT')[];
};
export type OfferDTO = {
  id: string; shopListingId: string; platformCode: PlatformCode; availability: Availability;
  etaMinutes: number | null; priceStatus: 'COMPLETE' | 'INCOMPLETE' | 'INVALID';
  price: PriceEstimate | null; priceIssueCode: 'DISCOUNT_EXCEEDS_SUBTOTAL' | 'PRICE_OUT_OF_RANGE' | null;
};
export type DishDTO = {
  id: string; shopId: string; name: string; imageUrl: string | null; category: string | null;
  tasteTags: string[] | null; allergenTags: string[] | null; portion: 'SMALL' | 'REGULAR' | 'LARGE' | null;
  shop: ShopDTO; offers: OfferDTO[]; lowestComparableOfferId: string | null;
};

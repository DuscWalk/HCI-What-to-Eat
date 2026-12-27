import { storefrontUrl } from './storefronts';
import { shopCoupons, type CouponTier } from './shopCoupons';
import type { Candidate, CandidateGroup, PlatformCode, ShopListing } from '../api/candidates';

/** 预设通用满减/神券档位（门槛按菜品小计 + 打包费计算，不含配送费）。 */
export type { CouponTier } from './shopCoupons';
export const DEFAULT_PLATFORM_COUPONS: Readonly<Record<PlatformCode, readonly CouponTier[]>> = {
  MEITUAN: [
    { thresholdCents: 2000, discountCents: 500 },
    { thresholdCents: 3500, discountCents: 1000 },
    { thresholdCents: 5000, discountCents: 1500 },
  ],
  ELEME: [
    { thresholdCents: 2000, discountCents: 500 },
    { thresholdCents: 3500, discountCents: 1000 },
    { thresholdCents: 5000, discountCents: 1500 },
  ],
};

/** 一家店在一个平台上点这组里它的那几道菜：估价明细、神券、送达时间、能不能点。不能跨店下单，所以一项就是一单。 */
export type ShopOffer = {
  key: string;
  shop: Candidate['dish']['shop'];
  listing: ShopListing;
  items: Candidate[];
  totalCents: number | null;
  dishSubtotalCents: number | null;
  packagingCents: number | null;
  deliveryCents: number | null;
  discountCents: number | null;
  coupon: CouponTier | null;
  etaMinutes: number | null;
  selectable: boolean;
  usesCouponDifference?: boolean;
};
/** 候选页里的一张店铺卡：先看这家店的菜，下面直接对比当前筛选出的各平台报价。 */
export type ShopCard = {
  shop: Candidate['dish']['shop'];
  items: Candidate[];
  offers: ShopOffer[];
  best: ShopOffer | null;
};
export type PlatformFilter = PlatformCode | 'ALL';
export type OfferSort = 'ETA' | 'PRICE';

const platformOrder: PlatformCode[] = ['MEITUAN', 'ELEME'];
const sum = (values: (number | null)[]) => values.some(value => value === null) ? null : values.reduce<number>((total, value) => total + value!, 0);

/** 从预设档位中选出当前小计能触发的最大满减券。 */
export function bestCoupon(subtotalCents: number, tiers: readonly CouponTier[]): CouponTier | null {
  let picked: CouponTier | null = null;
  for (const tier of tiers) {
    if (subtotalCents >= tier.thresholdCents && (!picked || tier.discountCents > picked.discountCents)) picked = tier;
  }
  return picked;
}

const shortYuan = (cents: number) => cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace(/0$/, '');
export const couponLabel = (tier: CouponTier) => `满${shortYuan(tier.thresholdCents)}减${shortYuan(tier.discountCents)}`;

// 打包费与菜价按份累计，配送费一家店只算一次；单品折扣与整单通用神券取较优者，避免重复扣券。
function estimate(
  shop: ShopOffer['shop'],
  items: Candidate[],
  listing: ShopListing,
  coupons: Readonly<Record<PlatformCode, readonly CouponTier[]>>,
): ShopOffer {
  let selectable = listing.availability === 'AVAILABLE';
  let delivery: number | null = null;
  const etas: number[] = [];
  const dishParts: (number | null)[] = [];
  const packParts: (number | null)[] = [];
  const discParts: (number | null)[] = [];

  for (const item of items) {
    const offer = item.dish.offers.find(o => o.shopListingId === listing.id);
    if (!offer || offer.availability !== 'AVAILABLE' || offer.priceStatus === 'INVALID') selectable = false;
    if (offer?.etaMinutes != null) etas.push(offer.etaMinutes);
    const total = offer?.price?.totalCents ?? null;
    const components = offer?.price?.components;
    const fee = components?.deliveryCents === undefined ? 0 : components.deliveryCents;
    if (total === null || fee === null) {
      dishParts.push(null); packParts.push(null); discParts.push(null);
      continue;
    }
    const pack = components?.packagingCents ?? 0;
    const disc = components?.discountCents ?? 0;
    const unitDish = components?.dishCents != null ? components.dishCents : Math.max(0, total - fee - pack + disc);
    delivery = Math.max(delivery ?? 0, fee);
    dishParts.push(unitDish * item.quantity);
    packParts.push(pack * item.quantity);
    discParts.push(disc * item.quantity);
  }

  const dishSubtotalCents = sum(dishParts);
  const packagingCents = sum(packParts);
  const itemDiscountCents = sum(discParts);
  if (dishSubtotalCents === null || packagingCents === null || itemDiscountCents === null) {
    return {
      key: `${shop.id}|${listing.id}`, shop, listing, items, selectable,
      totalCents: null, dishSubtotalCents: null, packagingCents: null, deliveryCents: null,
      discountCents: null, coupon: null,
      etaMinutes: listing.etaMinutes ?? (etas.length ? Math.max(...etas) : null),
    };
  }

  const deliveryCents = delivery ?? 0;
  const rawSubtotal = dishSubtotalCents + packagingCents;
  const matched = listing.snapshotDate || listing.isSample || storefrontUrl(listing) ? null : bestCoupon(rawSubtotal, coupons[listing.platformCode] ?? []);
  const couponDiscount = matched?.discountCents ?? 0;
  const useCoupon = matched !== null && couponDiscount > itemDiscountCents;
  const discountCents = useCoupon ? couponDiscount : itemDiscountCents;
  return {
    key: `${shop.id}|${listing.id}`, shop, listing, items, selectable,
    totalCents: Math.max(0, rawSubtotal + deliveryCents - discountCents),
    dishSubtotalCents, packagingCents, deliveryCents, discountCents,
    coupon: useCoupon ? matched : null,
    etaMinutes: listing.etaMinutes ?? (etas.length ? Math.max(...etas) : null),
  };
}

function estimateEleme(
  baseline: ShopOffer,
  listing: ShopListing,
  subtotal: number,
  meituanTiers: readonly CouponTier[],
  elemeTiers: readonly CouponTier[],
): ShopOffer {
  const meituanDiscount = bestCoupon(subtotal, meituanTiers)?.discountCents ?? 0;
  const coupon = bestCoupon(subtotal, elemeTiers);
  const discountCents = coupon?.discountCents ?? 0;
  const dishSubtotalCents = subtotal + meituanDiscount;
  const deliveryCents = listing.deliveryFeeAtMinimumCents ?? listing.deliveryFeeCents ?? null;
  return {
    key: `${baseline.shop.id}|${listing.id}`, shop: baseline.shop, listing, items: baseline.items,
    dishSubtotalCents, deliveryCents, packagingCents: null, discountCents, coupon,
    totalCents: deliveryCents === null ? null : Math.max(0, dishSubtotalCents - discountCents) + deliveryCents,
    etaMinutes: listing.etaMinutes ?? null,
    selectable: listing.etaMinutes != null && deliveryCents !== null,
    usesCouponDifference: true,
  };
}

/** 组里的菜按店分开，每家店在每个能点的平台上各算一项。 */
export function shopOffers(
  items: Candidate[],
  coupons: Readonly<Record<PlatformCode, readonly CouponTier[]>> = DEFAULT_PLATFORM_COUPONS,
): ShopOffer[] {
  return groupByShop(items).flatMap(({ shop, items: shopItems }) => {
    const tiers = shopCoupons[shop.id];
    const meituan = shop.platformListings.find(listing => listing.platformCode === 'MEITUAN' && listing.availability === 'AVAILABLE');
    const baseline = meituan && estimate(shop, shopItems, meituan, tiers ? { ...coupons, MEITUAN: [] } : coupons);
    return shop.platformListings
      .filter(listing => listing.availability === 'AVAILABLE'
        || (listing.availability === 'UNKNOWN' && listing.platformCode === 'ELEME'
          && (listing.distanceMeters != null || (tiers?.ELEME !== undefined && listing.etaMinutes != null))))
      .map(listing => {
        if (baseline?.listing.id === listing.id) return baseline;
        if (listing.platformCode === 'ELEME' && listing.availability === 'UNKNOWN' && tiers?.ELEME
          && baseline?.selectable && baseline.dishSubtotalCents !== null && baseline.discountCents !== null) {
          const subtotal = Math.max(0, baseline.dishSubtotalCents - baseline.discountCents);
          return estimateEleme(baseline, listing, subtotal, tiers.MEITUAN, tiers.ELEME);
        }
        return estimate(shop, shopItems, listing, coupons);
      });
  });
}

export function groupByShop(items: Candidate[]) {
  const byShop = new Map<string, { shop: ShopOffer['shop']; items: Candidate[] }>();
  for (const item of items) {
    const entry = byShop.get(item.dish.shop.id) ?? { shop: item.dish.shop, items: [] };
    entry.items.push(item);
    byShop.set(item.dish.shop.id, entry);
  }
  return [...byShop.values()];
}

const ascending = (a: number | null, b: number | null) => (a ?? Infinity) - (b ?? Infinity);
const comparable = (offer: ShopOffer) => offer.selectable || offer.usesCouponDifference === true;

function compareOffers(a: ShopOffer, b: ShopOffer, sort: OfferSort): number {
  return Number(comparable(b)) - Number(comparable(a))
    || (sort === 'ETA' ? ascending(a.etaMinutes, b.etaMinutes) || ascending(a.totalCents, b.totalCents)
      : ascending(a.totalCents, b.totalCents) || ascending(a.etaMinutes, b.etaMinutes))
    || platformOrder.indexOf(a.listing.platformCode) - platformOrder.indexOf(b.listing.platformCode)
    || a.shop.name.localeCompare(b.shop.name, 'zh-CN');
}

/** 按平台筛选后排序：点不了的排最后；按送达时间排时同样快的比价格，按价格排时同样贵的比送达时间。 */
export function rankOffers(offers: ShopOffer[], platform: PlatformFilter, sort: OfferSort): ShopOffer[] {
  return offers.filter(offer => platform === 'ALL' || offer.listing.platformCode === platform).sort((a, b) => compareOffers(a, b, sort));
}

/** 按店合并为卡片，每张卡内报价按当前排序排列，店铺卡之间按各自最优报价排序。 */
export function rankShopCards(
  items: Candidate[],
  platform: PlatformFilter,
  sort: OfferSort,
  coupons: Readonly<Record<PlatformCode, readonly CouponTier[]>> = DEFAULT_PLATFORM_COUPONS,
): ShopCard[] {
  const byShop = new Map<string, ShopOffer[]>();
  for (const offer of rankOffers(shopOffers(items, coupons), platform, sort)) {
    const list = byShop.get(offer.shop.id) ?? [];
    list.push(offer);
    byShop.set(offer.shop.id, list);
  }
  const cards: ShopCard[] = [];
  for (const { shop, items: shopItems } of groupByShop(items)) {
    const offers = byShop.get(shop.id) ?? [];
    if (platform !== 'ALL' && !offers.length) continue;
    cards.push({ shop, items: shopItems, offers, best: offers[0] ?? null });
  }
  return cards.sort((a, b) => {
    if (a.best && b.best) return compareOffers(a.best, b.best, sort);
    if (a.best || b.best) return a.best ? -1 : 1;
    return a.shop.name.localeCompare(b.shop.name, 'zh-CN');
  });
}

/** 单菜参考价（不含打包费与配送费）：跨平台一致时显示单价，不同时显示最低价“起”。 */
export function dishUnitPrice(item: Candidate, offers: ShopOffer[]): string | null {
  const listingIds = new Set(offers.map(offer => offer.listing.id));
  const prices: number[] = [];
  for (const offer of item.dish.offers) {
    if (listingIds.size && !listingIds.has(offer.shopListingId)) continue;
    if (offer.availability !== 'AVAILABLE' || offer.priceStatus === 'INVALID') continue;
    const components = offer.price?.components;
    if (components?.dishCents != null) {
      prices.push(components.dishCents);
      continue;
    }
    const total = offer.price?.totalCents ?? null;
    const fee = components?.deliveryCents ?? null;
    if (total !== null && fee !== null) {
      const pack = components?.packagingCents ?? 0;
      const disc = components?.discountCents ?? 0;
      prices.push(Math.max(0, total - fee - pack + disc));
    }
  }
  if (!prices.length) return null;
  const min = Math.min(...prices), max = Math.max(...prices);
  return min === max ? yuan(min) : `${yuan(min)}起`;
}

/** 跨店比较：在当前有可选报价的店铺里，标出送达最快的店（并列都标；只有一家或全一样时不标）。 */
export function fastestShopIds(cards: ShopCard[]): Set<string> {
  const open = cards.filter(card => card.offers.some(comparable));
  const bestEta = (card: ShopCard) => {
    const etas = card.offers.filter(offer => comparable(offer) && offer.etaMinutes !== null).map(offer => offer.etaMinutes!);
    return etas.length ? Math.min(...etas) : null;
  };
  const known = open.map(card => ({ id: card.shop.id, eta: bestEta(card) })).filter((entry): entry is { id: string; eta: number } => entry.eta !== null);
  if (!known.length) return new Set();
  const min = Math.min(...known.map(entry => entry.eta));
  const winners = known.filter(entry => entry.eta === min);
  if (winners.length === open.length) return new Set();
  return new Set(winners.map(entry => entry.id));
}

/** 同店跨平台比较：找出最便宜的平台相对同店最高价省了多少分；平台不足两个或价格全一样时不标。 */
export function platformSavings(offers: ShopOffer[]): Map<string, number> {
  const open = offers.filter((offer): offer is ShopOffer & { totalCents: number } => comparable(offer) && offer.totalCents !== null);
  const savings = new Map<string, number>();
  if (open.length < 2) return savings;
  const min = Math.min(...open.map(offer => offer.totalCents));
  const max = Math.max(...open.map(offer => offer.totalCents));
  if (min === max) return savings;
  for (const offer of open) {
    if (offer.totalCents === min) savings.set(offer.key, max - min);
  }
  return savings;
}

/** 随机池中的一项：某个分组里某家店的一套搭配（必须至少有一个当前平台下可选的报价）。 */
export type RandomOption = { key: string; group: Pick<CandidateGroup, 'id' | 'name'>; card: ShopCard };

/** 收集所有分组里符合当前平台筛选且可选的（分组 × 店铺）卡片，供随机抽选。 */
export function randomOptions(
  groups: Pick<CandidateGroup, 'id' | 'name'>[],
  items: Candidate[],
  platform: PlatformFilter,
  sort: OfferSort,
): RandomOption[] {
  const result: RandomOption[] = [];
  for (const group of groups) {
    // Keep manual candidates intact, but only let explicitly eligible dishes
    // contribute to a random choice or its quoted order total.
    const groupItems = items.filter(item => item.groupId === group.id && item.dish.randomEligible !== false);
    if (!groupItems.length) continue;
    for (const card of rankShopCards(groupItems, platform, sort)) {
      if (card.offers.some(offer => offer.selectable)) {
        result.push({ key: `${group.id}|${card.shop.id}`, group, card });
      }
    }
  }
  return result;
}

export const yuan = (cents: number) => `¥${(cents / 100).toFixed(2)}`;

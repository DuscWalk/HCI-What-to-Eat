import type { Candidate, CandidateGroup, PlatformCode, ShopListing } from '../api/candidates';

/** 一家店在某个平台上点组里这几道菜的估价。 */
export type PlatformOption = { listing: ShopListing; totalCents: number | null; selectable: boolean };
export type ShopPlan = {
  shop: Candidate['dish']['shop'];
  items: Candidate[];
  options: PlatformOption[];
  /** 这家店在哪个平台下单：组里指定过就用指定的，否则取估价最低的。 */
  listing: ShopListing | null;
  pinned: boolean;
  totalCents: number | null;
};
export type PlatformSection = { platformCode: PlatformCode | null; shops: ShopPlan[]; totalCents: number | null };
export type GroupPlan = { sections: PlatformSection[]; shops: ShopPlan[]; portions: number; totalCents: number | null };

const platformOrder: (PlatformCode | null)[] = ['MEITUAN', 'ELEME', null];
const sum = (values: (number | null)[]) => values.some(value => value === null) ? null : values.reduce<number>((total, value) => total + value!, 0);

// 单菜报价已含一份配送费；同一家店点几道菜，配送费只算一次。
function estimate(items: Candidate[], listing: ShopListing): PlatformOption {
  let selectable = listing.availability === 'AVAILABLE';
  let delivery: number | null = null;
  const parts = items.map(item => {
    const offer = item.dish.offers.find(o => o.shopListingId === listing.id);
    if (!offer || offer.availability !== 'AVAILABLE' || offer.priceStatus === 'INVALID') selectable = false;
    const total = offer?.price?.totalCents ?? null;
    const fee = offer?.price?.components?.deliveryCents ?? 0;
    if (total === null || fee === null) return null;
    delivery = Math.max(delivery ?? 0, fee);
    return (total - fee) * item.quantity;
  });
  const dishes = sum(parts);
  return { listing, selectable, totalCents: dishes === null ? null : dishes + (delivery ?? 0) };
}

export function planGroup(items: Candidate[], group: CandidateGroup | undefined): GroupPlan {
  const byShop = new Map<string, Candidate[]>();
  for (const item of items) {
    if (!byShop.has(item.dish.shop.id)) byShop.set(item.dish.shop.id, []);
    byShop.get(item.dish.shop.id)!.push(item);
  }
  const shops = Array.from(byShop.values(), (shopItems): ShopPlan => {
    const shop = shopItems[0]!.dish.shop;
    const options = shop.platformListings.filter(listing => listing.availability === 'AVAILABLE')
      .sort((a, b) => platformOrder.indexOf(a.platformCode) - platformOrder.indexOf(b.platformCode))
      .map(listing => estimate(shopItems, listing));
    const pinnedId = group?.shops.find(entry => entry.shopId === shop.id)?.shopListingId;
    const pinned = options.find(option => option.listing.id === pinnedId);
    const cheapest = [...options].filter(option => option.selectable)
      .sort((a, b) => (a.totalCents ?? Infinity) - (b.totalCents ?? Infinity))[0];
    const chosen = pinned ?? cheapest ?? options[0];
    return { shop, items: shopItems, options, listing: chosen?.listing ?? null, pinned: Boolean(pinned), totalCents: chosen ? chosen.totalCents : null };
  });
  const sections = platformOrder.map(platformCode => {
    const inSection = shops.filter(plan => (plan.listing?.platformCode ?? null) === platformCode);
    return { platformCode, shops: inSection, totalCents: sum(inSection.map(plan => plan.totalCents)) };
  }).filter(section => section.shops.length);
  return { sections, shops, portions: items.reduce((total, item) => total + item.quantity, 0), totalCents: sum(shops.map(plan => plan.totalCents)) };
}

export const yuan = (cents: number | null) => cents === null ? '金额未知' : `¥${(cents / 100).toFixed(2)}`;

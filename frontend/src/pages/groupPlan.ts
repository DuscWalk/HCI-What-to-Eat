import type { Candidate, CandidateGroup, PlatformCode, ShopListing } from '../api/candidates';

/** 一家店在一个平台上点这组里它的那几道菜：估价、配送费、送达时间、能不能点。不能跨店下单，所以一项就是一单。 */
export type ShopOffer = {
  key: string;
  shop: Candidate['dish']['shop'];
  listing: ShopListing;
  items: Candidate[];
  totalCents: number | null;
  deliveryCents: number | null;
  etaMinutes: number | null;
  selectable: boolean;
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

// 单菜报价已含一份配送费；同一家店点几道菜，配送费只算一次。
function estimate(shop: ShopOffer['shop'], items: Candidate[], listing: ShopListing): ShopOffer {
  let selectable = listing.availability === 'AVAILABLE';
  let delivery: number | null = null;
  const etas: number[] = [];
  const parts = items.map(item => {
    const offer = item.dish.offers.find(o => o.shopListingId === listing.id);
    if (!offer || offer.availability !== 'AVAILABLE' || offer.priceStatus === 'INVALID') selectable = false;
    if (offer?.etaMinutes != null) etas.push(offer.etaMinutes);
    const total = offer?.price?.totalCents ?? null;
    const fee = offer?.price?.components?.deliveryCents ?? 0;
    if (total === null || fee === null) return null;
    delivery = Math.max(delivery ?? 0, fee);
    return (total - fee) * item.quantity;
  });
  const dishes = sum(parts);
  return { key: `${shop.id}|${listing.id}`, shop, listing, items, selectable,
    totalCents: dishes === null ? null : dishes + (delivery ?? 0),
    deliveryCents: dishes === null ? null : delivery,
    etaMinutes: listing.etaMinutes ?? (etas.length ? Math.max(...etas) : null) };
}

/** 组里的菜按店分开，每家店在每个能点的平台上各算一项。 */
export function shopOffers(items: Candidate[]): ShopOffer[] {
  return groupByShop(items).flatMap(({ shop, items: shopItems }) => shop.platformListings
    .filter(listing => listing.availability === 'AVAILABLE')
    .map(listing => estimate(shop, shopItems, listing)));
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

function compareOffers(a: ShopOffer, b: ShopOffer, sort: OfferSort): number {
  return Number(b.selectable) - Number(a.selectable)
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
export function rankShopCards(items: Candidate[], platform: PlatformFilter, sort: OfferSort): ShopCard[] {
  const byShop = new Map<string, ShopOffer[]>();
  for (const offer of rankOffers(shopOffers(items), platform, sort)) {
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

/** 单菜参考价（不含配送费）：跨平台一致时显示单价，不同时显示最低价“起”。 */
export function dishUnitPrice(item: Candidate, offers: ShopOffer[]): string | null {
  const listingIds = new Set(offers.map(offer => offer.listing.id));
  const prices: number[] = [];
  for (const offer of item.dish.offers) {
    if (listingIds.size && !listingIds.has(offer.shopListingId)) continue;
    if (offer.availability !== 'AVAILABLE' || offer.priceStatus === 'INVALID') continue;
    const total = offer.price?.totalCents ?? null;
    const fee = offer.price?.components?.deliveryCents ?? null;
    if (total !== null && fee !== null) prices.push(Math.max(0, total - fee));
  }
  if (!prices.length) return null;
  const min = Math.min(...prices), max = Math.max(...prices);
  return min === max ? yuan(min) : `${yuan(min)}起`;
}

/** 跨店比较：在当前有可选报价的店铺里，标出送达最快的店（并列都标；只有一家或全一样时不标）。 */
export function fastestShopIds(cards: ShopCard[]): Set<string> {
  const open = cards.filter(card => card.offers.some(offer => offer.selectable));
  const bestEta = (card: ShopCard) => {
    const etas = card.offers.filter(offer => offer.selectable && offer.etaMinutes !== null).map(offer => offer.etaMinutes!);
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
  const open = offers.filter((offer): offer is ShopOffer & { totalCents: number } => offer.selectable && offer.totalCents !== null);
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
    const groupItems = items.filter(item => item.groupId === group.id);
    if (!groupItems.length) continue;
    for (const card of rankShopCards(groupItems, platform, sort)) {
      if (card.offers.some(offer => offer.selectable)) {
        result.push({ key: `${group.id}|${card.shop.id}`, group, card });
      }
    }
  }
  return result;
}

export const yuan = (cents: number | null) => cents === null ? '金额未知' : `¥${(cents / 100).toFixed(2)}`;

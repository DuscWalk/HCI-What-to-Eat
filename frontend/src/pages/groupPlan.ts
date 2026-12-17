import type { Candidate, PlatformCode, ShopListing } from '../api/candidates';

/** 一家店在一个平台上点这组里它的那几道菜：估价、送达时间、能不能点。不能跨店下单，所以一项就是一单。 */
export type ShopOffer = {
  key: string;
  shop: Candidate['dish']['shop'];
  listing: ShopListing;
  items: Candidate[];
  totalCents: number | null;
  etaMinutes: number | null;
  selectable: boolean;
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

/** 按平台筛选后排序：点不了的排最后；按送达时间排时同样快的比价格，按价格排时同样贵的比送达时间。 */
export function rankOffers(offers: ShopOffer[], platform: PlatformFilter, sort: OfferSort): ShopOffer[] {
  return offers.filter(offer => platform === 'ALL' || offer.listing.platformCode === platform).sort((a, b) =>
    Number(b.selectable) - Number(a.selectable)
    || (sort === 'ETA' ? ascending(a.etaMinutes, b.etaMinutes) || ascending(a.totalCents, b.totalCents)
      : ascending(a.totalCents, b.totalCents) || ascending(a.etaMinutes, b.etaMinutes))
    || platformOrder.indexOf(a.listing.platformCode) - platformOrder.indexOf(b.listing.platformCode)
    || a.shop.name.localeCompare(b.shop.name, 'zh-CN'));
}

export type OfferMark = '最快' | '最便宜';

/** 列出的能点的项里，送达最快、估价最便宜的各标出来，并列的都标；所有项一样（包括只有一项）时不标。 */
export function offerMarks(offers: ShopOffer[]): Map<string, OfferMark[]> {
  const open = offers.filter(offer => offer.selectable);
  const marks = new Map<string, OfferMark[]>();
  const mark = (label: OfferMark, value: (offer: ShopOffer) => number | null) => {
    const known = open.filter(offer => value(offer) !== null);
    const best = Math.min(...known.map(offer => value(offer)!));
    const winners = known.filter(offer => value(offer) === best);
    if (!winners.length || winners.length === open.length) return;
    for (const offer of winners) marks.set(offer.key, [...(marks.get(offer.key) ?? []), label]);
  };
  mark('最快', offer => offer.etaMinutes);
  mark('最便宜', offer => offer.totalCents);
  return marks;
}

export const yuan = (cents: number | null) => cents === null ? '金额未知' : `¥${(cents / 100).toFixed(2)}`;

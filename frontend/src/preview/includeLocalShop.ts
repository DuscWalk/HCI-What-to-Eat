import type { DisplayShop } from '../api/discovery';

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

// 只在首页合并只读门店。保留服务端返回的相对顺序，不改写原店铺或候选数据。
export function includeLocalShop(shops: DisplayShop[], local: DisplayShop,
  { query, category, sort }: { query: string; category: string; sort: string }) {
  if (category !== '全部美食' && category !== local.category) return shops;
  const term = normalize(query);
  const matches = term ? local.dishes.filter(dish =>
    normalize(dish.name).includes(term) || normalize(dish.category ?? '').includes(term)) : [];
  if (term && !matches.length && !normalize(local.name).includes(term) && !normalize(local.category).includes(term)) return shops;

  const ids = matches.map(dish => dish.id);
  const shop = { ...local, matchedDishIds: ids, nameMatchedDishIds: ids };
  let index = 0;
  if (sort === '距离最近') index = shops.findIndex(s => (s.distance ?? Infinity) > (shop.distance ?? Infinity));
  if (sort === '评分优先') index = shops.findIndex(s => (s.rating ?? -1) < (shop.rating ?? -1));
  if (index < 0) index = shops.length;
  return [...shops.slice(0, index), shop, ...shops.slice(index)];
}

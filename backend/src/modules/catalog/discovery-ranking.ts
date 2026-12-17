import { createHash } from 'node:crypto';
import { DEFAULT_TASTE_WEIGHT } from '../profile/index.js';
import type { RecommendationHistoryRecord } from '../recommendation/recommendation.types.js';
import { matchesBrowseCategory } from './discovery-match.js';
import type { DishDTO, ShopDTO } from './catalog.types.js';
import type { DiscoveryQuery } from './discovery.js';

type DiscoveryShop = { shop: ShopDTO; dishes: DishDTO[]; matchedDishIds?: string[] };
const DRINK_CATEGORIES = ['奶茶咖啡', '甜品饮品'];
const FOOD_CATEGORIES = ['家常炒菜', '米饭快餐', '粉面饺子', '轻食沙拉', '汉堡披萨', '麻辣烫冒菜', '烧烤炸串', '日韩料理'];
const DAY_MS = 86_400_000;
const HOME_TASTE_BOOST = 0.30;
const REPEATED_TASTE_PENALTY = 0.12;
const TASTE_EXPOSURE_DECAY = 0.75;
const REFRESH_SCORE_RANGE = 0.045;

function tasteAffinity({ shop, dishes, matchedDishIds }: DiscoveryShop, tag: string, category?: string): number {
  if (DRINK_CATEGORIES.includes(shop.category ?? '')) return 0;
  const available = dishes.filter(dish => dish.offers.some(offer => offer.availability === 'AVAILABLE')
    && !DRINK_CATEGORIES.some(drink => matchesBrowseCategory(drink, dish.name, dish.category)));
  const matches = available.filter(dish => !category || (matchedDishIds
    ? matchedDishIds.includes(dish.id) : matchesBrowseCategory(category, dish.name, dish.category)));
  const menu = matches.length ? matches : available;
  const count = menu.filter(dish => dish.tasteTags?.includes(tag)).length;
  if (count) return 0.35 + 0.65 * count / menu.length;
  // An explicit cuisine label is a weaker signal than actual menu tags.
  if (tag === '香辣' && menu.some(dish => !dish.tasteTags?.length) && /川菜|湘菜/u.test(`${shop.category} ${shop.name}`)) return 0.2;
  return 0;
}

export const categoryShopTier = { PRIMARY: 3, SECTION: 2, DISH: 1, WEAK: 0 } as const;

export function mixCategoryShops<T extends { categoryTier: number }>(ordered: T[]): T[] {
  const primary = ordered.filter(item => item.categoryTier === categoryShopTier.PRIMARY);
  const sections = ordered.filter(item => item.categoryTier === categoryShopTier.SECTION);
  const mixed: T[] = [];
  const rounds = Math.max(Math.ceil(primary.length / 2), sections.length);
  for (let index = 0; index < rounds; index++) {
    mixed.push(...primary.slice(index * 2, index * 2 + 2), ...sections.slice(index, index + 1));
  }
  return mixed.concat(ordered.filter(item => item.categoryTier < categoryShopTier.SECTION)
    .sort((a, b) => b.categoryTier - a.categoryTier));
}

export function rankDiscovery<T extends DiscoveryShop>(
  shops: T[], query: Pick<DiscoveryQuery, 'sort' | 'category' | 'q' | 'refreshSeed'>, quality: (shop: T) => number,
  weights: Readonly<Record<string, number>>, history: readonly RecommendationHistoryRecord[], now: Date,
): T[] {
  if (query.sort !== 'QUALITY' || query.q) return shops;
  const historyScores = new Map<string, number>();
  for (const record of history) {
    const strength = record.kind === 'SELECTED' ? 1 : record.kind === 'CANDIDATE_NOT_SELECTED' ? 0.15 : 0.35;
    const decay = 0.5 ** ((now.getTime() - record.occurredAt.getTime()) / (45 * DAY_MS));
    historyScores.set(record.shopId, (historyScores.get(record.shopId) ?? 0) + strength * decay);
  }
  const useTaste = !query.category || FOOD_CATEGORIES.includes(query.category);
  const preferences = useTaste ? Object.entries(weights).filter(([, weight]) => weight !== DEFAULT_TASTE_WEIGHT) : [];
  const refreshSeed = query.category ? undefined : query.refreshSeed;
  if (!preferences.length && !historyScores.size && !refreshSeed) return shops;

  const rows = shops.map(item => {
    let preferred: { tag: string; affinity: number; strength: number } | undefined;
    let lowerTasteScore = 0;
    for (const [tag, weight] of preferences) {
      const affinity = tasteAffinity(item, tag, query.category);
      const strength = affinity * (weight - DEFAULT_TASTE_WEIGHT) / DEFAULT_TASTE_WEIGHT;
      lowerTasteScore = Math.min(lowerTasteScore, strength);
      if (strength > (preferred?.strength ?? 0)) preferred = { tag, affinity, strength };
    }
    const historyBonus = 0.06 * Math.min(1, (historyScores.get(item.shop.id) ?? 0) / 3);
    const tasteAdjustment = 0.12 * (lowerTasteScore + (query.category ? preferred?.strength ?? 0 : 0));
    // Use a stable per-shop variation so pages within the same fetch agree on the full order.
    const variation = refreshSeed
      ? createHash('sha256').update(refreshSeed).update(item.shop.id).digest().readUInt32BE() / 2 ** 32 * REFRESH_SCORE_RANGE : 0;
    return { item, preferred, score: quality(item) + historyBonus + tasteAdjustment + variation };
  }).sort((a, b) => b.score - a.score);

  if (query.category || !rows.some(row => row.preferred)) return rows.map(row => row.item);

  // Repeated tastes build up a penalty that fades as other shops appear.
  const exposure = new Map<string, number>();
  const ranked: T[] = [];
  while (rows.length) {
    let bestIndex = 0;
    let bestScore = -Infinity;
    for (const [index, { score, preferred }] of rows.entries()) {
      const repeated = preferred ? exposure.get(preferred.tag) ?? 0 : 0;
      const adjusted = score + (preferred ? HOME_TASTE_BOOST * preferred.strength
        - REPEATED_TASTE_PENALTY * repeated ** 2 * preferred.affinity : 0);
      if (adjusted <= bestScore) continue;
      bestIndex = index;
      bestScore = adjusted;
    }
    const [next] = rows.splice(bestIndex, 1);
    ranked.push(next!.item);
    for (const [tag, amount] of exposure) exposure.set(tag, amount * TASTE_EXPOSURE_DECAY);
    const tag = next!.preferred?.tag;
    if (tag) exposure.set(tag, (exposure.get(tag) ?? 0) + 1);
  }
  return ranked;
}

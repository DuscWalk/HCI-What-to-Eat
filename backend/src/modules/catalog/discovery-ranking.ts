import type { RecommendationReason } from '../semantics/profile.js';
import { evidenceFor, type EvidenceIndex } from '../semantics/evidence.js';
import { createHash } from 'node:crypto';
import { DEFAULT_TASTE_WEIGHT } from '../profile/index.js';
import type { RecommendationHistoryRecord } from '../recommendation/recommendation.types.js';
import { matchesBrowseCategory } from './discovery-match.js';
import type { DishDTO, ShopDTO } from './catalog.types.js';
import type { DiscoveryQuery } from './discovery.js';

type DiscoveryShop = { shop: ShopDTO; dishes: DishDTO[]; matchedDishIds?: string[] };
const DRINK_CATEGORIES = ['奶茶咖啡', '甜品饮品'];
const PRESETS = ['家常', '清淡', '香辣', '酸辣', '甜口'];
const DAY_MS = 86_400_000;
const REFRESH_SCORE_RANGE = 0.045;
const HOME_SHARE = 0.70;
const CATEGORY_CAP = 0.60;
const EXPLORATION_SHARE = 0.05;
const LEADING_PREFERRED_SLOTS = 2;
const LEADING_SHARE_THRESHOLD = 0.30;
const AFFINITY_PRIOR_SIZE = 2;
const AFFINITY_BOOST = 0.45;
const STRONGLY_DISLIKED_RATIO = 0.25;

function menuTastes({ shop, dishes, matchedDishIds }: DiscoveryShop, configuredTags: ReadonlySet<string>, category?: string, index?: EvidenceIndex) {
  const evidence = new Map<string, number>();
  let size = 0;
  for (const dish of dishes) {
    if (!dish.offers.some(offer => offer.availability === 'AVAILABLE')) continue;
    if (category) {
      if (!(matchedDishIds ? matchedDishIds.includes(dish.id)
        : matchesBrowseCategory(category, dish.name, dish.category))) continue;
    } else if (DRINK_CATEGORIES.includes(shop.category ?? '')
      || DRINK_CATEGORIES.some(drink => matchesBrowseCategory(drink, dish.name, dish.category))) continue;
    size++;
    for (const [tag, strength] of index?.get(dish.id) ?? evidenceFor({ ...dish, shopCategory: shop.category }, configuredTags)) {
      evidence.set(tag, (evidence.get(tag) ?? 0) + strength);
    }
  }
  return { size, evidence };
}

function chooseWeighted<T extends { weight: number; credit: number }>(choices: T[], allowed?: ReadonlySet<T>): T {
  let total = 0;
  let chosen: T | undefined;
  for (const choice of choices) {
    total += choice.weight;
    choice.credit += choice.weight;
    if ((!allowed || allowed.has(choice)) && (!chosen || choice.credit > chosen.credit)) chosen = choice;
  }
  const winner = chosen ?? choices[0]!;
  winner.credit -= total;
  return winner;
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
  weights: Readonly<Record<string, number>>, history: readonly RecommendationHistoryRecord[], now: Date, index?: EvidenceIndex,
  reasons?: Map<string, RecommendationReason>,
): T[] {
  if (query.sort !== 'QUALITY' || query.q) return shops;
  const historyScores = new Map<string, number>();
  const orderCounts = new Map<string, number>();
  for (const record of history) {
    if (record.kind === 'SELECTED' || record.kind === 'PREVIOUSLY_ORDERED') {
      orderCounts.set(record.shopId, (orderCounts.get(record.shopId) ?? 0) + 1);
    }
    const strength = record.kind === 'SELECTED' ? 1 : record.kind === 'CANDIDATE_NOT_SELECTED' ? 0.15 : 0.35;
    const decay = 0.5 ** ((now.getTime() - record.occurredAt.getTime()) / (45 * DAY_MS));
    historyScores.set(record.shopId, (historyScores.get(record.shopId) ?? 0) + strength * decay);
  }
  const active = Object.values(weights).some(weight => weight !== DEFAULT_TASTE_WEIGHT);
  if (!active && !historyScores.size && !query.refreshSeed) return shops;

  const configuredTags = new Set(Object.keys(weights));
  // Preserve the default exposure of preset categories while personalizing the mix.
  const tastes = active ? [...new Set([...PRESETS, ...Object.keys(weights)])].map(tag => ({
    tag, weight: weights[tag] ?? DEFAULT_TASTE_WEIGHT, credit: 0,
  })) : [];
  const rows = shops.map(item => {
    const menu = menuTastes(item, configuredTags, query.category, index);
    const historyBonus = 0.06 * Math.min(1, (historyScores.get(item.shop.id) ?? 0) / 3);
    const random = createHash('sha256').update(query.refreshSeed ?? '').update(item.shop.id)
      .digest().readUInt32BE() / 2 ** 32;
    const variation = query.refreshSeed ? random * REFRESH_SCORE_RANGE : 0;
    const rawRatio = (tag: string) => (menu.evidence.get(tag) ?? 0) / (menu.size || 1);
    // Shrink small-sample menus toward zero so a 1/1 side dish does not outrank a dedicated menu.
    const affinity = (tag: string) => (menu.evidence.get(tag) ?? 0) / (menu.size + AFFINITY_PRIOR_SIZE);
    const mildPenalty = Math.max(0, ...tastes.filter(({ weight }) => weight > 0 && weight < DEFAULT_TASTE_WEIGHT)
      .map(({ tag, weight }) => rawRatio(tag) * (1 - weight / DEFAULT_TASTE_WEIGHT)));
    const zeroDislike = Math.max(0, ...tastes.filter(({ weight }) => weight === 0)
      .map(({ tag }) => rawRatio(tag)));
    const penalty = query.category
      ? 0.08 * mildPenalty + 0.25 * zeroDislike
      : 0.15 * mildPenalty + 0.50 * zeroDislike;
    return {
      item, menu, affinity, random,
      stronglyDisliked: zeroDislike >= STRONGLY_DISLIKED_RATIO,
      score: quality(item) + historyBonus + variation - penalty,
    };
  });

  let available = tastes.filter(taste => taste.weight > 0 && rows.some(row => (row.menu.evidence.get(taste.tag) ?? 0) > 0));
  let share = available.length ? HOME_SHARE : 0;
  if (query.category) {
    // A category click overrides long-term tastes when matching shops or dishes are scarce.
    const preferred = tastes.filter(taste => taste.weight > DEFAULT_TASTE_WEIGHT);
    const total = preferred.reduce((sum, taste) => sum + taste.weight, 0);
    const dishes = rows.reduce((sum, row) => sum + row.menu.size, 0);
    available = preferred.map(({ tag, weight }) => {
      const hits = rows.filter(row => (row.menu.evidence.get(tag) ?? 0) > 0);
      const count = hits.reduce((n, row) => n + row.menu.evidence.get(tag)!, 0);
      const support = Math.sqrt(hits.length / (rows.length || 1) * count / (dishes || 1));
      return { tag, credit: 0, weight: weight / total * Math.min(1, 2 * support) };
    }).filter(taste => taste.weight > 0);
    share = available.reduce((sum, taste) => sum + taste.weight, 0) * CATEGORY_CAP;
  }

  const ordered = [...rows].sort((a, b) => b.score - a.score);
  if (!share && !query.refreshSeed) return ordered.map(row => row.item);
  // Avoid frozen random exploration on category pages without a refresh seed or on very short buckets.
  const allowExplore = (!query.category || Boolean(query.refreshSeed)) && rows.length > LEADING_PREFERRED_SLOTS;
  const exploreWeight = allowExplore ? EXPLORATION_SHARE : 0;
  const sources = [
    { kind: 'taste', weight: share, credit: 0 },
    { kind: 'quality', weight: Math.max(0, 1 - share - exploreWeight), credit: 0 },
    ...(allowExplore ? [{ kind: 'explore', weight: exploreWeight, credit: 0 }] : []),
  ];
  const used = new Set<T>();
  const queues = available.map(taste => ({
    ...taste,
    rows: rows.filter(row => (row.menu.evidence.get(taste.tag) ?? 0) > 0)
      .sort((a, b) => b.score - a.score + AFFINITY_BOOST * (b.affinity(taste.tag) - a.affinity(taste.tag))).reverse(),
  }));
  const exploration = [...rows].sort((a, b) => Number(a.stronglyDisliked) - Number(b.stronglyDisliked) || a.random - b.random);
  const result: T[] = [];
  let lastTaste: string | undefined;
  while (ordered.length) {
    for (const queue of queues) {
      while (queue.rows.length && used.has(queue.rows.at(-1)!.item)) queue.rows.pop();
    }
    const remaining = queues.filter(queue => queue.rows.length);
    const preferredRemaining = remaining.filter(queue => (weights[queue.tag] ?? DEFAULT_TASTE_WEIGHT) > DEFAULT_TASTE_WEIGHT);
    const inLeadingWindow = result.length < LEADING_PREFERRED_SLOTS && share >= LEADING_SHARE_THRESHOLD && preferredRemaining.length > 0;
    const tasteSource = sources[0]!;
    const source = chooseWeighted(sources, inLeadingWindow ? new Set([tasteSource]) : undefined).kind;
    let next;
    if (source === 'taste' && remaining.length) {
      const queue = chooseWeighted(remaining, inLeadingWindow ? new Set(preferredRemaining) : undefined);
      lastTaste = queue.tag;
      next = queue.rows.pop();
    } else {
      const pool = source === 'explore' ? exploration : ordered;
      const first = pool.find(row => !used.has(row.item))!;
      // Break quality ties and explore beyond the last personalized taste where possible.
      const previous = lastTaste;
      next = previous ? pool.find(row => !used.has(row.item) && !(row.menu.evidence.get(previous) ?? 0)
        && (source === 'explore' ? (!row.stronglyDisliked || first.stronglyDisliked) : row.score === first.score)) ?? first : first;
      lastTaste = undefined;
    }
    // Explain the queue that actually produced this row, not an arbitrary match in its menu.
    const item = next!.item;
    used.add(item);
    if (lastTaste && (weights[lastTaste] ?? DEFAULT_TASTE_WEIGHT) > DEFAULT_TASTE_WEIGHT) {
      reasons?.set(item.shop.id, { kind: 'TASTE', tag: lastTaste });
    } else if (source !== 'explore' && (orderCounts.get(item.shop.id) ?? 0) >= 2) {
      reasons?.set(item.shop.id, { kind: 'FREQUENT' });
    }
    result.push(item);
    while (ordered.length && used.has(ordered[0]!.item)) ordered.shift();
  }
  return result;
}

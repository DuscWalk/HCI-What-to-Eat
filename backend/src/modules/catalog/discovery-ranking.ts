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

// Map rich/secondary explicit tags to preset tastes with softer confidence unless configured directly.
const TASTE_TAG_EXPANSIONS: Readonly<Record<string, ReadonlyArray<readonly [string, number]>>> = {
  重口: [['香辣', 0.6]],
  麻辣: [['香辣', 0.9]],
  微辣: [['香辣', 0.75]],
  中辣: [['香辣', 0.9]],
  特辣: [['香辣', 1.0]],
  爆辣: [['香辣', 1.0]],
  鲜辣: [['香辣', 0.85]],
  偏辣: [['香辣', 0.75]],
  辣: [['香辣', 0.85]],
  椒麻: [['香辣', 0.75]],
  藤椒: [['香辣', 0.7]],
  剁椒: [['香辣', 0.85]],
  酸爽: [['酸辣', 0.65]],
  酸甜: [['甜口', 0.7]],
  微甜: [['甜口', 0.65]],
  清甜: [['甜口', 0.65], ['清淡', 0.4]],
  少糖: [['清淡', 0.4], ['甜口', 0.4]],
  无糖: [['清淡', 0.6]],
  健康: [['清淡', 0.55]],
  低脂: [['清淡', 0.7]],
  低卡: [['清淡', 0.7]],
  少油: [['清淡', 0.7]],
  少盐: [['清淡', 0.65]],
  清爽: [['清淡', 0.75]],
  原味: [['清淡', 0.55]],
  清汤: [['清淡', 0.8]],
  鲜美: [['清淡', 0.5], ['家常', 0.4]],
  咸鲜: [['家常', 0.6]],
  咸香: [['家常', 0.65]],
  下饭: [['家常', 0.55]],
};

const DISH_TEXT_TASTES: ReadonlyArray<readonly [string, RegExp]> = [
  ['香辣', /川菜|湘菜|麻辣|冒菜|水煮|剁椒|香辣|辣|藤椒|泡椒|宫保|毛血旺|火锅|烤鱼|口水鸡/u],
  ['酸辣', /酸辣|酸菜鱼|螺蛳粉|酸汤|冬阴功|泡菜/u],
  ['清淡', /清淡|清汤|清蒸|白灼|轻食|沙拉|色拉|时蔬|蔬菜碗|能量碗|白粥|菌菇|燕麦/u],
  ['甜口', /甜品|蛋糕|糖水|布丁|冰淇淋|雪糕|焦糖|蜜汁|糖醋|照烧|红豆|双皮奶/u],
  ['家常', /家常|番茄鸡蛋|蛋炒饭|卤肉|土豆丝|小炒/u],
];

const SHOP_CATEGORY_TASTES: ReadonlyArray<readonly [string, RegExp]> = [
  ['香辣', /川菜|湘菜|麻辣烫|冒菜|麻辣香锅|烧烤|炸串|火锅/u],
  ['清淡', /轻食|沙拉/u],
  ['甜口', /甜品|蛋糕/u],
  ['家常', /家常炒菜|家常菜/u],
];

function recordEvidence(target: Map<string, number>, tag: string, strength: number) {
  if (strength > (target.get(tag) ?? 0)) target.set(tag, strength);
}

function dishTasteEvidence(dish: DishDTO, shopCategory: string | null, configuredTags: ReadonlySet<string>) {
  const evidence = new Map<string, number>();
  const explicit = dish.tasteTags ?? [];
  if (explicit.length) {
    for (const raw of explicit) {
      const tag = raw.trim();
      if (!tag) continue;
      recordEvidence(evidence, tag, 1);
      if (!configuredTags.has(tag)) {
        for (const [preset, weight] of TASTE_TAG_EXPANSIONS[tag] ?? []) {
          recordEvidence(evidence, preset, weight);
        }
      }
    }
    return evidence;
  }
  // When a dish lacks explicit taste tags, infer softer evidence from dish name/section, then shop cuisine.
  const dishText = `${dish.name} ${dish.category ?? ''}`;
  for (const [preset, pattern] of DISH_TEXT_TASTES) {
    if (pattern.test(dishText)) recordEvidence(evidence, preset, 0.55);
  }
  if (shopCategory) {
    for (const [preset, pattern] of SHOP_CATEGORY_TASTES) {
      if (pattern.test(shopCategory)) recordEvidence(evidence, preset, 0.30);
    }
  }
  return evidence;
}

function menuTastes({ shop, dishes, matchedDishIds }: DiscoveryShop, configuredTags: ReadonlySet<string>, category?: string) {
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
    for (const [tag, strength] of dishTasteEvidence(dish, shop.category, configuredTags)) {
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
  weights: Readonly<Record<string, number>>, history: readonly RecommendationHistoryRecord[], now: Date,
): T[] {
  if (query.sort !== 'QUALITY' || query.q) return shops;
  const historyScores = new Map<string, number>();
  for (const record of history) {
    const strength = record.kind === 'SELECTED' ? 1 : record.kind === 'CANDIDATE_NOT_SELECTED' ? 0.15 : 0.35;
    const decay = 0.5 ** ((now.getTime() - record.occurredAt.getTime()) / (45 * DAY_MS));
    historyScores.set(record.shopId, (historyScores.get(record.shopId) ?? 0) + strength * decay);
  }
  const active = Object.values(weights).some(weight => weight !== DEFAULT_TASTE_WEIGHT);
  if (!active && !historyScores.size && !query.refreshSeed) return shops;

  const configuredTags = new Set(Object.keys(weights));
  // The settings donut includes omitted preset sliders at their default value.
  const tastes = active ? [...new Set([...PRESETS, ...Object.keys(weights)])].map(tag => ({
    tag, weight: weights[tag] ?? DEFAULT_TASTE_WEIGHT, credit: 0,
  })) : [];
  const rows = shops.map(item => {
    const menu = menuTastes(item, configuredTags, query.category);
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
    used.add(next!.item);
    result.push(next!.item);
    while (ordered.length && used.has(ordered[0]!.item)) ordered.shift();
  }
  return result;
}

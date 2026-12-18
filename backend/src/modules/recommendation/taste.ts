import { DEFAULT_TASTE_WEIGHT, TASTE_PRESETS, type DerivedTastePreferences } from '../profile/profile.schemas.js';
import type { RecommendationHistoryRecord } from './recommendation.types.js';

/** 单个自定义口味的语义映射（由线 A / LLM 分类层产出并缓存，推荐引擎消费）。 */
export type TasteMapping = {
  tag: string;
  /** 映射到 5 个标准口味的权重，范围 0~1。 */
  mappedPresets: Record<string, number>;
  /** 菜名/分类兜底关键词。 */
  keywords: string[];
  source: 'LLM' | 'RULE';
};

/** 历史记录对单个口味权重的最大偏移（±15），温和推动但不绑架用户手动滑块。 */
export const HISTORY_DELTA_MAX = 15;
/** 累计命中 3 次菜品口味后达到满额偏移强度，避免单次点餐立刻拉满。 */
const HISTORY_FULL_CONFIDENCE_HITS = 3;
/** 历史口味时间衰减半衰期（天）：30 天前的记录权重减半。 */
export const HISTORY_HALF_LIFE_DAYS = 30;
/** 刚吃过冷却周期（天）及最大扣分。 */
export const COOLDOWN_DAYS = 3;
export const DISH_COOLDOWN_MAX = 0.25;
export const SHOP_COOLDOWN_MAX = 0.1;
const MS_PER_DAY = 86_400_000;
/** 文本兜底匹配时视为否定的紧邻前缀字（如“不辣”“无糖”“免葱”）。 */
const NEGATION_PREFIX = new Set(['不', '无', '免', '少', '非', '去']);
/** 为后续 L2 动态调参预留的安全上下限。 */
export const DYNAMIC_BOOST_MAX = 30;

const presetSet = new Set<string>(TASTE_PRESETS);

export const normalizeTasteTag = (tag: string) => tag.normalize('NFKC').trim().toLowerCase();
export const clampWeight = (value: number) => Math.min(100, Math.max(0, Math.round(value)));
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export type DishTasteSubject = {
  tasteTags: readonly string[] | null;
  name?: string;
  category?: string | null;
  shopCategory?: string | null;
};

/** 检查 haystack 中是否存在未被否定前缀（如“不辣”“无糖”）修饰的 term；若 term 自身以否定字开头则直接匹配。 */
export function containsPositiveTerm(haystack: string, term: string): boolean {
  if (!term) return false;
  const startsWithNegation = NEGATION_PREFIX.has(term[0]!);
  let from = 0;
  while (from <= haystack.length - term.length) {
    const index = haystack.indexOf(term, from);
    if (index === -1) return false;
    if (startsWithNegation || index === 0 || !NEGATION_PREFIX.has(haystack[index - 1]!)) return true;
    from = index + 1;
  }
  return false;
}

/**
 * 从有效记录（已选定 / 曾点过）中汇总各标准口味的历史偏移量。
 * 候选未选（CANDIDATE_NOT_SELECTED）、已删除或关闭“用于推荐”的记录不计入。
 * 传入 now 时按 30 天半衰期做时间衰减，近期点餐权重更高。
 */
export function computeHistoryTasteDeltas(
  records: readonly RecommendationHistoryRecord[],
  dishTagsById: ReadonlyMap<string, readonly string[] | null>,
  now?: Date,
): { historyRecordCount: number; historyDeltas: Record<string, number> } {
  const counts = new Map<string, number>();
  let totalTagHits = 0;
  let historyRecordCount = 0;

  for (const record of records) {
    if (record.deletedAt !== null || !record.useForRecommendation) continue;
    if (record.kind !== 'SELECTED' && record.kind !== 'PREVIOUSLY_ORDERED') continue;
    const ageDays = now ? Math.max(0, (now.getTime() - record.occurredAt.getTime()) / MS_PER_DAY) : 0;
    const decay = now ? Math.pow(0.5, ageDays / HISTORY_HALF_LIFE_DAYS) : 1;
    const dishIds = record.dishIds ?? (record.dishId ? [record.dishId] : []);
    let recordMatched = false;
    for (const dishId of new Set(dishIds)) {
      const tags = dishTagsById.get(dishId);
      if (!tags?.length) continue;
      for (const tag of new Set(tags)) {
        if (!presetSet.has(tag)) continue;
        counts.set(tag, (counts.get(tag) ?? 0) + decay);
        totalTagHits += decay;
        recordMatched = true;
      }
    }
    if (recordMatched) historyRecordCount += 1;
  }

  if (totalTagHits === 0) return { historyRecordCount: 0, historyDeltas: {} };

  const baseline = 1 / TASTE_PRESETS.length;
  const confidence = Math.min(1, totalTagHits / HISTORY_FULL_CONFIDENCE_HITS);
  const historyDeltas: Record<string, number> = {};
  for (const preset of TASTE_PRESETS) {
    const share = (counts.get(preset) ?? 0) / totalTagHits;
    const raw = (share - baseline) * HISTORY_DELTA_MAX * 2 * confidence;
    const delta = Math.round(clamp(raw, -HISTORY_DELTA_MAX, HISTORY_DELTA_MAX));
    if (delta !== 0) historyDeltas[preset] = delta;
  }
  return { historyRecordCount, historyDeltas };
}

/** 计算“刚吃过冷却”扣分：3 天内同道菜最多扣 0.25、同家店最多扣 0.10，线性衰减至 0，取较大值避免重复扣分。 */
export function recentCooldownPenalty(
  records: readonly RecommendationHistoryRecord[],
  shopId: string,
  dishId: string,
  now: Date,
): number {
  let dishPenalty = 0;
  let shopPenalty = 0;
  for (const record of records) {
    if (record.deletedAt !== null || !record.useForRecommendation) continue;
    if (record.kind !== 'SELECTED' && record.kind !== 'PREVIOUSLY_ORDERED') continue;
    if (record.shopId !== shopId) continue;
    const ageDays = (now.getTime() - record.occurredAt.getTime()) / MS_PER_DAY;
    if (ageDays < 0 || ageDays >= COOLDOWN_DAYS) continue;
    const remaining = 1 - ageDays / COOLDOWN_DAYS;
    shopPenalty = Math.max(shopPenalty, SHOP_COOLDOWN_MAX * remaining);
    const dishIds = record.dishIds ?? (record.dishId ? [record.dishId] : []);
    if (dishIds.includes(dishId)) dishPenalty = Math.max(dishPenalty, DISH_COOLDOWN_MAX * remaining);
  }
  return Math.max(dishPenalty, shopPenalty);
}

export function buildDerivedTastePreferences(
  manualWeights: Readonly<Record<string, number>>,
  historyRecordCount: number,
  historyDeltas: Readonly<Record<string, number>>,
): DerivedTastePreferences {
  const effectiveWeights: Record<string, number> = {};
  const keys = new Set<string>([...TASTE_PRESETS, ...Object.keys(manualWeights)]);
  for (const tag of keys) {
    const base = Object.hasOwn(manualWeights, tag) ? manualWeights[tag]! : DEFAULT_TASTE_WEIGHT;
    const delta = Object.hasOwn(historyDeltas, tag) ? historyDeltas[tag]! : 0;
    effectiveWeights[tag] = clampWeight(base + delta);
  }
  return { historyRecordCount, historyDeltas: { ...historyDeltas }, effectiveWeights };
}

/**
 * 构建长期口味打分函数（结合手动滑块、历史偏移及可选的 L2 动态微调）。
 * 手动权重 100 → +1、50 → 0、0 → -1；历史偏移 ±15 → ±0.3。
 */
export function createTasteScorer(options: {
  manualWeights?: Readonly<Record<string, number>>;
  historyDeltas?: Readonly<Record<string, number>>;
  mappings?: ReadonlyMap<string, TasteMapping>;
  dynamicBoosts?: Readonly<Record<string, number>>;
}) {
  const { manualWeights, historyDeltas, mappings, dynamicBoosts } = options;
  const factors = new Map<string, number>();

  if (manualWeights) {
    for (const [tag, weight] of Object.entries(manualWeights)) {
      const factor = (weight - DEFAULT_TASTE_WEIGHT) / DEFAULT_TASTE_WEIGHT;
      if (factor !== 0) factors.set(tag, (factors.get(tag) ?? 0) + factor);
    }
  }
  if (historyDeltas) {
    for (const [tag, delta] of Object.entries(historyDeltas)) {
      if (delta !== 0) factors.set(tag, (factors.get(tag) ?? 0) + delta / DEFAULT_TASTE_WEIGHT);
    }
  }
  if (dynamicBoosts) {
    for (const [tag, boost] of Object.entries(dynamicBoosts)) {
      const clamped = clamp(boost, -DYNAMIC_BOOST_MAX, DYNAMIC_BOOST_MAX);
      if (clamped !== 0) factors.set(tag, (factors.get(tag) ?? 0) + clamped / DEFAULT_TASTE_WEIGHT);
    }
  }

  if (!factors.size) return () => 0;

  return (dish: DishTasteSubject): number => {
    const dishTagSet = new Set(dish.tasteTags ?? []);
    let haystack: string | undefined;
    const textOf = () => {
      if (haystack === undefined) {
        haystack = [dish.name, dish.category, dish.shopCategory]
          .filter((value): value is string => Boolean(value))
          .join(' ')
          .normalize('NFKC')
          .toLowerCase();
      }
      return haystack;
    };

    let scoreSum = 0;
    let matchedCount = 0;
    for (const [tag, factor] of factors) {
      if (dishTagSet.has(tag)) {
        scoreSum += factor;
        matchedCount += 1;
        continue;
      }
      const normalized = normalizeTasteTag(tag);
      const mapping = mappings?.get(normalized);
      if (mapping) {
        let strength = 0;
        for (const [preset, weight] of Object.entries(mapping.mappedPresets)) {
          if (dishTagSet.has(preset) && weight > 0) strength += weight;
        }
        strength = Math.min(1, strength);
        if (strength < 0.6 && mapping.keywords.some((kw) => containsPositiveTerm(textOf(), normalizeTasteTag(kw)))) {
          strength = 0.6;
        }
        if (strength > 0) {
          scoreSum += factor * strength;
          matchedCount += 1;
        }
        continue;
      }
      // 线 A 尚未提供映射时，对非预设自定义词做带否定前缀过滤的菜名/分类文本兜底。
      if (!presetSet.has(tag) && containsPositiveTerm(textOf(), normalized)) {
        scoreSum += factor * 0.5;
        matchedCount += 1;
      }
    }
    // 对命中标签取均值并封顶在 [-1, 1]，避免多标签菜分数膨胀。
    return matchedCount === 0 ? 0 : clamp(scoreSum / matchedCount, -1, 1);
  };
}

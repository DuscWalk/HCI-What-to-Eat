import { containsPositiveTerm, normalizeTasteTag, type EvidenceIndex } from '../semantics/evidence.js';
import { blend } from '../semantics/profile.js';
export { buildDerivedTastePreferences, HISTORY_DELTA_MAX, HISTORY_HALF_LIFE_DAYS, clampWeight } from '../semantics/profile.js';
export { containsPositiveTerm, normalizeTasteTag } from '../semantics/evidence.js';
import { DEFAULT_TASTE_WEIGHT, TASTE_PRESETS } from '../profile/profile.schemas.js';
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

/** 刚吃过冷却周期（天）及最大扣分。 */
export const COOLDOWN_DAYS = 3;
export const DISH_COOLDOWN_MAX = 0.25;
export const SHOP_COOLDOWN_MAX = 0.1;
const MS_PER_DAY = 86_400_000;
/** 为后续 L2 动态调参预留的安全上下限。 */
export const DYNAMIC_BOOST_MAX = 30;

const presetSet = new Set<string>(TASTE_PRESETS);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export type DishTasteSubject = {
  id?: string;
  tasteTags: readonly string[] | null;
  name?: string;
  category?: string | null;
  shopCategory?: string | null;
};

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

/**
 * 构建长期口味打分函数（结合手动滑块、历史偏移及可选的 L2 动态微调）。
 * 手动权重 100 → +1、50 → 0、0 → -1；历史偏移 ±15 → ±0.3。
 */
export function createTasteEvaluator(options: {
  index?: EvidenceIndex;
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
      const manual = manualWeights && Object.hasOwn(manualWeights, tag) ? manualWeights[tag]! : DEFAULT_TASTE_WEIGHT;
      const factor = (blend(manual, delta) - DEFAULT_TASTE_WEIGHT) / DEFAULT_TASTE_WEIGHT;
      if (factor !== 0) factors.set(tag, factor);
    }
  }
  if (dynamicBoosts) {
    for (const [tag, boost] of Object.entries(dynamicBoosts)) {
      const clamped = clamp(boost, -DYNAMIC_BOOST_MAX, DYNAMIC_BOOST_MAX);
      if (clamped !== 0) factors.set(tag, (factors.get(tag) ?? 0) + clamped / DEFAULT_TASTE_WEIGHT);
    }
  }

  return (dish: DishTasteSubject): { score: number; tag?: string } => {
    if (!factors.size) return { score: 0 };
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
    let best = 0;
    let preferred: string | undefined;
    // Keep the strongest positive contribution from the same evidence used for the score.
    function contribute(tag: string, value: number) {
      scoreSum += value;
      matchedCount++;
      if (value > best) { best = value; preferred = tag; }
    }
    for (const [tag, factor] of factors) {
      const resolved = dish.id && options.index?.get(dish.id);
      if (resolved && !mappings?.has(tag)) {
        const strength = resolved.get(tag) ?? 0;
        if (strength > 0) contribute(tag, factor * strength);
        continue;
      }
      if (dishTagSet.has(tag)) {
        contribute(tag, factor);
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
        if (strength > 0) contribute(tag, factor * strength);
        continue;
      }
      // 线 A 尚未提供映射时，对非预设自定义词做带否定前缀过滤的菜名/分类文本兜底。
      if (!presetSet.has(tag) && containsPositiveTerm(textOf(), normalized)) {
        contribute(tag, factor * 0.5);
      }
    }
    // 对命中标签取均值并封顶在 [-1, 1]，避免多标签菜分数膨胀。
    const score = matchedCount === 0 ? 0 : clamp(scoreSum / matchedCount, -1, 1);
    return score > 0 ? { score, tag: preferred } : { score };
  };
}

export function createTasteScorer(options: Parameters<typeof createTasteEvaluator>[0]) {
  const evaluate = createTasteEvaluator(options);
  return (dish: DishTasteSubject) => evaluate(dish).score;
}

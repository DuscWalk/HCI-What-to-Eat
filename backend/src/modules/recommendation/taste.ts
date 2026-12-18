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

/**
 * 从有效记录（已选定 / 曾点过）中汇总各标准口味的历史偏移量。
 * 候选未选（CANDIDATE_NOT_SELECTED）、已删除或关闭“用于推荐”的记录不计入。
 */
export function computeHistoryTasteDeltas(
  records: readonly RecommendationHistoryRecord[],
  dishTagsById: ReadonlyMap<string, readonly string[] | null>,
): { historyRecordCount: number; historyDeltas: Record<string, number> } {
  const counts = new Map<string, number>();
  let totalTagHits = 0;
  let historyRecordCount = 0;

  for (const record of records) {
    if (record.deletedAt !== null || !record.useForRecommendation) continue;
    if (record.kind !== 'SELECTED' && record.kind !== 'PREVIOUSLY_ORDERED') continue;
    const dishIds = record.dishIds ?? (record.dishId ? [record.dishId] : []);
    let recordMatched = false;
    for (const dishId of new Set(dishIds)) {
      const tags = dishTagsById.get(dishId);
      if (!tags?.length) continue;
      for (const tag of new Set(tags)) {
        if (!presetSet.has(tag)) continue;
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
        totalTagHits += 1;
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

    let score = 0;
    for (const [tag, factor] of factors) {
      if (dishTagSet.has(tag)) {
        score += factor;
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
        if (strength < 0.6 && mapping.keywords.some((kw) => kw && textOf().includes(normalizeTasteTag(kw)))) {
          strength = 0.6;
        }
        score += factor * strength;
        continue;
      }
      // 线 A 尚未提供映射时，对非预设自定义词做温和的菜名/分类文本兜底。
      if (!presetSet.has(tag) && normalized && textOf().includes(normalized)) {
        score += factor * 0.5;
      }
    }
    return score;
  };
}

import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { loadArchivedDishes } from '../catalog/catalog.service.js';
import type { CatalogEntry } from '../catalog/catalog.types.js';
import { TASTE_PRESETS, type DerivedTastePreferences } from '../profile/profile.schemas.js';
import type { RecommendationHistoryRecord } from '../recommendation/recommendation.types.js';
import { concept, digest, evidenceFor, type EvidenceIndex } from './evidence.js';

const DAY = 86400000;
export const HISTORY_DELTA_MAX = 15;
export const HISTORY_HALF_LIFE_DAYS = 30;
const presets = new Set<string>(TASTE_PRESETS);
const isEligible = (r: RecommendationHistoryRecord, now: Date) => r.deletedAt === null && r.useForRecommendation && r.occurredAt <= now
  && (r.kind === 'SELECTED' || r.kind === 'PREVIOUSLY_ORDERED');
export const clampWeight = (value: number) => Math.min(100, Math.max(0, Math.round(value)));
export function blend(manual: number, delta: number) {
  return clampWeight(manual + delta * (1 - Math.abs(manual - 50) / 50));
}
export function buildDerivedTastePreferences(manual: Readonly<Record<string, number>>, historyRecordCount: number,
  historyDeltas: Readonly<Record<string, number>>): DerivedTastePreferences {
  const tags = new Set([...TASTE_PRESETS, ...Object.keys(manual), ...Object.keys(historyDeltas)]);
  const effectiveWeights = Object.fromEntries([...tags].map(tag => [tag, blend(Object.hasOwn(manual, tag) ? manual[tag]! : 50,
    Object.hasOwn(historyDeltas, tag) ? historyDeltas[tag]! : 0)]));
  return { historyRecordCount, historyDeltas: { ...historyDeltas }, effectiveWeights };
}

// A ranking signal, not a claim about ingredients. Never return a user's weights or records.
export type RecommendationReason = { kind: 'TASTE'; tag: string } | { kind: 'FREQUENT' };

export type DietProfile = { derived: DerivedTastePreferences; index: EvidenceIndex; weights: Record<string, number> };
export function evidenceIndex(catalog: readonly CatalogEntry[], configured: ReadonlySet<string>) {
  return new Map(catalog.map(({ dish, shop, description, semanticFeatures }) => [dish.id,
    evidenceFor({ ...dish, shopCategory: shop.category, description }, configured, semanticFeatures)]));
}

const dishIds = (r: RecommendationHistoryRecord) => r.dishIds ?? (r.dishId ? [r.dishId] : []);

// Do not join a historical snapshot to a different dish after a catalogue replacement.
export function occasions(catalog: readonly CatalogEntry[], records: readonly RecommendationHistoryRecord[], now: Date, userId: string) {
  const dishes = new Map(catalog.map(({dish}) => [dish.id, dish]));
  const seen = new Set<string>();
  return records.filter(r => r.userId === userId && isEligible(r, now) && !seen.has(r.id) && seen.add(r.id)).map(r => {
    const ids = dishIds(r).filter((id, i) => {
      const dish = dishes.get(id);
      return dish && dish.shopId === r.shopId && (!r.dishNames || r.dishNames[i] === dish.name);
    });
    return { id: r.id, time: r.occurredAt.getTime(), dishes: [...new Set(ids)].sort() };
  }).filter(r => r.dishes.length).sort((a, b) => b.time - a.time || a.id.localeCompare(b.id));
}
type Meals = ReturnType<typeof occasions>;

/** The caller supplies consented history. Only look up missing IDs, never the full retired menu. */
export async function loadMealContext(tx: Prisma.TransactionClient, catalog: readonly CatalogEntry[],
  history: readonly RecommendationHistoryRecord[], now: Date, userId: string) {
  const missing = new Set<string>();
  for (const row of history) {
    if (row.userId !== userId || !isEligible(row, now)) continue;
    for (const id of dishIds(row)) missing.add(id);
  }
  if (missing.size) for (const { dish } of catalog) missing.delete(dish.id);
  const archived = missing.size ? await loadArchivedDishes(tx, [...missing]) : [];
  const entries = archived.length ? [...catalog, ...archived] : catalog;
  return { meals: occasions(entries, history, now, userId), entries, archived };
}

export function historyFingerprint(meals: Meals, index: EvidenceIndex) {
  return digest(meals.map(meal => [meal.id, meal.time, meal.dishes.map(id => [id, [...(index.get(id) ?? [])]])]));
}
type Stats = { count: number; dishes: Set<string>; score: number; direct: boolean };
// A meal can vote at most once per concept, even for multiple menu variants.
export function summarize(meals: Meals, index: EvidenceIndex, now: Date) {
  const prevalence = new Map<string, number>();
  for (const evidence of index.values()) for (const key of evidence.keys()) prevalence.set(key, (prevalence.get(key) ?? 0) + 1);
  const stats = new Map<string, Stats>();
  for (const meal of meals) {
    const strongest = new Map<string, number>();
    for (const id of meal.dishes) for (const [tag, strength] of index.get(id) ?? []) {
      if (strength < .4) continue;
      if (!stats.has(tag)) stats.set(tag, { count: 0, score: 0, dishes: new Set(), direct: false });
      const stat = stats.get(tag)!;
      stat.dishes.add(id);
      stat.direct ||= strength >= .9;
      strongest.set(tag, Math.max(strength, strongest.get(tag) ?? 0));
    }
    const age = (now.getTime() - meal.time) / DAY;
    for (const [tag, strength] of strongest) {
      const stat = stats.get(tag)!;
      stat.count++;
      const ubiquity = (prevalence.get(tag) ?? 0) / Math.max(index.size, 1);
      stat.score += strength * .5 ** (age / HISTORY_HALF_LIFE_DAYS) * (1 - .5 * ubiquity);
    }
  }
  return stats;
}

export function candidates(stats: Map<string, Stats>) {
  return [...stats].filter(([tag, stat]) => !presets.has(tag) && stat.count >= 3 && stat.dishes.size >= 2 && stat.direct
    && stat.score >= 1 && tag.length <= 16 && !['其他', '默认', '未知', '不限', '套餐'].includes(tag))
    .sort(([a, x], [b, y]) => y.score - x.score || a.localeCompare(b)).slice(0, 12).map(([name, stat]) => ({ name, count: stat.count, distinct: stat.dishes.size }));
}

// Open-ended learned concepts are published by the background worker only. Existing
// sliders use the same local evidence even on a fresh database with no worker yet.
export function resolveDiet(catalog: readonly CatalogEntry[], manual: Readonly<Record<string, number>>,
  meals: Meals, now: Date, published: readonly string[] = [], archived: readonly CatalogEntry[] = []): DietProfile {
  const labels = new Map<string, string>();
  for (const tag of [...TASTE_PRESETS, ...Object.keys(manual)]) labels.set(concept(tag), tag);
  const configured = new Set(labels.keys());
  const index = evidenceIndex(catalog, configured);
  // Historical dishes still inform weights and sources, never today's matches or ranking index.
  const mealEvidence = archived.length ? new Map([...index, ...evidenceIndex(archived, configured)]) : index;
  const stats = summarize(meals, mealEvidence, now);
  const suggestions = candidates(stats).map(item => item.name).filter(tag => published.includes(tag) && !labels.has(tag)).slice(0, 3);
  for (const tag of suggestions) labels.set(tag, tag);
  const names = new Map(catalog.map(({ dish }) => [dish.id, dish.name]));
  for (const { dish } of archived) names.set(dish.id, dish.name);
  const deltas = new Map<string, number>();
  const sources = new Map<string, string[]>();
  const hits = new Set<string>();
  for (const [key, tag] of labels) {
    const stat = stats.get(key);
    if (!stat) continue;
    const delta = Math.min(HISTORY_DELTA_MAX, Math.round(stat.score * HISTORY_DELTA_MAX / 3));
    if (delta <= 0) continue;
    deltas.set(tag, delta);
    sources.set(tag, [...new Set([...stat.dishes].map(id => names.get(id)!))].slice(0, 3));
    for (const meal of meals) if (meal.dishes.some(id => stat.dishes.has(id))) hits.add(meal.id);
  }
  const derived = buildDerivedTastePreferences(manual, hits.size, Object.fromEntries(deltas));
  derived.sources = Object.fromEntries(sources);
  derived.suggestions = suggestions;
  const matched = new Set([...index.values()].flatMap(features => [...features.keys()]));
  derived.unmatched = Object.keys(manual).filter(tag => !presets.has(tag) && !matched.has(concept(tag)));
  const weights = Object.fromEntries([...labels].filter(([key]) => matched.has(key)).map(([key, tag]) => [key, derived.effectiveWeights[tag]!]));
  return { derived, index, weights };
}

const snapshotSchema = z.object({ concepts: z.array(z.string().min(1).max(16)).max(12) }).strict();

export async function loadDiet(tx: Prisma.TransactionClient, catalog: readonly CatalogEntry[], userId: string, now: Date,
  manual: Readonly<Record<string, number>>, history: readonly RecommendationHistoryRecord[]) {
  const { meals, archived } = await loadMealContext(tx, catalog, history, now, userId);
  let published: string[] = [];
  if (meals.length >= 3) {
    const row = await tx.dietSnapshot.findUnique({ where: { userId } });
    if (row) {
      // Re-check every suggestion against live eligible meals, including after menu replacement.
      try { published = snapshotSchema.parse(JSON.parse(row.summaryJson)).concepts; } catch { /* Ignore an invalid snapshot. */ }
    }
  }
  return resolveDiet(catalog, manual, meals, now, published, archived);
}

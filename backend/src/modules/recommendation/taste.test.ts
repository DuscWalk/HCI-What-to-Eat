import { blend, occasions, resolveDiet } from '../semantics/profile.js';
import { describe, expect, test } from 'vitest';
import { fixtureId, makeContext, makeEntry, makeHistory, RECOMMENDATION_NOW as now } from '../../testing/recommendation.js';
import { computeDishRecommendations, recommend } from './recommendation.core.js';
import {
  buildDerivedTastePreferences, containsPositiveTerm, createTasteScorer,
  HISTORY_DELTA_MAX, recentCooldownPenalty, type TasteMapping,
} from './taste.js';

const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

function learned(records: ReturnType<typeof makeHistory>[], tags: Map<string, readonly string[] | null>) {
  const catalog = [...tags].map(([id, list]) => {
    const entry = makeEntry(1, 101);
    entry.dish.id = id;
    entry.dish.tasteTags = list ? [...list] : null;
    return entry;
  });
  const current = records.map(row => ({ ...row, shopId: fixtureId(1) }));
  const meals = occasions(catalog, current, now, records[0]!.userId);
  return resolveDiet(catalog, {}, meals, now).derived;
}

describe('history taste deltas and derived preferences', () => {
  const tags = new Map<string, readonly string[] | null>([
    [fixtureId(101), ['香辣']],
    [fixtureId(102), ['清淡']],
    [fixtureId(103), ['家常']],
    [fixtureId(104), ['酸辣']],
    [fixtureId(105), ['甜口']],
    [fixtureId(106), null],
  ]);

  test('ignores candidate-not-selected, deleted, disabled and untagged records', () => {
    const records = [
      makeHistory({ id: fixtureId(8001), kind: 'CANDIDATE_NOT_SELECTED', source: 'USER_ACTION', dishId: fixtureId(101) }),
      makeHistory({ id: fixtureId(8002), kind: 'SELECTED', source: 'USER_ACTION', dishId: fixtureId(101), deletedAt: now }),
      makeHistory({ id: fixtureId(8003), kind: 'SELECTED', source: 'USER_ACTION', dishId: fixtureId(101), useForRecommendation: false }),
      makeHistory({ id: fixtureId(8004), kind: 'SELECTED', source: 'USER_ACTION', dishId: fixtureId(106) }),
    ];
    expect(learned(records, tags)).toMatchObject({ historyRecordCount: 0, historyDeltas: {} });
  });

  test('ramps confidence gently on the first record and caps deltas at ±HISTORY_DELTA_MAX', () => {
    const one = learned([
      makeHistory({ id: fixtureId(8001), kind: 'SELECTED', source: 'USER_ACTION', dishId: fixtureId(101) }),
    ], tags);
    expect(one.historyRecordCount).toBe(1);
    expect(one.historyDeltas.香辣).toBeGreaterThan(0);
    expect(one.historyDeltas.香辣).toBeLessThan(HISTORY_DELTA_MAX);

    const many = learned([1, 2, 3, 4].map((n) =>
      makeHistory({ id: fixtureId(8000 + n), kind: 'SELECTED', source: 'USER_ACTION', dishId: fixtureId(101) })), tags);
    expect(many.historyRecordCount).toBe(4);
    expect(many.historyDeltas.香辣).toBe(HISTORY_DELTA_MAX);
    expect(many.historyDeltas.清淡).toBeUndefined(); // Not ordered is not a dislike.

    const balanced = learned([101, 102, 103, 104, 105].map((d, i) =>
      makeHistory({ id: fixtureId(8100 + i), kind: 'SELECTED', source: 'USER_ACTION', dishId: fixtureId(d) })), tags);
    expect(balanced.historyRecordCount).toBe(5);
    expect(new Set(Object.values(balanced.historyDeltas)).size).toBe(1);
  });

  test('clamps effectiveWeights to 0..100 without dropping custom tastes', () => {
    const derived = buildDerivedTastePreferences({ 香辣: 95, 清淡: 2, 麻辣: 80 }, 3, { 香辣: 15, 清淡: -6 });
    expect(derived.effectiveWeights.香辣).toBe(97);
    expect(derived.effectiveWeights.清淡).toBe(2);
    expect([0, 20, 40, 50, 60, 80, 100].map(m => blend(m, 15))).toEqual([0, 26, 52, 65, 72, 86, 100]);
    expect(derived.effectiveWeights.麻辣).toBe(80);
    expect(derived.effectiveWeights.家常).toBe(50);
  });
});

describe('taste scorer with mappings, fallback and dynamic boosts', () => {
  test('uses injected TasteMapping presets and keywords, plus substring fallback for unmapped custom tags', () => {
    const mappings = new Map<string, TasteMapping>([
      ['解腻', { tag: '解腻', mappedPresets: { 清淡: 0.8 }, keywords: ['柠檬', '凉拌'], source: 'LLM' }],
    ]);
    const score = createTasteScorer({ manualWeights: { 解腻: 100, 番茄: 100 }, mappings });
    expect(score({ tasteTags: ['清淡'], name: '白粥' })).toBeCloseTo(0.8);
    expect(score({ tasteTags: ['家常'], name: '凉拌黄瓜' })).toBeCloseTo(0.6);
    expect(score({ tasteTags: ['家常'], name: '番茄炒蛋' })).toBeCloseTo(0.5);
    expect(score({ tasteTags: ['香辣'], name: '水煮肉片' })).toBe(0);
  });

  test('clamps L2 dynamicBoosts within safety bounds', () => {
    const score = createTasteScorer({ dynamicBoosts: { 清淡: 999 } });
    expect(score({ tasteTags: ['清淡'] })).toBeCloseTo(0.6);
  });

  test('averages multiple matched tags to avoid score inflation', () => {
    const score = createTasteScorer({ manualWeights: { 香辣: 100, 家常: 100, 清淡: 100, 酸辣: 100 } });
    expect(score({ tasteTags: ['香辣'] })).toBeCloseTo(1);
    expect(score({ tasteTags: ['香辣', '家常', '清淡', '酸辣'] })).toBeCloseTo(1);
  });

  test('skips negated terms in text fallback while allowing explicit negated queries', () => {
    expect(containsPositiveTerm('不辣鸡腿堡', '辣')).toBe(false);
    expect(containsPositiveTerm('无糖拿铁', '糖')).toBe(false);
    expect(containsPositiveTerm('不辣但香辣烤翅', '辣')).toBe(true);
    expect(containsPositiveTerm('不辣鸡腿堡', '不辣')).toBe(true);
    const score = createTasteScorer({ manualWeights: { 麻辣: 100, 辣: 100 } });
    expect(score({ tasteTags: ['家常'], name: '不辣鸡腿堡' })).toBe(0);
    expect(score({ tasteTags: ['家常'], name: '麻辣鸡腿堡' })).toBeCloseTo(0.5);
  });
});

describe('time decay, cooldown, weighted ranking and shop diversification', () => {
  test('decays older history records by a 30-day half-life', () => {
    const tags = new Map<string, readonly string[] | null>([
      [fixtureId(101), ['香辣']],
      [fixtureId(102), ['清淡']],
    ]);
    // 1 条今天的清淡（权重 1.0）vs 1 条 60 天前的香辣（权重 0.25）→ 清淡应高于香辣。
    const records = [
      makeHistory({ id: fixtureId(8201), kind: 'SELECTED', source: 'USER_ACTION', dishId: fixtureId(102), occurredAt: now }),
      makeHistory({ id: fixtureId(8202), kind: 'SELECTED', source: 'USER_ACTION', dishId: fixtureId(101), occurredAt: daysAgo(60) }),
    ];
    const { historyDeltas } = learned(records, tags);
    expect(historyDeltas.清淡 ?? 0).toBeGreaterThan(historyDeltas.香辣 ?? 0);
  });

  test('applies stronger cooldown to recently eaten dishes than same-shop alternatives, and clears after 3 days', () => {
    const records = [makeHistory({ id: fixtureId(8205), kind: 'SELECTED', source: 'USER_ACTION',
      shopId: fixtureId(1), dishId: fixtureId(101), occurredAt: daysAgo(0) })];
    expect(recentCooldownPenalty(records, fixtureId(1), fixtureId(101), now)).toBeCloseTo(0.25);
    expect(recentCooldownPenalty(records, fixtureId(1), fixtureId(102), now)).toBeCloseTo(0.10);
    expect(recentCooldownPenalty(records, fixtureId(2), fixtureId(201), now)).toBe(0);
    const old = [makeHistory({ id: fixtureId(8206), kind: 'SELECTED', source: 'USER_ACTION',
      shopId: fixtureId(1), dishId: fixtureId(101), occurredAt: daysAgo(3) })];
    expect(recentCooldownPenalty(old, fixtureId(1), fixtureId(101), now)).toBe(0);
  });

  test('uses SELECTED history deltas to nudge ranking once past cooldown', () => {
    const mild = makeEntry(1, 101); mild.dish.tasteTags = ['清淡'];
    const spicy = makeEntry(2, 102); spicy.dish.tasteTags = ['香辣'];
    const records = [makeHistory({ id: fixtureId(8201), kind: 'SELECTED', source: 'USER_ACTION',
      shopId: fixtureId(2), dishId: fixtureId(102), occurredAt: daysAgo(5) })];
    const context = makeContext({ consents: { taste: false, history: true, healthGoal: false }, records });
    const result = recommend({ catalog: [mild, spicy], conditions: {}, context, requestedShopCount: 2, now });
    expect(result.items.map((item) => item.shop.id)).toEqual([fixtureId(2), fixtureId(1)]);
  });

  test('does not let a familiar shop with disliked taste override a neutral new shop', () => {
    const familiarSpicy = makeEntry(1, 101); familiarSpicy.dish.tasteTags = ['香辣'];
    const newNeutral = makeEntry(2, 201); newNeutral.dish.tasteTags = ['清淡'];
    const records = [1, 2].map((n) => makeHistory({ id: fixtureId(8300 + n), kind: 'SELECTED', source: 'USER_ACTION',
      shopId: fixtureId(1), dishId: fixtureId(101), occurredAt: daysAgo(10 + n) }));
    const context = makeContext({ consents: { taste: true, history: true, healthGoal: false },
      authorizedPreferences: { tasteWeights: { 香辣: 0 } }, records });
    const result = recommend({ catalog: [familiarSpicy, newNeutral], conditions: {}, context, requestedShopCount: 2, now });
    expect(result.items.map((item) => item.shop.id)).toEqual([fixtureId(2), fixtureId(1)]);
  });

  test('diversifies dish recommendations by shop in deterministic round-robin order', () => {
    const s1a = makeEntry(1, 101), s1b = makeEntry(1, 102), s2a = makeEntry(2, 201), s3a = makeEntry(3, 301);
    s1a.shop.platformListings[0]!.salesCount = 500;
    s1b.shop.platformListings[0]!.salesCount = 500;
    s2a.shop.platformListings[0]!.salesCount = 200;
    s3a.shop.platformListings[0]!.salesCount = 100;
    const batch1 = computeDishRecommendations({ catalog: [s1a, s1b, s2a, s3a], conditions: {}, context: makeContext(), now }, 0, [], 3);
    const batch2 = computeDishRecommendations({ catalog: [s1a, s1b, s2a, s3a], conditions: {}, context: makeContext(), now }, 3, [], 3);
    expect(batch1.data.items.map((item) => item.dish.shopId)).toEqual([fixtureId(1), fixtureId(2), fixtureId(3)]);
    expect(batch2.data.items.map((item) => item.dish.id)).toEqual([fixtureId(102)]);
  });

  test('retains long-term taste preference as secondary tie-breaker after explicit taste filtering', () => {
    const homeSpicy = makeEntry(1, 101); homeSpicy.dish.tasteTags = ['家常', '香辣'];
    const homePlain = makeEntry(2, 102); homePlain.dish.tasteTags = ['家常'];
    const context = makeContext({ consents: { taste: true, history: false, healthGoal: false }, authorizedPreferences: { tasteWeights: { 香辣: 0 } } });
    const result = computeDishRecommendations({ catalog: [homeSpicy, homePlain], conditions: { tasteTags: ['家常'] }, context, now }, 0, ['家常'], 3);
    expect(result.data.items.map((item) => item.dish.id)).toEqual([fixtureId(102), fixtureId(101)]);
  });
});

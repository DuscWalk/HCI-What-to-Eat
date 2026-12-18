import { describe, expect, test } from 'vitest';
import { fixtureId, makeContext, makeEntry, makeHistory, RECOMMENDATION_NOW as now } from '../../testing/recommendation.js';
import { computeDishRecommendations, recommend } from './recommendation.core.js';
import {
  buildDerivedTastePreferences, computeHistoryTasteDeltas, createTasteScorer, HISTORY_DELTA_MAX, type TasteMapping,
} from './taste.js';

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
    expect(computeHistoryTasteDeltas(records, tags)).toEqual({ historyRecordCount: 0, historyDeltas: {} });
  });

  test('ramps confidence gently on the first record and caps deltas at ±HISTORY_DELTA_MAX', () => {
    const one = computeHistoryTasteDeltas([
      makeHistory({ id: fixtureId(8001), kind: 'SELECTED', source: 'USER_ACTION', dishId: fixtureId(101) }),
    ], tags);
    expect(one.historyRecordCount).toBe(1);
    expect(one.historyDeltas.香辣).toBeGreaterThan(0);
    expect(one.historyDeltas.香辣).toBeLessThan(HISTORY_DELTA_MAX);

    const many = computeHistoryTasteDeltas([1, 2, 3, 4].map((n) =>
      makeHistory({ id: fixtureId(8000 + n), kind: 'SELECTED', source: 'USER_ACTION', dishId: fixtureId(101) })), tags);
    expect(many.historyRecordCount).toBe(4);
    expect(many.historyDeltas.香辣).toBe(HISTORY_DELTA_MAX);
    expect(many.historyDeltas.清淡).toBe(-6);

    const balanced = computeHistoryTasteDeltas([101, 102, 103, 104, 105].map((d, i) =>
      makeHistory({ id: fixtureId(8100 + i), kind: 'SELECTED', source: 'USER_ACTION', dishId: fixtureId(d) })), tags);
    expect(balanced.historyRecordCount).toBe(5);
    expect(balanced.historyDeltas).toEqual({});
  });

  test('clamps effectiveWeights to 0..100 without dropping custom tastes', () => {
    const derived = buildDerivedTastePreferences({ 香辣: 95, 清淡: 2, 麻辣: 80 }, 3, { 香辣: 15, 清淡: -6 });
    expect(derived.effectiveWeights.香辣).toBe(100);
    expect(derived.effectiveWeights.清淡).toBe(0);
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
});

describe('recommendation integration with history deltas and explicit taste tie-breaking', () => {
  test('uses SELECTED history deltas to nudge ranking when history consent is enabled', () => {
    const mild = makeEntry(1, 101); mild.dish.tasteTags = ['清淡'];
    const spicy = makeEntry(2, 102); spicy.dish.tasteTags = ['香辣'];
    const records = [makeHistory({ id: fixtureId(8201), kind: 'SELECTED', source: 'USER_ACTION', shopId: fixtureId(2), dishId: fixtureId(102) })];
    const context = makeContext({ consents: { taste: false, history: true, healthGoal: false }, records });
    const result = recommend({ catalog: [mild, spicy], conditions: {}, context, requestedShopCount: 2, now });
    expect(result.items.map((item) => item.shop.id)).toEqual([fixtureId(2), fixtureId(1)]);
  });

  test('retains long-term taste preference as secondary tie-breaker after explicit taste filtering', () => {
    const homeSpicy = makeEntry(1, 101); homeSpicy.dish.tasteTags = ['家常', '香辣'];
    const homePlain = makeEntry(2, 102); homePlain.dish.tasteTags = ['家常'];
    const context = makeContext({ consents: { taste: true, history: false, healthGoal: false }, authorizedPreferences: { tasteWeights: { 香辣: 0 } } });
    const result = computeDishRecommendations({ catalog: [homeSpicy, homePlain], conditions: { tasteTags: ['家常'] }, context, now }, 0, ['家常'], 3);
    expect(result.data.items.map((item) => item.dish.id)).toEqual([fixtureId(102), fixtureId(101)]);
  });
});

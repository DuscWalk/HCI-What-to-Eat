import { describe, expect, it } from 'vitest';
import { fixtureId, makeContext, makeEntry, makeHistory, RECOMMENDATION_NOW as now } from '../../testing/recommendation.js';
import { computeDishRecommendations } from '../recommendation/recommendation.core.js';
import { evidenceFor, fingerprint, publishedFeatures, type Feature } from './evidence.js';
import { candidates, evidenceIndex, occasions, resolveDiet, summarize } from './profile.js';

const menu = ['无芝士披萨', '双倍芝士堡', '奶酪海鲜焗饭', '玛格丽特披萨', '日式拉面'].map((name, i) => {
  const entry = makeEntry(1, 101 + i);
  entry.dish.name = name;
  entry.dish.tasteTags = ['家常'];
  if (i === 3) entry.semanticFeatures = [{ name: '芝士', evidence: 'related', quote: '玛格丽特披萨' }];
  return entry;
});
const userId = makeContext().userId;
const orders = [102, 103, 102].map((n, i) => makeHistory({ id: fixtureId(510 + i), dishId: fixtureId(n) }));
const meals = occasions(menu, orders, now, userId);
const index = evidenceIndex(menu, new Set());

describe('diet evidence and personalization', () => {
  it('combines tags, menu text, aliases and weaker inference without overriding exclusions', () => {
    const inferred: Feature[] = [{ name: '芝士', evidence: 'related', quote: '披萨' }];
    for (const name of ['无芝士披萨', '不含奶酪披萨', '不要起司披萨']) {
      expect(evidenceFor({ name, tasteTags: ['家常'] }, new Set(['芝士']), inferred).has('芝士')).toBe(false);
    }
    expect(index.get(fixtureId(103))).toMatchObject(new Map([['家常', 1], ['芝士', 1], ['海鲜', 1]]));
    expect(index.get(fixtureId(104))?.get('芝士')).toBe(.45);
    const dish = { name: '例汤', tasteTags: ['清淡'], description: '加入松露' };
    expect(evidenceFor(dish, new Set(['松露'])).get('松露')).toBe(1);
    const row = { dishId: '1', version: 'v1', fingerprint: fingerprint(dish), featuresJson: JSON.stringify(inferred), updatedAt: now };
    expect(publishedFeatures(dish, row)).toEqual(inferred);
    expect(publishedFeatures({ ...dish, name: '不同菜品' }, row)).toEqual([]);
    expect(publishedFeatures(dish, { ...row, featuresJson: 'bad' })).toEqual([]);
  });

  it('respects a non-spicy variant even when the family name and features mention heat', () => {
    const configured = new Set(['麻辣', '辣', '麻辣烫', '不辣']);
    const features: Feature[] = [{ name: '麻辣', evidence: 'explicit', quote: '麻辣烫' }];
    const read = (name: string, description = '') => evidenceFor({ name, description, tasteTags: ['香辣'] }, configured, features);
    const mild = read('骨汤麻辣烫（不辣）');
    expect(mild.has('麻辣')).toBe(false);
    expect(mild.has('香辣')).toBe(false);
    expect(mild.has('辣')).toBe(false);
    expect(mild.get('不辣')).toBe(1);
    expect(mild.get('麻辣烫')).toBe(1);
    expect(read('麻辣烫', '辣度：不辣').has('麻辣')).toBe(false);
    for (const suffix of ['不免辣', '可选不辣', '微辣/不辣', '不辣/微辣', '微辣']) {
      expect(read(`麻辣烫（${suffix}）`).get('麻辣')).toBe(1);
    }
  });

  it('counts meals, not dishes or duplicate rows, and excludes other users, invalid dates and reused IDs', () => {
    const meal = makeHistory({ dishIds: [fixtureId(102), fixtureId(103)] });
    const rows = [meal, meal, makeHistory({ id: '2', userId: 'other', dishId: fixtureId(102) }),
      makeHistory({ id: '3', occurredAt: new Date(now.getTime() + 1), dishId: fixtureId(102) }),
      makeHistory({ id: '4', dishId: fixtureId(102), dishNames: ['曾用名'] })];
    const valid = occasions(menu, rows, now, userId);
    expect(valid).toHaveLength(1);
    const stats = summarize(valid, index, now);
    expect(stats.get('芝士')?.count).toBe(1);
    expect(candidates(stats)).toEqual([]);
    expect(candidates(summarize(meals, index, now)).map(x => x.name)).toEqual(['芝士']);
  });

  it('does not silently create sliders, offers only supported suggestions, and respects aliases and extremes', () => {
    const initial = resolveDiet(menu, {}, meals, now);
    expect(initial.derived.historyDeltas.芝士).toBeUndefined();
    const learned = resolveDiet(menu, {}, meals, now, ['芝士', '海鲜', '捏造']);
    expect(learned.derived.suggestions).toEqual(['芝士']);
    expect(learned.weights.芝士).toBeGreaterThan(50);
    expect(learned.derived.sources?.芝士).toEqual(expect.arrayContaining(['双倍芝士堡', '奶酪海鲜焗饭']));
    const configured = resolveDiet(menu, { 奶酪: 0, 松露: 99 }, meals, now, ['芝士']);
    expect(configured.weights.芝士).toBe(0);
    expect(configured.derived.suggestions).toEqual([]);
    expect(configured.derived.unmatched).toEqual(['松露']);
    expect(configured.weights.松露).toBeUndefined();
  });

  it('orders explicit > inferred > unknown, never overrides hard filters and ignores unauthorised settings', () => {
    function rank(taste: boolean, history: boolean, budget?: number) {
      const context = makeContext({ consents: { taste, history, healthGoal: false }, records: orders,
        authorizedPreferences: { tasteWeights: { 芝士: 100 } } });
      return computeDishRecommendations({ catalog: menu, context, conditions: { maxPriceCents: budget }, now }, 0, [], 5)
        .data.items.map(item => item.dish.id);
    }
    expect(rank(true, false)).toEqual([102, 103, 104, 101, 105].map(fixtureId));
    expect(rank(false, false)).toEqual([101, 102, 103, 104, 105].map(fixtureId));
    expect(rank(true, true, 900)).toEqual([]);
  });
});

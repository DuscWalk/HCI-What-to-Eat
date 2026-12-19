import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { DishSemantic } from '@prisma/client';
import { TASTE_PRESETS } from '../profile/profile.schemas.js';

export type DishFacts = {
  name: string; category?: string | null; shopCategory?: string | null;
  tasteTags: readonly string[] | null; description?: string | null;
};
export type EvidenceIndex = ReadonlyMap<string, ReadonlyMap<string, number>>;
export const featureSchema = z.object({
  name: z.string().trim().min(1).max(16).regex(/^[\p{L}\p{N}· -]+$/u),
  evidence: z.enum(['explicit', 'related', 'excluded']),
  quote: z.string().min(1).max(80),
}).strict();
export const featuresSchema = z.array(featureSchema).max(16);
export type Feature = z.infer<typeof featureSchema>;
export const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
export function menuFields(dish: DishFacts) {
  return { name: dish.name, category: dish.category ?? '', shopCategory: dish.shopCategory ?? '',
    description: dish.description ?? '', tags: [...(dish.tasteTags ?? [])].sort() };
}
export const fingerprint = (dish: DishFacts) => digest(menuFields(dish));
export function publishedFeatures(dish: DishFacts, row: DishSemantic | null): Feature[] {
  if (!row || row.fingerprint !== fingerprint(dish)) return [];
  try { return featuresSchema.parse(JSON.parse(row.featuresJson)); } catch { return []; }
}

export const normalizeTasteTag = (tag: string) => tag.normalize('NFKC').trim().toLowerCase();
const aliases: ReadonlyMap<string, string> = new Map([
  ['马苏里拉奶酪', '芝士'], ['马苏里拉', '芝士'], ['奶酪', '芝士'], ['起司', '芝士'], ['cheese', '芝士'], ['海味', '海鲜'], ['海產', '海鲜'], ['海产', '海鲜'],
  ['蒜蓉', '蒜香'], ['蒜泥', '蒜香'], ['西红柿', '番茄'], ['馬鈴薯', '土豆'], ['马铃薯', '土豆'],
]);
export function concept(tag: string) {
  const key = normalizeTasteTag(tag);
  return aliases.get(key) ?? key;
}
const negative = /(?:不含|不加|不放|没有|去掉|不要|不|无|免|少|非|去)\s*$/u;
export function containsPositiveTerm(text: string, term: string) {
  if (!term) return false;
  for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + 1)) {
    if (!negative.test(text.slice(0, at))) return true;
  }
  return false;
}
// This small offline vocabulary is a fallback, not a list of allowed preferences.
const ingredientTerms: [string, RegExp][] = [
  ['芝士', /芝士|奶酪|起司|cheese/giu], ['海鲜', /海鲜|海产|虾仁|大虾|虾滑|花甲|蛤蜊|三文鱼|鱿鱼|海虾|扇贝|生蚝|蟹肉|鳕鱼/gu],
  ['蒜香', /蒜香|蒜蓉|蒜泥/gu], ['牛肉', /牛肉|牛腩|牛排|牛柳|肥牛/gu], ['鸡肉', /鸡肉|鸡丁|鸡排|鸡腿|鸡翅|鸡胸/gu],
  ['土豆', /土豆|马铃薯/gu], ['番茄', /番茄|西红柿/gu], ['菌菇', /蘑菇|菌菇|香菇|金针菇|杏鲍菇/gu],
  ['酥脆', /酥脆|脆皮|香酥/gu], ['清蒸', /清蒸/gu], ['烧烤', /烧烤|炭烤|烤串/gu], ['面食', /拌面|汤面|拉面|意面|意大利面|炒面|面条|米线|刀削面/gu],
];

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

// A standalone heat label describes this variant, not the dish family (e.g.
// 麻辣烫（不辣）). Don't treat 可选不辣、微辣/不辣 or 不免辣 as that label.
const mildVariant = /(?:^|[\s(【\[,;:])(?:不辣|免辣|无辣|不加辣)(?:版|款|口味)?(?=$|[\s)】\],;。!])/u;
const spicyFlavors = ['辣', '辣味', '麻辣', '香辣', '酸辣', '鲜辣', '微辣', '中辣', '重辣', '特辣', '超辣', '爆辣', '偏辣'];

// One strongest signal per concept. Explicit exclusions in the menu beat model guesses.
export function evidenceFor(dish: DishFacts, configured: ReadonlySet<string>, model: readonly Feature[] = []) {
  const evidence = new Map<string, number>();
  const excluded = new Set<string>();
  const detail = normalizeTasteTag(`${dish.name} ${dish.description ?? ''}`);
  const add = (key: string, strength: number) => recordEvidence(evidence, concept(key), strength);
  for (const raw of dish.tasteTags ?? []) {
    const tag = raw.trim();
    if (!tag) continue;
    add(tag, 1);
    if (!configured.has(tag) && Object.hasOwn(TASTE_TAG_EXPANSIONS, tag)) {
      for (const [preset, strength] of TASTE_TAG_EXPANSIONS[tag]!) add(preset, strength);
    }
  }
  for (const [label, regex] of ingredientTerms) {
    for (const match of detail.matchAll(regex)) {
      if (negative.test(detail.slice(0, match.index))) excluded.add(label);
      else add(label, 1);
    }
  }
  // Fallback inference from cuisine is deliberately weak: never treat a shop name as an ingredient.
  if (!dish.tasteTags?.length) {
    const text = `${detail} ${dish.category ?? ''}`;
    for (const [preset, pattern] of DISH_TEXT_TASTES) {
      const term = pattern.exec(text)?.[0];
      if (term && containsPositiveTerm(text, term)) add(preset, .55);
    }
    for (const [preset, pattern] of SHOP_CATEGORY_TASTES) {
      if (dish.shopCategory && pattern.test(dish.shopCategory)) add(preset, .30);
    }
  }
  for (const feature of model) {
    if (feature.evidence === 'excluded') excluded.add(concept(feature.name));
    else {
      const strength = feature.evidence === 'explicit' ? 1 : .45;
      add(feature.name, strength);
      // A cloud feature may be more specific than a manually entered preference.
      // Keep a broader inferred association weak even if the specific one was explicit.
      for (const [label, regex] of ingredientTerms) {
        if (normalizeTasteTag(feature.name).match(regex)) add(label, Math.min(strength, .75));
      }
    }
  }
  // Custom names are not restricted to the preset dictionary, even on tagged dishes.
  const category = normalizeTasteTag(dish.category ?? '');
  for (const tag of new Set([...configured, ...evidence.keys()])) {
    const normalized = normalizeTasteTag(tag);
    if (!normalized) continue;
    if (detail.includes(normalized) && !containsPositiveTerm(detail, normalized)) excluded.add(concept(tag));
    else if (containsPositiveTerm(detail, normalized)) add(tag, 1);
    else if (!TASTE_PRESETS.some(p => p === tag) && containsPositiveTerm(category, normalized)) add(tag, .5);
  }
  if (mildVariant.test(detail)) {
    for (const tag of spicyFlavors) excluded.add(tag);
  }
  for (const tag of excluded) evidence.delete(tag);
  return evidence;
}

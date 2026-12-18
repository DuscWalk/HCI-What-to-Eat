import { resolveDishOffers, type CatalogEntry } from '../catalog/index.js';
import { compareText } from '../catalog/offers.js';
import type { Conditions } from './recommendation.schemas.js';
import { DEFAULT_RECOMMENDATION_POLICY, validatePolicy } from './recommendation.policy.js';
import type {
  RecommendInput, RecommendationCategory, RecommendationComputation, RecommendationContext,
  RecommendationDTO, RecommendationDish, RecommendationHistoryRecord,
} from './recommendation.types.js';
import { qualityScore } from './quality.js';
import { computeHistoryTasteDeltas, createTasteScorer, recentCooldownPenalty } from './taste.js';
export { qualityScore } from './quality.js';

/** 综合排序权重：口味优先（0.50），熟店（0.25）与质量（0.25）均衡。 */
const RANK_WEIGHTS = { taste: 0.5, familiar: 0.25, quality: 0.25 } as const;

function usableHistory(context: RecommendationContext, now: Date): RecommendationHistoryRecord[] {
  // The disabled branch does not inspect context.records at all.
  if (!context.consents.history) return [];
  const seen = new Set<string>();
  return (context.records ?? []).filter((record) => {
    if (record.userId !== context.userId || record.deletedAt !== null || !record.useForRecommendation
      || record.occurredAt > now || seen.has(record.id)) return false;
    seen.add(record.id);
    return true;
  });
}

function passesLogicalConditions(entry: CatalogEntry, conditions: Conditions): boolean {
  const { dish, shop } = entry;
  if (conditions.maxDistanceMeters !== undefined
    && (shop.distanceMeters === null || shop.distanceMeters > conditions.maxDistanceMeters)) return false;
  if (conditions.portion !== undefined && dish.portion !== conditions.portion) return false;
  if (conditions.avoidTags?.length) {
    if (dish.allergenTags === null || dish.allergenTags.some((tag) => conditions.avoidTags!.includes(tag))) return false;
  }
  return true;
}

type Candidate = {
  entry: CatalogEntry; value: RecommendationDish; requestedMatches: number; tasteScore: number;
  familiarScore: number; cooldown: number; reliable: boolean; compositeScore: number;
  canTryNewDish: boolean; isNewShop: boolean; quality: number | null;
};
function compareCandidates(a: Candidate, b: Candidate): number {
  return b.requestedMatches - a.requestedMatches
    || b.compositeScore - a.compositeScore
    || compareText(a.entry.shop.id, b.entry.shop.id) || compareText(a.entry.dish.id, b.entry.dish.id);
}

/** 确定性按店轮询打散：先取各店第 1 名，再取第 2 名……避免“帮我选”连续出现同一家店。 */
function diversifyByShop(candidates: readonly Candidate[]): Candidate[] {
  const buckets = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const id = candidate.entry.shop.id;
    const list = buckets.get(id);
    if (list) list.push(candidate);
    else buckets.set(id, [candidate]);
  }
  const groups = [...buckets.values()];
  const result: Candidate[] = [];
  for (let round = 0; result.length < candidates.length; round += 1) {
    for (const group of groups) {
      if (round < group.length) result.push(group[round]!);
    }
  }
  return result;
}

/** Pure algorithm. Diagnostics are returned as data, not emitted as side effects. */
function collectCandidates(input: Omit<RecommendInput, 'requestedShopCount'>) {
  const { catalog, conditions, context, now } = input;
  const policy = input.policy ?? DEFAULT_RECOMMENDATION_POLICY;
  validatePolicy(policy);
  if (!Number.isFinite(now.getTime())) throw new RangeError('Invalid recommendation input.');
  if (context.consents.history && context.records === undefined) throw new Error('Authorized history was not loaded.');
  const diagnostics: RecommendationComputation['diagnostics'] = [];
  const history = usableHistory(context, now);
  const dishTagsById = history.length
    ? new Map(catalog.map((entry) => [entry.dish.id, entry.dish.tasteTags]))
    : new Map<string, readonly string[] | null>();
  const { historyDeltas } = history.length
    ? computeHistoryTasteDeltas(history, dishTagsById, now)
    : { historyDeltas: {} };
  // 严格遵守授权：未开启口味授权时不读取 authorizedPreferences。
  const longTermTaste = createTasteScorer({
    manualWeights: context.consents.taste ? context.authorizedPreferences.tasteWeights : undefined,
    historyDeltas: context.consents.history ? historyDeltas : undefined,
    mappings: input.tasteMappings,
    dynamicBoosts: input.dynamicTasteBoosts,
  });
  const requestedTastes = conditions.tasteTags;
  const candidates: Candidate[] = [];
  const seenDishes = new Set<string>();
  for (const entry of catalog) {
    if (seenDishes.has(entry.dish.id)) continue;
    seenDishes.add(entry.dish.id);
    if (entry.dish.shopId !== entry.shop.id) throw new Error('Catalog dish/shop relationship is inconsistent.');
    if (!passesLogicalConditions(entry, conditions)) continue;
    const resolved = resolveDishOffers({ dish: entry.dish, shopListings: entry.shop.platformListings,
      dishListings: entry.dishListings,
      offerConditions: {
        ...(conditions.maxPriceCents === undefined ? {} : { maxPriceCents: conditions.maxPriceCents }),
        ...(conditions.maxEtaMinutes === undefined ? {} : { maxEtaMinutes: conditions.maxEtaMinutes }),
      } });
    for (const offer of resolved.offers) {
      if (offer.priceStatus === 'INVALID') diagnostics.push({ offerId: offer.id, code: offer.priceIssueCode });
    }
    if (!resolved.matchingOfferIds.length) continue;
    const shopHistory = history.filter((record) => record.shopId === entry.shop.id);
    // 真实记录（已选定）与曾点过都计入熟店度，不再写死只认 MOCK_HISTORY。
    const ordered = shopHistory.filter((record) => record.kind === 'PREVIOUSLY_ORDERED' || record.kind === 'SELECTED');
    const reliable = ordered.length >= 2;
    const familiarScore = ordered.length >= 2 ? 1 : ordered.length === 1 ? 0.5 : 0;
    const cooldown = history.length ? recentCooldownPenalty(shopHistory, entry.shop.id, entry.dish.id, now) : 0;
    const dishesOf = (record: RecommendationHistoryRecord) => record.dishIds ?? (record.dishId ? [record.dishId] : []);
    const canTryNewDish = reliable && ordered.every((record) => dishesOf(record).length > 0)
      && !ordered.some((record) => dishesOf(record).includes(entry.dish.id));
    const dish = { ...entry.dish, shop: entry.shop, offers: resolved.offers,
      lowestComparableOfferId: resolved.lowestComparableOfferId };
    const subject = { tasteTags: entry.dish.tasteTags, name: entry.dish.name,
      category: entry.dish.category, shopCategory: entry.shop.category };
    const requestedMatches = requestedTastes === undefined
      ? 0
      : requestedTastes.filter((tag) => entry.dish.tasteTags?.includes(tag)).length;
    // 传入空数组 [] 时显式覆盖长期口味为 0；未传或传具体口味时均参与加权综合分。
    const tasteScore = requestedTastes !== undefined && requestedTastes.length === 0 ? 0 : longTermTaste(subject);
    candidates.push({ entry, value: { dish, matchingOfferIds: resolved.matchingOfferIds,
      lowestMatchingOfferId: resolved.lowestMatchingOfferId },
      requestedMatches, tasteScore, familiarScore, cooldown, reliable, compositeScore: 0,
      canTryNewDish, isNewShop: context.consents.history && context.records !== undefined && !shopHistory.length,
      quality: null });
  }

  // Normalize sales across eligible, matching platforms only. Never borrow metrics across platforms.
  const matchingListings = (candidate: Candidate) => {
    const shopListingIds = new Set(candidate.value.dish.offers
      .filter((offer) => candidate.value.matchingOfferIds.includes(offer.id)).map((offer) => offer.shopListingId));
    return candidate.entry.shop.platformListings.filter((listing) => shopListingIds.has(listing.id));
  };
  let maxSales = 0;
  for (const candidate of candidates) {
    for (const listing of matchingListings(candidate)) {
      if (listing.salesCount !== null && listing.ratingTenths !== null && listing.negativeReviewRatePermille !== null) {
        maxSales = Math.max(maxSales, listing.salesCount);
      }
    }
  }
  for (const candidate of candidates) {
    const scores = matchingListings(candidate).map((listing) => qualityScore(listing, maxSales, policy.qualityWeights))
      .filter((score): score is number => score !== null);
    candidate.quality = scores.length ? Math.max(...scores) : null;
    candidate.compositeScore = RANK_WEIGHTS.taste * candidate.tasteScore
      + RANK_WEIGHTS.familiar * candidate.familiarScore
      + RANK_WEIGHTS.quality * (candidate.quality ?? 0)
      - candidate.cooldown;
  }
  candidates.sort(compareCandidates);
  return { candidates, diagnostics };
}

export function computeRecommendation(input: RecommendInput): RecommendationComputation {
  const { requestedShopCount } = input;
  if (!Number.isInteger(requestedShopCount) || requestedShopCount < 1 || requestedShopCount > 5) {
    throw new RangeError('Invalid recommendation input.');
  }
  const policy = input.policy ?? DEFAULT_RECOMMENDATION_POLICY;
  const { candidates, diagnostics } = collectCandidates(input);
  const groups = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    const id = candidate.entry.shop.id;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(candidate);
  }
  const ranked = [...groups.values()];
  const categoryFor = (group: Candidate[]): RecommendationCategory => {
    if (group.some((candidate) => candidate.canTryNewDish)) return 'FAMILIAR_SHOP_NEW_DISH';
    if (group[0]!.reliable) return 'FAMILIAR';
    if (policy.lowRiskMinimumScore !== null && group.some((candidate) => candidate.isNewShop
      && candidate.quality !== null && candidate.quality >= policy.lowRiskMinimumScore!)) return 'LOW_RISK_NEW_SHOP';
    return 'GENERAL';
  };
  const isNovel = (group: Candidate[]) => ['FAMILIAR_SHOP_NEW_DISH', 'LOW_RISK_NEW_SHOP'].includes(categoryFor(group));
  const selected = ranked.slice(0, requestedShopCount);
  const novelty = ranked.find(isNovel);
  if (novelty && !selected.some(isNovel)) {
    if (selected.length === requestedShopCount) selected[selected.length - 1] = novelty;
    else selected.push(novelty);
  }
  return { data: {
    items: selected.map((group) => ({ shop: group[0]!.entry.shop,
      dishes: group.map((candidate) => candidate.value), category: categoryFor(group) })),
    requestedShopCount, noveltySlotFilled: selected.some(isNovel),
  }, diagnostics };
}

export function recommend(input: RecommendInput): RecommendationDTO {
  return computeRecommendation(input).data;
}

/** Drawer contract: hard-filter explicit taste choices, diversify by shop deterministically, then page. */
export function computeDishRecommendations(input: Omit<RecommendInput, 'requestedShopCount'>,
  offset: number, requiredTasteTags: readonly string[], pageSize: number) {
  const catalog = input.catalog.filter((entry) => requiredTasteTags.every((tag) => entry.dish.tasteTags?.includes(tag)));
  const { candidates, diagnostics } = collectCandidates({ ...input, catalog });
  const diversified = diversifyByShop(candidates);
  return { data: { items: diversified.slice(offset, offset + pageSize).map((candidate) => ({
    ...candidate.value, qualityScore: candidate.quality,
  })), offset, pageSize, total: diversified.length }, diagnostics };
}

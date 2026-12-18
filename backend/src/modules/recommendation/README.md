# Recommendation rules

This module implements the two recommendation routes described in the
[API contract](../../../../docs/正式材料/接口契约.md). Each request resolves the
session, settings, authorized history and catalog in one SQLite transaction.

## Ranking

1. Filter dishes by the request's distance, portion and allergen conditions.
   If a filter needs a value, unknown data fails that filter. One available
   offer must satisfy both budget and delivery time.
2. When `tasteTags` is provided and non-empty, rank by matching requested-taste
   count first. Otherwise (and to break ties), rank by a weighted composite
   score: `0.50 * tasteScore + 0.25 * familiarScore + 0.25 * (quality ?? 0) - cooldown`,
   then shop and dish IDs for deterministic ties.
   - `tasteScore` combines authorized manual `tasteWeights` (`(weight - 50) / 50`),
     authorized `historyDeltas` (30-day half-life decay, capped at `±15`), and
     optional `dynamicTasteBoosts` (capped at `±30`). Matched tags are averaged
     and clamped to `[-1, 1]` to prevent multi-tag inflation. Passing an explicit
     empty `tasteTags: []` overrides `tasteScore` to `0`.
   - Unmapped custom tastes fall back to negation-aware (`不/无/免/少/非/去`)
     substring matching on dish name and category (`0.5` weight). Track A can
     inject `tasteMappings` (`TasteMapping`) via `RecommendInput`.
   - `familiarScore` counts eligible `PREVIOUSLY_ORDERED` **and** `SELECTED`
     records for the logical shop (`0` → `0`, `1` → `0.5`, `≥2` → `1.0`).
   - `cooldown` linearly penalizes dishes (`0.25` max) and shops (`0.10` max)
     ordered within the past 3 days, taking the larger of the two.
3. Use the best matching platform with complete quality data. Log-normalized
   sales (`Math.log1p(S) / Math.log1p(M)`), rating and reversed negative-review
   rate each contribute one third of the score.
   See the [product rules](../../../../docs/正式材料/产品需求与页面结构.md#42-质量综合分的计算公式与解释)
   for the formula and details.

A shop qualifies as `FAMILIAR` / `FAMILIAR_SHOP_NEW_DISH` after two eligible
`PREVIOUSLY_ORDERED` or `SELECTED` records. The default loader reads the current
user's records when history consent is enabled. Deleted, excluded,
`CANDIDATE_NOT_SELECTED` and future records are filtered out. A multi-dish
occasion counts once.

## Grouped results and dish pages

- **Grouped results** use the saved `recommendationCount` as the shop limit.
  Reserve one novelty slot when the data supports a familiar shop's untried
  dish or a qualifying new shop. An untried dish requires known dish
  associations on every prior order at that shop. The low-risk new-shop
  threshold defaults to `null` and can be configured through
  `recommendationPolicy.lowRiskMinimumScore` on the server.
- **Dish pages** hard-filter explicit taste tags, apply deterministic
  round-robin diversification by shop (`diversifyByShop`) so consecutive items
  spread across shops without duplicates across pages, and then slice by
  `offset` and `pageSize`.

The ranking code is in `recommendation.core.ts` and `taste.ts`. The service
emits invalid-offer diagnostics after the database transaction.

## Focused tests

From `backend/`:

```sh
npm test -- src/modules/recommendation src/demo/preferences.integration.test.ts
```

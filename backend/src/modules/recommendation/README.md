# Recommendation rules

This module implements the two recommendation routes described in the
[API contract](../../../../docs/正式材料/接口契约.md). Each request resolves the
session, settings, authorized history and catalog in one SQLite transaction.

## Ranking

1. Filter dishes by the request's distance, portion and allergen conditions.
   If a filter needs a value, unknown data fails that filter. One available
   offer must satisfy both budget and delivery time.
2. Rank matching dishes by reliable-shop status, taste match, quality score,
   then shop and dish IDs to break ties. Saved taste weights apply when the user
   has granted consent and the request omits taste tags. Allergen exclusions
   come from the request.
3. Use the best matching platform with complete quality data. Sales, rating
   and reversed negative-review rate each contribute one third of the score.
   See the [product rules](../../../../docs/正式材料/产品需求与页面结构.md#42-质量综合分的计算公式与解释)
   for the formula and an example.

A shop qualifies as reliable after two eligible `PREVIOUSLY_ORDERED` records
from `MOCK_HISTORY`. The default loader reads the current user's records when
history consent is enabled. Deleted, excluded and future records are filtered
out. A multi-dish occasion counts once.

## Grouped results and dish pages

- **Grouped results** use the saved `recommendationCount` as the shop limit.
  Reserve one novelty slot when the data supports a familiar shop's untried
  dish or a qualifying new shop. An untried dish requires known dish
  associations on every prior order at that shop. The low-risk new-shop
  threshold defaults to `null` and can be configured through
  `recommendationPolicy.lowRiskMinimumScore` on the server.
- **Dish pages** use explicit taste tags as filters and take a slice of the
  ranked dishes, including multiple dishes from a shop. The page size comes
  from the request and the final page contains the dishes that remain. Each
  request recomputes rankings from the current data.

The ranking code is in `recommendation.core.ts`. The service emits
invalid-offer diagnostics after the database transaction.

## Focused tests

From `backend/`:

```sh
npm test -- src/modules/recommendation src/demo/preferences.integration.test.ts
```

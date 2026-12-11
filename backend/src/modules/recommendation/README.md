# Recommendation

This module implements A's pure recommendation rules and POST adapter on the
existing backend. It reuses catalog pricing and D's real session/settings code.
No frontend page, seed/import, candidate/record write or new database migration
is introduced here.

## HTTP

After establishing a session through `POST /api/v1/session`, send its cookie:

```http
POST /api/v1/recommendations
Origin: http://localhost:5173
Content-Type: application/json
Cookie: wte_session=<session cookie>

{"conditions":{"maxPriceCents":2500,"maxEtaMinutes":30,"tasteTags":["清淡"]}}
```

An empty JSON object skips extra conditions. The body, nested conditions and query
reject unknown fields. The endpoint uses the common validation/error handling,
Origin checks, session authentication and 64 KiB limit. Responses follow the
existing RecommendationDTO; internal scores, history and user identifiers are not
returned. `requestedShopCount` comes from the current server settings.

## Rules and trial choices

The Chinese documentation for the team, including field units, the weighted
formula, a worked example and limitations, is in
[PRD §4.2](../../../../docs/正式材料/产品需求与页面结构.md#42-质量综合分的计算公式与解释).
The equal weights and normalization scheme were confirmed for the initial trial
on 2026-11-29; the low-risk admission threshold remains undecided.

1. In one SQLite snapshot, recheck session validity, read D's trusted context,
   optionally load C's history, and load the catalog. Reuse bounded database-busy
   retries; compute and diagnose prices outside the retry callback.
2. Request taste tags, including an explicit empty array, replace saved tastes;
   request avoid tags are unioned with authorized saved avoid tags. Unauthorized
   saved preferences are not consumed. An effective avoid list can contain up to
   40 tags even though each input list is limited to 20.
3. Filter logical distance, portion and allergens. When constrained, unknown
   distance/portion/allergen data does not pass. Resolve every eligible dish
   through `resolveDishOffers`: one AVAILABLE, non-INVALID offer must satisfy
   both budget and ETA; no budget permits an incomplete price but not a minimum.
4. Count distinct, eligible PREVIOUSLY_ORDERED/MOCK_HISTORY records per logical
   shop. At least two qualify it as reliable. Other users, deleted/disabled or
   future records do not count; SELECTED and CANDIDATE_NOT_SELECTED are not orders.
5. Normalize sales by the maximum sales among eligible matching platforms with
   all three quality fields known (all-zero sales contribute 0). Normalize rating
   as ratingTenths/50 and negative reviews as 1-negativeReviewRatePermille/1000.
   Each contributes one third. A platform missing any metric has unknown quality;
   it is not filled with zeros or combined with another platform's metrics. A
   dish uses the best complete-quality platform among its matching offers.
6. Rank reliable shops first, then taste-match count, then known quality score
   descending, and finally logical shop/dish id for stable ties. This is an
   explicit trial ordering; only the three quality metrics have equal weights.
7. Group dishes by logical shop and select up to the configured shop count. A
   familiar-shop new dish needs reliable order history with every prior order's
   dish association known and no prior order for that dish. A missing association
   prevents that inference. The group must actually contain such a dish.
8. The low-risk new-shop threshold defaults to null, pending a product choice.
   Quality ordering still runs, but no new shop receives LOW_RISK_NEW_SHOP. A
   server-side `recommendationPolicy.lowRiskMinimumScore` in [0,1] enables a trial
   threshold; full quality and authorized, loaded history with no prior behavior
   at the shop are also required. If an evidence-backed novelty group exists,
   reserve one slot without exceeding the requested count, including count 1.
   Otherwise do not invent a novelty item. Return fewer groups when necessary.

All weights and admission policy are centralized in `recommendation.policy.ts`.
For complete metrics, the formula is
`qualityScore = (maxSales === 0 ? 0 : salesCount / maxSales) / 3 + (ratingTenths / 50) / 3 + (1 - negativeReviewRatePermille / 1000) / 3`.
For example, maxSales=2000, salesCount=1000, ratingTenths=45 and
negativeReviewRatePermille=20 yield `(0.5 + 0.9 + 0.98) / 3`, approximately 0.7933.
Sorting uses the unrounded value; the score is not returned in the HTTP DTO.
The example value 0.7 used in tests demonstrates configuration, not a confirmed
default. The normalized sales denominator depends on the filtered catalog, so
this is a trial relative ranking rather than an absolute risk guarantee.

## Pure function

`recommend({catalog,conditions,context,requestedShopCount,now,policy?})` returns
RecommendationDTO without database/HTTP calls, mutation, randomness or logging.
`mergeConditions` prepares effective conditions using authorized preferences.
The service uses `computeRecommendation` to also collect bounded invalid-offer
diagnostics, then emits them after the database snapshot is complete.

## C's history integration

**Current phase agreement (2026-11-29):** A reads the user's eligible prior-order
history and treats a logical shop with at least two such records as reliable.
SELECTED actions, platform redirects and returns to this app do not automatically
add prior orders. Consent permits history access; it is not a per-update trigger.
No order synchronization or order-confirmation flow is introduced in this phase.
After C completes the records module, jointly review whether and how new orders
made during project use enter this history, then update the shared contract,
recommendation rules, documentation and tests if needed. The current MOCK_HISTORY
boundary remains in effect; this agreement does not establish real order access.
See also [PRD §4.1](../../../../docs/正式材料/产品需求与页面结构.md#41-首版试行参数2026-11-29-确认).

The default `buildApp` now supplies C's real `loadRecommendationHistory`; tests can override it. Its type is exported
from `index.ts` and receives `{tx,userId,now}`. `tx` is the existing Prisma
transaction; `userId` comes from a verified session, never from the HTTP body.

Return complete recommendation-eligible history, not a paginated first page.
Each record contains id, userId, shopId, dishIds (multiple dishes per occasion; nullable dishId is retained only for older internal test inputs), kind, source, occurredAt
(Date), nullable deletedAt and useForRecommendation. Other C-owned columns are
allowed and ignored at this boundary. A defensively validates and filters the
returned records and deduplicates record ids for its counts. C remains responsible
for querying its own tables with user ownership and visibility filters.

With history consent false, the loader is never called and no records property
is passed to the core. A failed or malformed loader remains a visible 500; an
empty real database returns real empty history. C loads one object per occasion,
not per dish, so a multi-dish occasion does not inflate repeat-order counts.
records.integration.test.ts covers the real loader, recommendation evidence,
per-record edits/deletion and global consent. A's focused adapter tests still use doubles.

## Verification

From `backend/`:

```sh
npm run typecheck
npm run build
npm test
npm test -- src/modules/recommendation
```

Tests cover filtering/unknowns, same-offer budget/ETA, null minima, stable grouping,
reliable order counts, no inference from missing dish associations, equal weights,
policy configuration, data immutability, real cookies/settings and two-session
isolation, immediate authorization changes, history failure/no-load behavior,
strict validation, real competing SQLite locks and session-expiry boundaries.


## Drawer dish paging increment (2026-11-30)

`POST /recommendations/dishes` is additive; the grouped endpoint above keeps its contract.
The new body is `{conditions?,offset?}` and response is
`{items:[{dish,matchingOfferIds,lowestMatchingOfferId,qualityScore}],offset,pageSize:3,total}`.
It shares the trusted snapshot, authorization, history and quality computation. Explicit
request tasteTags are hard filters; candidates are paged after stable ranking without shop grouping,
shop-count limits or novelty-slot reservation. Offset defaults to zero; a page may have 0–3 dishes.
The score is returned in this new DTO only, and is never persisted. The frontend no longer ranks
its fixture catalog. Each request recomputes against current state; no cross-request snapshot
cursor is claimed. See the formal API contract section 8 for consistency and C/B limitations.

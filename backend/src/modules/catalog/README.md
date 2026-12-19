# Catalog integration

The database and HTTP authority remains the v2 design in
[database design](../../../../docs/正式材料/数据库设计说明.md) and
[API contract](../../../../docs/正式材料/接口契约.md).
This module implements A's directory and pricing work only. It does not provide
recommendations, candidate writes, selections, history, real platform links or imports.

## Calling from other modules

Import the module boundary, rather than calling this server over HTTP:

```ts
import { getDish, getShop, resolveDishOffers } from '../catalog/index.js';

// Inside B's existing transaction: both functions accept Prisma.TransactionClient.
const dish = await getDish(tx, dishId);
const shop = await getShop(tx, dish.shopId);
```

`getDish` returns the same complete DishDTO as the public detail endpoint, including
the current offers. Missing objects throw the existing `AppError('NOT_FOUND')`.
`listShops` and `listDishes` accept the full Prisma client and a validated query
with explicit `page` and `pageSize`. Lists count and page in one transaction;
they reuse the existing bounded SQLite retry helper. No catalog query writes
business data or creates a session. All user query values are SQL parameters;
`q` is a literal name substring, including `%`, `_` and backslashes.

## Shared pricing

```ts
const resolved = resolveDishOffers({
  dish, shopListings, dishListings,
  offerConditions: { maxPriceCents: 2500, maxEtaMinutes: 30 },
});
// { offers, lowestComparableOfferId, matchingOfferIds, lowestMatchingOfferId }
```

- Each offer uses only its own dish price, packaging, discount and platform delivery
  fee/ETA. The result is an estimated single-dish amount in integer CNY cents.
- Null means unknown, not zero. Missing components produce INCOMPLETE and a null
  total; invalid components, overflow or excessive complete-data discount produce
  INVALID, a null price and a specific issue code. No clamping or old-price fallback.
- Effective availability is UNAVAILABLE if either side is unavailable, AVAILABLE
  only if both sides are available, and UNKNOWN otherwise.
- Offers are ordered by platform code then id. The comparable minimum is only
  AVAILABLE + COMPLETE, ordered by total, ETA (unknown last), platform code and id.
- A matching offer must independently meet both budget and ETA. An unknown total
  or ETA cannot meet its corresponding condition. Without a budget an incomplete
  available offer may match, but cannot be called the minimum.
- `lowestMatchingOfferId` only compares complete matching offers. Distances,
  allergens and other dish/shop conditions belong to the later recommendation layer.
- The function is pure. HTTP services diagnose INVALID offers using only
  `{offerId,code}` and still return the other offers. A missing relationship or a
  genuine storage/data error remains 500, rather than being silently swallowed.

Platform codes and labels are exported as `PLATFORM_CODES` and `PLATFORM_LABELS`.
No platform table or fabricated missing platform offers are created. B should use
these DTOs/functions instead of copying price formulas or treating the derived
minimum as an explicit platform choice.

## Constraints and writes

The additional migration implements composite foreign keys, unique keys, indexes,
numeric/string/enum/JSON CHECKs and triggers for tag leaves, tag uniqueness and
immutable listing bindings. Preserve these custom constraints when rebuilding a
table in future migrations; Prisma schema diff alone does not check triggers.
This phase exposes no catalog write endpoint. Future controlled offer writers
must reject INVALID results from the shared pricing logic inside their transaction;
the current read path also isolates legacy malformed prices.

## Verification

From `backend/`:

```sh
npm run typecheck
npm run build
npm test
# Focused catalog and migration tests:
npm test -- src/modules/catalog
```

Tests deploy real migrations into disposable databases and construct only minimal
fixed inputs. They cover empty data, DTOs, search/filter/paging, invalid queries,
same-offer budget/ETA, unknowns, price isolation, real SQLite locks, foreign keys,
uniqueness, CHECKs, triggers and upgrading D's existing database while retaining
users/settings/sessions. The business-function transaction test validates A's
integration boundary; final A/B application integration still requires B's module.


## Home integration increment (2026-11-30)

`GET /discovery` returns a public paginated home DTO with full menus and optional
`matchedDishIds` on filtered results. It searches shop and dish names, their original
categories, and dish taste tags, with common synonyms for food names.
Home categories require an available dish matching by menu section or dish name.
Under QUALITY without a search term, shops are ranked independently within each tier (primary-category, dedicated section, strong dish match, weak match) before mixing primary-category shops with dedicated-section shops 2:1. Isolated dish and weak matches follow the mix.
Category cards use the available matches in `matchedDishIds` first and fill
remaining slots from the menu in descending sales order.
Search ranks shops by direct name match (exact, full phrase, then a substantial
Chinese prefix), then by the best dish match. The selected sort breaks relevance
ties. Search returns `matchedDishIds` in descending dish relevance and sales order
for the home card. `nameMatchedDishIds` lists dish names containing the query or
a known synonym. `relatedDishLabels` maps other matches to their category or
taste label. The shop menu puts both kinds of matches in one search group.
Filtering and sorting happen before paging.
QUALITY uses the calibrated `discoveryQualityScore` (`0.25` log1p-compressed sales, `0.35` rating stretched over 3.5–5.0, `0.20` negative-review rate stretched over 0–10%, plus `0.12` distance and `0.08` ETA with smooth decay; missing core metrics remain unknown). RATING and DISTANCE keep unknowns last. The recommendation module's equal-weight `qualityScore` remains unchanged for `/recommendations*`.
For a valid session, QUALITY without a search term uses authorized taste weights and history with small-sample smoothed affinity (`evidence / (size + 2)`). Secondary explicit tags (e.g. `重口`, `麻辣`, `健康`) expand softly to preset tastes unless configured directly, and untagged dishes infer softer evidence from dish name/section and shop cuisine. When preferred tastes (`> 50`) have sufficient share, the first two slots favor high-match shops before smooth weighted round-robin interleaves quality and exploration (category buckets without `refreshSeed` or with `<= 2` shops skip exploration). Weights `1–49` apply a mild penalty; `0` applies a strong penalty and pushes heavily disliked shops behind other candidates in exploration without hard exclusion.
For unfiltered QUALITY, `refreshSeed` accepts eight lowercase hexadecimal digits. It slightly varies close scores between refreshes. Reuse the same seed across pages of one feed load.
`OfferDTO.salesCount` is the nullable per-offer dish-sales field added by the incremental migration.
No existing list/detail query semantics are changed. See API contract section 8.
Demo seed data is imported explicitly by `npm run seed:demo`, never automatically by catalog reads.

The optional `view=compact` is for the home feed and shop menu. It preserves
ordering, search matches, all dishes and pagination, returns `shop` only at the
group level, and sends only the lowest comparable offer (or `[]`) for each dish.
Omitting `view` retains the full response. The shared in-process snapshot contains
only the public menu. Settings, consent, history, ranking and reasons are recomputed
per request. Local writes, external commits and connection changes invalidate it.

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
Under QUALITY without a search term, primary-category shops are mixed with shops
that have a dedicated matching section. Isolated dish matches follow the mix.
Category cards use the available matches in `matchedDishIds` first and fill
remaining slots from the menu in descending sales order.
Search ranks shops by direct name match (exact, full phrase, then a substantial
Chinese prefix), then by the best dish match. The selected sort breaks relevance
ties. Search returns `matchedDishIds` in descending dish relevance and sales order
for the home card. Search also returns `nameMatchedDishIds` for the shop menu's
search group, limited to dish names containing the query or a known synonym.
`relatedDishLabels` maps other matching dishes to the category or taste label that matched.
Filtering and sorting happen before paging.
QUALITY shares the policy weights and quality function; RATING and DISTANCE keep unknowns last.
For a valid session, QUALITY without a search term uses authorized taste weights and history. The unfiltered home feed boosts taste matches and temporarily lowers the score of recently repeated tastes, so the mix can vary with the available shops. Food-category views apply a modest taste adjustment, while the two drink and dessert categories use the base ranking and any authorized history adjustment.
For unfiltered QUALITY, `refreshSeed` accepts eight lowercase hexadecimal digits. It slightly varies close scores between refreshes. Reuse the same seed across pages of one feed load.
`OfferDTO.salesCount` is the nullable per-offer dish-sales field added by the incremental migration.
No existing list/detail query semantics are changed. See API contract section 8.
Demo seed data is imported explicitly by `npm run seed:demo`, never automatically by catalog reads.

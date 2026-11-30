# Backend

Run these commands from `backend/` with Node.js 18.20.8:

```sh
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate
npm run dev
```

Migrations initialize a local SQLite file without seed data; `npm run seed:demo` explicitly imports the fictional local catalog. The server mounts
`POST /session`, `GET` / `PATCH /me/settings`, and the four public catalog
endpoints under `/api/v1` by default.
Writes require the configured `Origin` and `Content-Type: application/json`.
Send `{}` to establish the session before calling the settings endpoints with the
returned `wte_session` cookie. Keep the service on localhost for development.

`buildApp` accepts an additional `registerApi` plugin at `/api/v1` and an
`onBeforeCandidateLimitChange` callback that runs in the settings write
transaction. Read settings or authorized preferences through the profile module's
`getUserSettings` and `getTrustedProfileContext` functions.

```sh
npm run typecheck
npm run build
npm test
```

Tests deploy migrations into a disposable SQLite file. The native Prisma SQLite
engine starts interactive transactions with `BEGIN IMMEDIATE`. Use
`runSqliteWriteTransaction` for read-then-write operations and keep external side
effects outside its callback, since a lock conflict can replay the transaction.
Preserve the custom `sessions` CHECK constraints in any migration that rebuilds
that table.

## Catalog: A's backend, steps 1–4

The existing Fastify, authentication, HTTP validation, Prisma and profile code
is reused. Catalog models and constraints are appended by
`20261129100000_add_catalog`; the profile migration is unchanged. Empty databases
and upgrades from the profile-only database are tested. No seed/import is run automatically.

| Method | Path | Query |
| --- | --- | --- |
| GET | `/api/v1/shops` | `q`, `category`, `page`, `pageSize` |
| GET | `/api/v1/shops/:id` | none |
| GET | `/api/v1/dishes` | `shopId`, `q`, `category`, `page`, `pageSize` |
| GET | `/api/v1/dishes/:id` | none |

These endpoints do not require a session. Lists return
`{data:{items,page,pageSize,total}}`; details return `{data:object}`. Unknown query
fields and malformed UUIDs return 400; missing detail resources return 404.
An empty directory returns an empty list and is not evidence of recommendation
quality. Recommendation is implemented as described below; the `/preview` home and recommendation UI now call the APIs described below.

See [catalog integration and pricing](src/modules/catalog/README.md) for B's
business-function imports, pricing rules, diagnostics and verification commands.

The local environment inherited `RUST_LOG=warn`, which prevented Prisma 6 from
creating a new SQLite database through its CLI. The migration script and test
workers set `RUST_LOG=info` for their processes only. No system settings or
dependency versions are changed. Run migrations through `npm run prisma:migrate`.

On PowerShell, copy the example configuration with `Copy-Item .env.example .env`
if `.env` does not already exist. The database URL is relative to `prisma/`.

## Recommendation: A's backend, steps 5–6

`POST /api/v1/recommendations` accepts `{}` or `{conditions:{...}}`, requires an
existing anonymous session, the configured Origin and JSON, and returns
`{data:{items,requestedShopCount,noveltySlotFilled}}`. It reads the latest server
settings for each request; the client cannot override identity, consent, history,
shop count or algorithm policy. It does not write candidates, records or settings.

The algorithm follows the [confirmed trial rules](../docs/正式材料/产品需求与页面结构.md):
two eligible PREVIOUSLY_ORDERED records qualify a logical shop as reliable;
quality weights for normalized sales, rating and reversed negative-review rate
are each one third. Budget/ETA must match one offer. Unknown data is not zero.

**Integration status:** real D session/settings integration is wired and tested.
No C backend exists in the fetched remote branches at the time of implementation.
`buildApp({loadRecommendationHistory})` is the typed integration point for C. A
request with history consent off never calls that loader. With history consent on
and no loader configured, it returns 500 INTERNAL_ERROR rather than inventing
empty history. History-adapter tests use minimal test doubles and do not establish
final C integration. No history tables or fake production loader are added by A.

The low-risk new-shop admission threshold remains unconfirmed. Default behavior
computes quality ordering but does not label new shops LOW_RISK_NEW_SHOP.
Evidence-backed familiar-shop new dishes may fill a novelty slot. A configurable
threshold is available for a later trial; it cannot be supplied in the HTTP body.

See [recommendation rules and C integration](src/modules/recommendation/README.md)
for exact normalization, sorting, missing-data behavior, examples and testing.

## Local demo integration (2026-11-30)

The drawer's unlimited-taste selection now omits `conditions.tasteTags` so the
existing backend inherits authorized saved tastes as ranking preferences. An
explicit temporary taste remains a hard filter for this request; saved avoid
tags are always merged when consent is on and are not cleared by request `[]`.
All 39 demo recipes now declare `tasteTags` and ingredient/avoid `allergenTags`
explicitly; the seed no longer infers dairy tags from names. Built-in taste and
avoid labels match the settings UI; custom labels use exact matching. The
`preferences.integration.test.ts` suite verifies real settings/session requests,
all recommendation pages, consent, isolation, and unchanged saved preferences.

Run migrations first, then `npm run seed:demo`. This builds the backend and imports
13 fictional shops, 39 dishes, 26 shop listings and 78 offers into the configured
SQLite database (default `prisma/dev.db`). The seed uses fixed UUIDs and upserts
only its own catalog rows; it never clears users, sessions, settings or other shops.
Repeating the command does not duplicate data. Fixtures live in `src/demo/catalog.ts`.
The nullable per-offer dish sales field is added by `20261130160000_demo_dish_sales`.

Start the compiled service with `node dist/server.js` (set `RUST_LOG=info` for the
local environment). This avoids the local tsx/OS-user lookup issue. The existing
`npm run dev` command is unchanged. Allow the chosen local frontend Origin in `.env`;
for the current preview that is `http://127.0.0.1:5174`. Only loopback binding is used.

- `GET /api/v1/discovery`: public, `q`, `category`, `sort=QUALITY|RATING|DISTANCE`,
  `page`, `pageSize` (maximum 100). Returns `{items:[{shop,dishes}],page,pageSize,total}`.
  Search is literal substring matching across shop name, shop category and dish names.
  Quality ordering uses the same one-third weights; unknown metrics remain unknown.
- `POST /api/v1/recommendations/dishes`: session, JSON and Origin required.
  Body `{conditions?,offset?}`; offset defaults to 0. Returns
  `{items:[{dish,matchingOfferIds,lowestMatchingOfferId,qualityScore}],offset,pageSize:3,total}`.
  Explicit taste tags are hard filters; trusted authorized preferences/avoid tags and
  history eligibility retain the existing backend behavior. The old grouped endpoint
  remains unchanged. This new endpoint pages all ranked dishes, including multiple
  dishes from a shop; it does not reserve the old grouped endpoint's novelty slot.
  An unchanged catalog/context/conditions has a stable UUID tie order. Pages are
  recomputed per request, not frozen snapshots; concurrent catalog/settings changes
  can alter the result sequence, so a future live feed should add snapshot cursors.

The frontend uses server estimated single-dish totals, including packaging and
platform delivery, rather than the bare menu price. API failure is shown explicitly;
there is no mock-data fallback. Candidates remain frontend memory until B integration;
no C history, payment or external ordering is fabricated.

## B candidates integrated with A catalog

The default server now registers `/api/v1/candidates` and its management/random
routes using A's real catalog queries and `resolveDishOffers`. No mock catalog is
installed in production. `buildApp({candidates: false})` disables these routes;
`buildApp({candidates: {catalog}})` remains a test/custom integration override.

Selections use A's shop/platform adapter, but need C's record implementation:
`buildApp({selections: {records}})`. An explicit `catalog` override is optional.
Without C's port, the selection route is not registered; no fake record writer
or second selection table is added. See [candidates](src/modules/candidates/README.md)
and [selections](src/modules/selections/README.md) for the business boundaries.

A owns the catalog schema, DTOs and its existing migrations. B's still-unmerged
`20261201000100_candidates_catalog_contract` migration now creates only the
candidate relationship table and its constraints/indexes. Migration tests cover
empty databases, D-only databases and populated A databases with their data and
custom constraints preserved. If a local database already applied the old B
mixed catalog/candidate migration, use a new independent SQLite file for this
integration rather than treating that history as A's history. This merge does
not reset or migrate existing development databases automatically.

The A/B integration suite uses real A catalog/price reads and real B candidates.
Only C's record persistence is doubled in selection integration tests. A's
existing frontend candidates are still in memory; B page/API wiring remains
future work. The merge preserves A's frontend without developing B UI.

For the Windows Codex sandbox, run the full suite with process-local settings so
Prisma file URLs avoid `#` in the default temporary directory:

```powershell
$env:RUST_LOG = 'info'
$testTempRoot = Join-Path (Get-Location) '.npm-cache/test-tmp'
New-Item -ItemType Directory -Force $testTempRoot | Out-Null
$env:TEMP = $testTempRoot
$env:TMP = $testTempRoot
npm test -- --maxWorkers=2 --minWorkers=1
```

# Backend

Run these commands from `backend/` with Node.js 18.20.8:

```sh
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate
npm run dev
```

Migrations initialize a local SQLite file without seed data. The server mounts
`POST /session` and `GET` / `PATCH /me/settings` under `/api/v1` by default.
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

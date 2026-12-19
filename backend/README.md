# Backend setup and verification

Run these commands from `backend/` with Node.js 18.20.8:

```sh
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate
npm run seed:demo
npm run dev
```

On PowerShell, use `Copy-Item .env.example .env` if `.env` is missing.
The default database is `prisma/dev.db`. Run migrations after pulling schema
changes. Import the demo catalog when testing browse and recommendation flows.
The seed upserts its own catalog rows by fixed ID, so it can be rerun.

The server listens on `127.0.0.1:3000` by default. Configure `ALLOWED_ORIGINS`
with the frontend origin, normally `http://localhost:5173`.

## Module references

- [API contract and account sessions](../docs/正式材料/接口契约.md)
- [Catalog and pricing](src/modules/catalog/README.md)
- [Candidate management](src/modules/candidates/README.md)
- [Selections](src/modules/selections/README.md) and [records](../docs/正式材料/C记录模块开发说明.md)
- [Recommendation rules](src/modules/recommendation/README.md)

## Verification

```sh
npm run typecheck
npm run build
npm test
```

Tests deploy migrations into disposable SQLite databases. Read-then-write
operations use `runSqliteWriteTransaction`; keep external side effects outside
its callback because a lock conflict can replay the transaction.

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

## 饮食偏好后台任务

[菜单语义、偏好学习及运行说明](src/modules/semantics/README.md)。不配置云端密钥也能运行后端和完整测试。数据库迁移后再启动新服务，`npm run diet -- --dry-run` 可预览待处理数量。

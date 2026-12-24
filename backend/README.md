# Backend setup and verification

## 美团店铺快照

仓库包含 21 家店铺、341 个菜品的快照及图片。先为一个新的 SQLite 数据库执行 Prisma 迁移，然后在仓库根目录运行 `python scripts/import-meituan-catalog.py <数据库路径>`。导入脚本只接受门店和菜品表均为空的数据库，不会删除已有数据。使用该快照时不要执行下方的 `seed:demo`，以免加入虚拟店铺。价格、可售状态和送达时间为采集或参考值，可能变化；目前只有超模厨房配置了门店链接，其他店铺暂未实现跳转。

Run these commands from `backend/` with Node.js 18.20.8:

```sh
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate
npm run seed:demo
npm run dev
```

可选演示门店：在 backend 目录执行 `npm run seed:supermodel`，将 2026-12-19 的超模厨房南京新街口店快照写入当前数据库。重复执行按固定 ID 更新，保留虚拟店铺。更新快照时请保留原菜品 ID。此命令不自动下架旧菜。

首页搜索「超模厨房」，加入候选后在候选页点击美团「选定」。保存成功后在新标签页打开门店，原标签页保留候选列表。若浏览器拦截弹窗，可点击「打开美团门店」，建议提前在同一个浏览器登录美团外卖。门店链接按平台门店 ID 配置在 `frontend/src/pages/storefronts.ts`。菜单仅用于演示，未计额外打包费与优惠，实际可售情况和价格以美团为准。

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

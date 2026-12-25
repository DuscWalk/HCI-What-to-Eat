# Backend setup and verification

## 美团店铺快照

仓库包含 21 家店铺、341 个菜品的快照及图片。新组员 clone 后需要在本机创建数据库并导入仓库中的快照；SQLite 数据库文件不提交、不从其他组员电脑复制。菜品的 `random_eligible`、`taste_tags_json` 和 `allergen_tags_json` 也保存在共享快照中，迁移加导入后会和「帮我选」规则保持一致。

## 首次创建本地数据库

使用 Node.js 18.20.8。先在 `backend/` 安装依赖、创建本机配置、生成 Prisma 客户端并执行迁移：

```sh
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate
```

PowerShell 创建 `.env` 的命令是 `Copy-Item .env.example .env`。默认数据库路径为 `backend/prisma/dev.db`。接着回到仓库根目录，将共享的 21 店快照导入这个新数据库：

```sh
python scripts/import-meituan-catalog.py backend/prisma/dev.db
```

导入脚本只接受门店和菜品表均为空的数据库，不会删除或覆盖已有数据。已经有本机数据库时，拉取代码后只需在 `backend/` 执行 `npm run prisma:generate` 和 `npm run prisma:migrate`；不要对有数据的数据库运行快照导入脚本。数据库迁移会保留已有菜品，并为新字段提供默认值。

完成导入后，在 `backend/` 启动 API：

```sh
npm run dev
```

另开终端，在 `frontend/` 执行 `npm ci` 和 `npm run dev`。前端本地启动方式见[前端说明](../frontend/README.md)。

使用这份 21 店快照时不要再执行 `npm run seed:demo`，否则会额外加入虚拟店铺。`seed:demo` 是另一种互斥的虚拟数据方案，仅在空数据库中单独使用。可选演示门店 `npm run seed:supermodel` 会把 2026-12-19 的超模厨房快照写入当前数据库；重复执行按固定 ID 更新，不自动下架旧菜。

门店链接按平台门店 listing ID 配置在 `frontend/src/pages/storefronts.ts`，可避免同品牌不同分店跳错。菜单价格、可售状态和送达时间为采集或参考值，可能变化；价格估算未覆盖所有额外打包费和优惠，实际以美团为准。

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

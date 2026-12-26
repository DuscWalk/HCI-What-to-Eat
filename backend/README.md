# Backend setup and verification

## 美团店铺快照

已有 21 店快照的数据库运行 `npm run prisma:migrate` 即可追加必胜客，保留原菜单、候选和历史。必胜客使用 2026-12-26 截图中的券后价，不叠加满 25 减 8。截图标明 20 元起送、满 49 元免配送费，演示数据统一按 0 元配送费计算。已移除两款无完整价格的披萨，未达起送价的单份小食不参与独立推荐。新增肯德基 10 款套餐按券后价录入。每道菜根据菜名、配料及品类估计一种口味。差评率统一设为 0%，并非实测。过敏原空数组表示五类中未标注过敏原，不代表商家确认无过敏原。

仓库包含 22 家店铺、367 个菜品的快照及图片。新组员 clone 后需要在本机创建数据库并导入仓库中的快照；SQLite 数据库文件不提交、不从其他组员电脑复制。菜品的 `random_eligible`、`taste_tags_json` 和 `allergen_tags_json` 也保存在共享快照中，迁移加导入后会和「帮我选」规则保持一致。

## 首次创建本地数据库

使用 Node.js 18.20.8。先在 `backend/` 安装依赖、创建本机配置、生成 Prisma 客户端并执行迁移：

```sh
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate
```

PowerShell 创建 `.env` 的命令是 `Copy-Item .env.example .env`。默认数据库路径为 `backend/prisma/dev.db`。接着回到仓库根目录，将共享的 22 店快照导入这个新数据库：

```sh
python scripts/import-meituan-catalog.py backend/prisma/dev.db
```

默认仅允许向四张菜单表均为空的数据库导入。已导入同一份快照的数据库只需在 `backend/` 执行 `npm run prisma:generate` 和 `npm run prisma:migrate`，不要重复导入。

如需从旧模拟菜单切换到这份快照，先暂停写入，备份并校验数据库，在**备份的副本**上完成上述迁移，再从仓库根目录执行：

```sh
python scripts/import-meituan-catalog.py --archive-current /path/to/migrated-copy.db
```

该选项在同一事务内归档旧店、将旧菜单的活跃候选标记为过期并导入快照。原有账号、设置、历史、分组和候选数量保留；已授权的历史仍可作为偏好依据，旧菜不会再被推荐。新旧 ID 冲突或校验失败会回滚。核对副本后再切换服务，保留原库以备回退。

完成导入后，在 `backend/.env` 或服务环境中设置 `MEITUAN_PREVIEW_CATALOG=1`，以启用美团快照的价格、可售状态和分类展示。然后在 `backend/` 启动 API：

```sh
npm run dev
```

另开终端，在 `frontend/` 执行 `npm ci` 和 `npm run dev`。前端本地启动方式见[前端说明](../frontend/README.md)。

使用这份 22 店快照时不要再执行 `npm run seed:demo`，否则会额外加入虚拟店铺。`seed:demo` 是另一种互斥的虚拟数据方案，仅在空数据库中单独使用。可选演示门店 `npm run seed:supermodel` 会把 2026-12-19 的超模厨房快照写入当前数据库；重复执行按固定 ID 更新，不自动下架旧菜。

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

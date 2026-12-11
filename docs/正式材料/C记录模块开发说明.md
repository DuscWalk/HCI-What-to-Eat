# C 记录模块：实现与交接

## 当前状态

本分支已合并 `feat/candidates-core` 的 A/B/D 工程并接入 C。默认 `buildApp()` 注册真实记录与选定接口，推荐默认读取 C 的真实历史，不再需要手动注入生产适配器。共享身份、Origin、错误、事务和前端请求复用 D，不保留第二套宿主。

一次记忆 = 一家逻辑店铺 + 本次多道菜品。记录页按店铺聚合，展开后按每次展示。原因、推荐使用开关和删除作用于整次记忆，同店其他次不受影响。SELECTED 表示站内选择，不是实际下单。

records 保存本次记忆，record_dishes 保存菜品及名称快照。软删父记录后，所有明细退出查询/聚合/推荐；明细保留用于防重。候选未选支持读取管理，**生成时机仍待 B/C 后续确认**，当前不自动产生。

## 启动

沿用团队后端/前端各自的依赖锁文件，根目录脚本仅转发命令：

```sh
npm --prefix backend ci
npm --prefix frontend ci
npm --prefix backend run prisma:generate
```

将 backend/.env.example 复制为 backend/.env（本机配置不提交），然后：

```sh
npm run db:migrate
npm --prefix backend run seed:demo
npm run dev:backend
```

另开终端 `npm run dev:frontend`，访问 `http://localhost:5173/preview`。演示目录由 A 的显式命令生成，不自动创建记录。后端默认3000，Vite代理和 Origin 保持同源。根路径保留 D 的应用入口，其记录和候选标签也已接入真实页面。

候选里点“选这家”后，勾选本次明确要的同店菜品（默认只勾点击的那道），可选平台，确认后可直接查看记录。记录页“重新选择这家店”回到该店目录，重新选菜，不直接重放历史菜品。模拟平台只反馈站内选择，不声称实际跳转或下单。

## B / C 协作

- `POST /selections` 输入 `{requestId,shopId,dishIds,shopListingId?}`。dishIds 非空、不重复、全属该店；不直接把整店候选当本次菜品。
- B 的 `SelectionsService` 编排 D 的 SQLite 写事务，调用 C 的 `selectionRecords.findByRequestId/createSelected`；C 不另开事务。
- 同用户同 requestId 按店、归一平台、菜品 ID 集合（顺序无关）判重。同操作返回原记录；改店/平台/菜品集合409，已删410。重试先于平台当前可用性检查。
- 记录和全部明细原子写入，不清候选，不判其他候选未选。
- RecordDTO 使用 `dishes:[{dishId,dishNameSnapshot}]`，取消旧的单个 dishId/dishNameSnapshot。没有单独删一道菜的接口。

## A / C 协作

默认宿主已传入 C 的 `loadRecommendationHistory({tx,userId,now})`，在同一事务读取本人未删、允许推荐且非未来的记录。A 在总历史授权关闭时不调用它。

内部推荐历史每条仍代表一次记忆，携带 dishIds[]，不能展开成多条从而把一次多菜误计为多次复购。保留 A 旧单菜测试输入的 nullable dishId 兼容；生产 C 使用 dishIds。两次合格 MOCK_HISTORY 才形成可靠复购；SELECTED 不冒充真实订单，缺失明细不能推断新品。

## 迁移与验证

C 迁移为 `20261201010000_records`，仅在 A/B/D 表上追加 records 和 record_dishes，不重建或重复创建公共表。独立开发检查点中的旧宿主迁移已从整合树移除；不要把旧独立库当团队共享迁移库使用，已有本机数据先备份。

```sh
npm run check
npm test
npm run build
python scripts/check_local_references.py
```

`backend/src/modules/records/records.integration.test.ts` 验证真实 A 浏览 → B 加候选与多菜确认 → C 查询/编辑/整次删除，并验证推荐按次数而非菜数计算、禁用/软删/总授权、跨用户隔离和错误参数。记录独立测试还覆盖快照、类型聚合、分页、双连接并发、防重和数据库外键/CHECK。

另用本机 Chrome、临时数据库和实际前后端完成浏览/加菜/多菜确认/两次记忆/原因编辑/推荐开关/整次删除/重新进店检查，390px 无横向溢出。脚本和截图保存在忽略的 .local 下，不写开发库、不提交个人环境路径。

公共底座的 Fastify 4 / Zod 3 与测试工具仍有上游依赖审计告警；本次保留团队版本，没有为 C 接线跨大版本升级公共框架。

## 无人工操作的自动验收

本轮已通过真实 HTTP 18 项和真实浏览器12项场景，完整范围与证据见 [自动联调验收报告](自动联调验收报告.md)。根目录可执行 `npm run acceptance:http`、`npm run acceptance:browser` 复跑，均使用临时数据库，不要求用户手动点页面。

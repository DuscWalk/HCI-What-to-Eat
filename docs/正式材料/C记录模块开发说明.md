# C 记录模块：实现与交接

## 已确定的粒度

一次记忆 = 一家逻辑店铺 + 本次多道菜品。记录页先按店铺聚合，展开后看每次记忆和对应菜品。原因、推荐使用开关、删除均针对整次记忆，不把每道菜铺成独立记录，不把同店所有历史一起删除。SELECTED 是站内确认，不是真实订单。

records 保存本次记忆，record_dishes 保存菜品 ID 和名称快照。整次软删仅修改父记录；查询和推荐只从未删父记录装载明细，保留明细用于防重。没有提供单独删一道菜或修改历史选择事实的接口。

候选未选的**生成时机待后续 B/C 对齐**。本次实现其类型、查询、聚合、编辑与删除，用临时测试库中的最小输入验证，不自动判定、不开放任意创建历史接口，不交付 seed。

## 启动

要求 Node.js >=22.12，建议 Node.js 24（测试使用内置 node:sqlite）。在仓库根目录：

```sh
npm install
npm run db:migrate
npm run dev:backend
```

另开终端：

```sh
npm run dev:frontend
```

浏览器打开 `http://localhost:5173`，不要改为 IP 访问；默认允许的写请求 Origin 为这个地址。前端 /api/v1 经 Vite 同源代理到后端 3001。部署地址改变时，后端设置 APP_ORIGIN，并调整代理。页面自动调用 POST /session，使用 HttpOnly Cookie，不从 localStorage 读取用户或历史。

开发数据库为 backend/prisma/dev.db，不提交。默认空库显示空状态，不自动造历史。backend/src/app.ts 是独立运行的最小 A/D 集成宿主：会话、Origin、错误适配后续并入 D 的公共实现，不代表设置管理已完成。Shop/Dish/ShopListing 仅含 C 所需字段，A 后续追加迁移补全目录；不包含候选表和报价业务。

依赖锁定在根 package-lock.json；Prisma 6.19.3 的传递依赖 effect/deepmerge-ts 使用修补版本 overrides。

## 对 B：同事务写入

```ts
import { selectionTransaction, writeSelection } from './modules/records/records.service.js';

const result = await selectionTransaction(db, tx => writeSelection(tx, trustedUserId, {
  requestId, shopId, shopListingId: null, dishIds: selectedDishIds,
}));
// result = { record: RecordDTO, created: boolean }
// B 的 POST /selections：created 为 true 返回201，否则200。
```

若 B 已有事务编排，直接在其事务里调用 writeSelection(tx,...)，不另开内层事务。涉及候选计数/上限时，仍由 B 先获得契约要求的写锁，不能将这里的记录事务包装当作候选锁实现。

- dishIds 必填、非空、UUID、不重复且全部属于 shopId。仅传本次明确选择的菜，不把整店候选全推入。
- 服务端生成发生时间和名称快照，不接客户端快照或身份覆盖。
- userId+requestId 唯一；同店、同归一平台、同菜品集合重试返回原值，顺序无关。改店/平台/菜品集合409 REQUEST_ID_REUSED；同操作原记录已删410 RECORD_DELETED。
- 重试先于当前平台可用性检查；父记录和全部明细原子写入，失败一起回滚。
- selectionTransaction 对唯一冲突和数据库忙重跑整个回调，回调不能有 HTTP/通知等不可回滚副作用；有界重试耗尽503。
- 当前未实现 B 所属 POST /selections 和模拟平台反馈。记录页提供可选 `onChooseShop(shopId)` 回调；集成方传入 B 的选菜/确认流程后显示“重新选择这家店”，独立运行时不显示未接通按钮。不能直接重放历史菜品当新选择。

## 对 A：推荐可用历史

createRecordsService(db).recommendationHistory(trustedUserId) 返回本人未删且 useForRecommendation=true 的 RecordDTO[]。证据取 dishes[]，无明细退化到店铺级；SELECTED 只证明选过，不证明吃过。A/D 必须先判断总 history 授权，关闭时不调用此函数、不装载历史；C 不代 D 管总授权。

## 对 D：身份与共享请求

registerRecords(app,db) 依赖共享 hook 设置可信 req.userId，无有效会话先401，写操作先校验 Origin。C 所有读写同时限定 userId，其他用户记录与不存在均404。前端 records.api.ts 是小型 fetch 适配，D 提供共享请求层后合并，不另存历史权威状态。

## 验证

```sh
npm run check
npm test
npm run build
```

临时 SQLite 库执行实际迁移 SQL，通过真实 Prisma、Fastify inject 和两个数据库连接验证：

- 一次多菜写入、快照、乱序重试、菜品集合改变409、下架后成功操作仍能重试。
- 整次软删排除全部菜品，不影响同店另一次，重复删除204，旧请求不复活。
- 类型筛店不截断其他类型计数，跨平台合店，最新快照、排序和分页。
- 原因修改/清除、推荐禁用、参数校验、双会话隔离、Origin。
- 事务回滚、菜店复合外键、类型来源 CHECK、平台不可换绑、双连接并发防重。

结束移除临时库，不改开发数据库。另用本机 Chrome 和临时库验证空状态、多菜展开、原因保存、推荐开关及整次删除，390px 页面无横向溢出；浏览器检查脚本和截图在忽略的 .local 下，不作为公共工程依赖。跨模块联调仍待 A/B/D 实现，不以本模块验证替代。

## 手动验收

空库启动应能建立会话并显示空状态，切换类型正常。B 接入后确认同店两道菜，记录页只多一次记忆，展开显示两道菜。修改原因和推荐开关后刷新仍保持，删除后整次消失，同店其他次保留。两个独立 Cookie 会话互不可见。

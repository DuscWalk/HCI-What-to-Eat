# B：店铺选定模块

本模块负责 `POST /api/v1/selections` 的参数校验、当前平台可用性检查、requestId 防重和事务编排。记录表与记录持久化由 C 负责；B 不直接操作 records 表，也不建立第二套 selection 权威表。

## 目录与出口

- `selections.controller.ts`：选定路由、会话身份与 HTTP 201/200 响应。
- `selections.service.ts`：新操作校验、幂等重试与同事务记录调用。
- `selections.catalog.ts`：调用 A 的真实店铺查询并适配平台 listing 查询。
- `selections.schemas.ts`：选定请求和空查询参数校验。
- `selections.types.ts`：SelectionCatalog、SelectionRecords、SelectionInput 和 SelectionResult 等协作类型。
- `index.ts`：对外统一出口。
- `selections.test.ts`、`selections.controller.test.ts`：业务与 HTTP 检查。

目录 DTO 直接复用 A 的 [catalog 模块](../catalog/index.ts)，RecordDTO 引用 [contracts/records.ts](../../contracts/records.ts)。不从候选模块导入内部实现或类型。

## 应用接线

位于 `backend/src/` 的组合入口示例，`prisma` 与 C 的 `records` 由应用组合层提供；A 目录适配已内置：

```typescript
import { buildApp } from './app.js';
import { SelectionsService, createSelectionCatalog } from './modules/selections/index.js';

const app = buildApp({
  prisma,
  selections: { records },
});

const selections = new SelectionsService(prisma, createSelectionCatalog(), records);
const result = await selections.select(trustedUserId, {
  requestId, // 同次重试必须复用
  shopId,
  dishIds: selectedDishIds, // 非空、不重复、同店；本次明确选中的菜品
  shopListingId: null, // 可省略，不从候选推断
});
```

默认 buildApp 已注册选定并提供 C 的真实记录适配，不必显式注入。复用 A 的真实目录，不要求店铺已在候选中。测试仍可覆盖 catalog/records，也可设置 candidates:false 隔离候选路由：

```typescript
buildApp({
  prisma,
  // 候选默认使用 A 的真实目录；不需要额外配置。
  selections: { records },
});
```

原来的组合参数 `candidates: { catalog, records }` 已拆为上述两个独立配置。HTTP 路径、DTO 和错误码没有改变。单独注册 `selectionsController` 时不要重复父级 `/api/v1` prefix。

## A 的 SelectionCatalog

| 函数 | 返回与约束 |
| --- | --- |
| `getShop(tx, shopId)` | 当前完整 ShopDTO；不存在返回 null |
| `getShopListing(tx, listingId)` | 当前 ShopListingDTO；不存在返回 null |

`createSelectionCatalog` 已提供真实适配：getShop 调用 A 的 getShop，只把 NOT_FOUND 转为 null；getShopListing 只查询其 shopId，再通过 A 的 getShop 取得校验后的平台 DTO。所有读取使用传入事务，其他错误原样传播。新操作指定平台时，B 校验 listing 存在、属于该店且 AVAILABLE；不指定平台时只检查逻辑店存在。

## C 的 SelectionRecords

| 函数 | 返回与约束 |
| --- | --- |
| `findByRequestId(tx, userId, requestId)` | 返回 `{ record: RecordDTO, deletedAt: Date或null }` 或 null；必须按本人查询，包含软删记录，供 B 防重 |
| `createSelected(tx, input)` | input 为 `{userId, requestId, shop, shopListing, dishIds, now}`；同事务保存本次记忆及多菜明细，返回完整 RecordDTO |

C 落实 `(user_id, request_id)` 唯一约束，固定 SELECTED / USER_ACTION、服务端时间和店/菜名称快照。RecordDTO.dishes[] 保存本次多道菜；平台码从 listing 派生，不保存价格快照。菜品必须存在且同店。

两个函数都使用 B 传入的同一 Prisma 事务，不打开独立事务、不提交事务外副作用。写入失败应抛出异常，使同事务内容整体回滚；真实唯一冲突保留 Prisma `P2002`，由 B 在回滚后重新读取，不能先吞掉冲突或只返回通用成功。

B 先按当前用户与 requestId 找已有操作，再检查新操作的可用性。相同 payload 返回原记录 200；不同 payload（含换平台）409 REQUEST_ID_REUSED；同操作原记录已软删返回410 RECORD_DELETED。成功之后平台下架，重试仍返回原记录。新操作成功返回201。

## 当前边界

选定为一家店的一次多菜选择，不代表真实下单；不会清空候选或自动记其他候选未选。重试同时比较菜品集合，改菜品也409；未选生成时机仍待后续对齐。

A 目录和 C 的真实记录已接通，默认不使用测试 sink。records.integration.test.ts 覆盖真实确认→多菜记忆→修正/删除。B 的独立测试仍使用 test/support/decision.fixture.ts 中的事务替身，二者验证边界不同。

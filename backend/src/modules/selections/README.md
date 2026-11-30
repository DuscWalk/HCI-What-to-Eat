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
  shopListingId: null, // 可省略，不从候选推断
});
```

选定在提供 C 的 records 后注册，默认复用 A 的真实目录适配；不要求店铺已在候选中。测试可传入 `catalog` 替身覆盖适配，也可设置 `candidates: false` 只启用选定。如需同时启用两个模块：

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
| `createSelected(tx, input)` | input 为 `{userId, requestId, shop, shopListing, now}`；在传入事务内保存并返回完整 RecordDTO |

C 必须落实 `(user_id, request_id)` 唯一约束，固定 SELECTED / USER_ACTION、服务端时间和名称快照。不携带 dishId 时，dishId、dishNameSnapshot 均为 null。平台码由选定的店铺 listing 关联派生，不保存价格快照。

两个函数都使用 B 传入的同一 Prisma 事务，不打开独立事务、不提交事务外副作用。写入失败应抛出异常，使同事务内容整体回滚；真实唯一冲突保留 Prisma `P2002`，由 B 在回滚后重新读取，不能先吞掉冲突或只返回通用成功。

B 先按当前用户与 requestId 找已有操作，再检查新操作的可用性。相同 payload 返回原记录 200；不同 payload（含换平台）409 REQUEST_ID_REUSED；同操作原记录已软删返回410 RECORD_DELETED。成功之后平台下架，重试仍返回原记录。新操作成功返回201。

## 当前边界

选定默认是店铺级站内选择，不代表真实下单。不会清空候选，不会把其他候选自动记为未选，不写随机结果。菜品关联与未选形成时机仍由 B/C 后续对齐。

A 的真实店铺/平台查询已接通；C 的真实记录实现尚未接入。集成测试只替换 C 的写入端口，不能视为 C 已联调。测试记录 sink 仅存在于 `backend/test/support/decision.fixture.ts` 创建的临时库。默认服务不注入这个替身，不能把测试通过视为 C 模块或完整联调已完成。

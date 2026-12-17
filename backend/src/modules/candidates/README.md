# B：候选模块

本模块只负责菜品候选的查询、增删、上限、原子替换、清空、过期归一、平台选择与随机建议。

2026-12-16 起候选按分组存放：`/candidate-groups` 管分组的增删、改名、排序和组内每家店的下单平台，单菜接口可带 `?groupId=`（不带则落在用户第一个分组），份数与上限都按组计算；整组选定见 selections 的 `POST /selections/batch`。字段与错误码见 [接口契约](../../../../docs/正式材料/接口契约.md) 2026-12-16 说明。店铺确认位于同级 [selections](../selections/README.md)，两个模块均归 B。HTTP 路径与 v2 契约保持一致。

## 目录与出口

| 文件 | 职责 |
| --- | --- |
| `candidates.controller.ts` | `/candidates` 全组路由、会话身份读取和请求校验 |
| `candidates.service.ts` | 候选规则、事务编排与给 A/D 的业务函数 |
| `candidates.catalog.ts` | 连接 A 的真实目录与统一报价，不复制价格算法 |
| `candidates.schemas.ts` | 路径、分页、状态、替换与报价选择请求校验 |
| `candidates.types.ts` | CandidateDTO、CandidateStatus 与 CandidateCatalog 交接接口 |
| `index.ts` | 对外导出的服务、Controller 和类型 |
| `candidates.test.ts` | Service、状态、事务与并发检查 |
| `candidates.controller.test.ts` | HTTP、模块独立注册、Cookie 隔离及设置联动检查 |
| `candidates.migration.test.ts` | 从已有 D 数据库升级并保留数据 |
| `candidates.groups.test.ts` | 分组、同菜多组、按组上限、店铺平台与整组选定 |

跨模块通过 `index.ts` 导入。目录与报价 DTO 直接复用 A 的 [catalog 模块](../catalog/index.ts)；不在候选和选定模块分别定义。`contracts/catalog.ts` 仅保留兼容类型转导出，没有第二套字段定义。B 的固定输入与记录替身集中于 `backend/test/support/decision.fixture.ts`，不参与生产构建。

## 应用接线

下面代码示意位于 `backend/src/` 的组合入口，`prisma` 和可信身份由调用方提供，不是独立启动脚本：

```typescript
import { buildApp } from './app.js';
import { CandidatesService, createCandidateCatalog } from './modules/candidates/index.js';

const app = buildApp({
  prisma,
  // 默认已注册候选接口，并使用 A 的真实目录。
});

const candidates = new CandidatesService(prisma, createCandidateCatalog());
await candidates.add(trustedUserId, dishId); // A：加入候选
await candidates.clear(trustedUserId);       // D：手动清空
```

默认服务已经使用 A 的真实目录注册候选接口，不需要 C 的记录实现，也不会顺带注册 `/selections`。测试仍可传入 `candidates: {catalog}` 覆盖目录，或者传 `candidates: false` 禁用候选路由。`buildApp` 自动把候选过期归一接入 D 的上限更新事务；额外的 `onBeforeCandidateLimitChange` 回调仍在同一事务中执行。

单独注册 `candidatesController` 时使用一次 `/api/v1` prefix。若使用 D 的设置服务，须在其既有写事务内调用 `candidates.beforeLimitChange(tx, change)`，不要嵌套事务。所有跨模块调用只接受服务端可信身份；HTTP 身份来自 D 的 Cookie 会话。

## 交接接口

`createCandidateCatalog` 已实现 `CandidateCatalog` 适配，所有读取使用 B 传入的同一事务：

| 函数 | 返回与约束 |
| --- | --- |
| `getDish(tx, dishId)` | 当前完整 DishDTO；菜品不存在返回 null。必须复用 A 的 `resolveDishOffers`，包括不可用、未知和无效报价，不能只返回可购买报价 |
| `getOfferDishId(tx, offerId)` | 报价对应的逻辑菜品 ID；报价不存在返回 null，用于区分不存在与错菜报价 |

其中 `getDish` 调用 A 的 `getDish`（内部使用统一报价解析），只将其 NOT_FOUND 转为 null；其他错误原样传播。`getOfferDishId` 只查询报价所属菜品 ID，不读取或计算价格。B 不自行读取价格列或复制报价公式。没有报价不等于菜品不存在，不排除该菜的 ACTIVE 候选或随机资格。

D 复用 B 的 `clear` 和 `beforeLimitChange`。候选状态/计数变更与设置更新共用 `runSqliteWriteTransaction`：先取得 SQLite 写锁，再归一过期、读取配置与计数、校验及写入。降低上限不删除旧候选，满额或降低上限后仍超额时允许一换一。

## HTTP 与政策边界

所有路径带 `/api/v1` 前缀：

- `GET /candidates`、`GET /candidates/random`。
- `PUT /candidates/:dishId`、`PATCH /candidates/:dishId`。
- `DELETE /candidates/:dishId`、`DELETE /candidates`。
- `POST /candidates/:dishId/restore`、`POST /candidates/replace`。

请求校验与错误码以正式 v2 契约为准。随机仅从本人 ACTIVE 逻辑菜品中均匀抽取，不按报价数加权，不写记录或自动选定。报价改价/下架保留 chosenListingId，不静默切平台。

保留与恢复政策仍未配置：能力位为 false，恢复返回 `409 CANDIDATE_POLICY_PENDING`。已有 expiresAt 到期时仍会归一为 EXPIRED。B/C 尚未约定候选未选形成时机，当前不会自动生成未选记录。

## 验证与集成状态

在 `backend/` 执行：

```sh
npm run prisma:generate
npm run typecheck
npm run build
npm test
```

B 的测试辅助代码创建忽略的 `.npm-cache/` 和独立临时 SQLite 文件，不运行 seed。Windows Codex 沙箱的运行环境说明见 [后端 README](../../../README.md)。

A 合并后，Shop/Dish/ShopListing/DishListing 模型、目录迁移、约束与触发器统一使用 A 的版本。B 原来尚未合并主线的 `20261201000100_candidates_catalog_contract` 已收窄为只创建 candidates 表及其约束/索引，不再重复创建目录表。已验证空库、D 旧库和已有 A 目录数据的升级。

如果本机已应用旧版 B 的混合迁移，请使用新的独立本地 SQLite 文件进行本次联调，不要直接把旧 B 迁移历史当作 A 的迁移历史。现有数据库没有被自动迁移、重置或清空。

A 的真实目录、B 的候选前后端与 C 的真实记录已经接通。candidates.catalog.integration.test.ts 验证目录/推荐→候选、报价与设置隔离；records.integration.test.ts 验证多菜确认→记录→修正/删除。默认 server 不使用记录替身，前端连接模式使用服务端候选，不另存内存权威状态。候选保留/恢复政策与未选生成仍按未定边界处理。

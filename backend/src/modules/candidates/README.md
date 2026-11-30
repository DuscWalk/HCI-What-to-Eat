# B：候选模块

本模块只负责菜品候选的查询、增删、上限、原子替换、清空、过期归一、平台选择与随机建议。店铺确认位于同级 [selections](../selections/README.md)，两个模块均归 B。HTTP 路径与 v2 契约保持一致。

## 目录与出口

| 文件 | 职责 |
| --- | --- |
| `candidates.controller.ts` | `/candidates` 全组路由、会话身份读取和请求校验 |
| `candidates.service.ts` | 候选规则、事务编排与给 A/D 的业务函数 |
| `candidates.schemas.ts` | 路径、分页、状态、替换与报价选择请求校验 |
| `candidates.types.ts` | CandidateDTO、CandidateStatus 与 CandidateCatalog 交接接口 |
| `index.ts` | 对外导出的服务、Controller 和类型 |
| `candidates.test.ts` | Service、状态、事务与并发检查 |
| `candidates.controller.test.ts` | HTTP、模块独立注册、Cookie 隔离及设置联动检查 |
| `candidates.migration.test.ts` | 从已有 D 数据库升级并保留数据 |

跨模块通过 `index.ts` 导入。目录与报价 DTO 从 [contracts/catalog.ts](../../contracts/catalog.ts) 引用；不在候选和选定模块分别复制。B 的固定输入与记录替身集中于 `backend/test/support/decision.fixture.ts`，不参与生产构建。

## 应用接线

下面代码示意位于 `backend/src/` 的组合入口，`prisma`、`candidateCatalog` 和可信身份由调用方提供，不是独立启动脚本：

```typescript
import { buildApp } from './app.js';
import { CandidatesService } from './modules/candidates/index.js';
import type { CandidateCatalog } from './modules/candidates/index.js';

const app = buildApp({
  prisma,
  candidates: { catalog: candidateCatalog },
});

const candidates = new CandidatesService(prisma, candidateCatalog);
await candidates.add(trustedUserId, dishId); // A：加入候选
await candidates.clear(trustedUserId);       // D：手动清空
```

候选注册只需要 A 的 `CandidateCatalog`，不需要 C 的记录实现，也不会顺带注册 `/selections`。`buildApp` 自动把候选过期归一接入 D 的上限更新事务；额外的 `onBeforeCandidateLimitChange` 回调仍在同一事务中执行。

单独注册 `candidatesController` 时使用一次 `/api/v1` prefix。若使用 D 的设置服务，须在其既有写事务内调用 `candidates.beforeLimitChange(tx, change)`，不要嵌套事务。所有跨模块调用只接受服务端可信身份；HTTP 身份来自 D 的 Cookie 会话。

## 交接接口

A 实现 `CandidateCatalog` 中的两个函数：

| 函数 | 返回与约束 |
| --- | --- |
| `getDish(tx, dishId)` | 当前完整 DishDTO；菜品不存在返回 null。必须复用 A 的 `resolveDishOffers`，包括不可用、未知和无效报价，不能只返回可购买报价 |
| `getOfferDishId(tx, offerId)` | 报价对应的逻辑菜品 ID；报价不存在返回 null，用于区分不存在与错菜报价 |

二者必须使用传入事务；B 不自行读取价格列或复制报价公式。没有报价不等于菜品不存在，不排除该菜的 ACTIVE 候选或随机资格。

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

本次目录整理不修改 schema 或迁移。已有迁移包含候选外键所需目录结构，仍待 A 审核并与其迁移顺序对齐；若 A 已有相同目录表，需调整本分支尚未合并的迁移，不能重复建表。

A 的真实目录与 C 的真实记录实现仍待接入。默认 `server.ts` 不注入测试替身；只有显式配置对应模块才注册接口。独立测试通过不代表四人全流程联调或 PR 合并完成。

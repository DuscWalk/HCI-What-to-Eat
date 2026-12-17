# B 候选页面与调用交接

本阶段交付 B 页面及请求适配，跨模块整合与真实记录写入联调另行进行。现有两个应用入口暂时保留，不在本阶段统一导航。

2026-12-16：候选页改为按分组展示。组里每家店在每个平台上各算一项（一项就是一单），可按平台筛选、按送达时间或价格排序；点某项的“选这家”调用 `confirmSelection` 记一条“最终选定”，不弹提示（排序与估价见 `groupPlan.ts`）。列出的能点的项里，送达最快、估价最低的分别标“最快”“最便宜”（`offerMarks`）。`CandidatesPage` 新增可选的 `groupId` / `onGroupChange`，与首页的“当前分组”保持一致。下表中的单菜函数都多了可选的 `groupId` 参数，另有 `fetchCandidateGroups`、`createCandidateGroup`、`renameCandidateGroup`、`deleteCandidateGroup`、`clearCandidateGroup`。

## 页面入口

```tsx
import { CandidatesPage } from './pages/CandidatesPage';

<CandidatesPage onHome={() => setActiveTab('home')} />
```

调用方负责先通过共享 `ensureSession()` 建立会话，再挂载页面。`onHome` 由所在应用提供，用于返回首页；B 不要求调用方跳转到 `/preview`。页面挂载时读取候选和设置，消费 candidateLimit 与 showRandom。数据由服务端维护，不使用 localStorage。

## 对其他模块开放的请求适配

从 `src/api/candidates.ts` 导入，下列函数已经包含 `/api/v1` 前缀处理与 Cookie 请求；调用方不要自行传 userId。共享错误类型为 `src/api/http.ts` 的 `ApiError`，展示信息可使用 `requestMessage`。

| 函数 | HTTP | 用途 |
| --- | --- | --- |
| `fetchCandidates(status = 'ACTIVE')` | GET /candidates | 读取候选；遍历分页，保留服务端顺序及能力位 |
| `addCandidate(dishId)` | PUT /candidates/:dishId | 首页、推荐逐道加入 |
| `chooseCandidateOffer(dishId, chosenListingId)` | PATCH /candidates/:dishId | 选择菜品报价 ID；null 清除显式选择 |
| `removeCandidate(dishId)` | DELETE /candidates/:dishId | 移除一道候选 |
| `replaceCandidate(fromDishId, toDishId)` | POST /candidates/replace | 满额时原子替换 |
| `restoreCandidate(dishId)` | POST /candidates/:dishId/restore | 撤销用户自己的移除（右上角撤销按钮，经 `candidateUndo.ts`） |
| `randomCandidate()` | GET /candidates/random | 返回 `{item}`；null 表示无有效候选，不写记录 |
| `confirmSelection(input)` | POST /selections | 店铺确认；input 为 requestId、shopId、shopListingId、非空 dishIds |

清空复用 `src/api/profile.ts` 的 `clearCandidates()`，对应无请求体的 DELETE /candidates。当前 Candidate / CandidateDish / Offer 类型只声明页面消费的 DTO 字段子集；完整字段以正式接口契约为准。

```ts
import { addCandidate, fetchCandidates } from './api/candidates';

try {
  await addCandidate(dishId);
  const latest = await fetchCandidates();
  // 用 latest 更新调用方显示；只有服务端成功后才能显示已加入。
} catch (error) {
  // 保留原列表；ApiError.code === 'CANDIDATE_LIMIT_REACHED' 时提供替换入口。
}
```

报价 chosenListingId 是菜品 offer 的 ID；店铺确认 shopListingId 是店铺平台 listing 的 ID，两者不能互换。店铺确认默认不指定平台，不从候选推断。一次确认生成一个 requestId，同一 payload 的失败重试复用它；重新开始确认或修改 payload 使用新的 requestId。成功后保留候选，不自动给其余候选生成未选记录。

## 当前验证边界

默认后端已接入 C 真实记录。确认弹窗明确勾选同店本次菜品，默认只勾点击的那道；改菜品或平台生成新 requestId，失败重试复用原标识。确认后可通过 onRecords 导航到记录页。保留能力位仍为 false，恢复能力位自 2026-12-16 起为 true。前端单元测试使用网络替身，真实闭环另见 C 集成测试和浏览器验收。

运行检查：

```sh
npm --prefix frontend run typecheck
npm --prefix frontend run build
npm --prefix frontend test
```

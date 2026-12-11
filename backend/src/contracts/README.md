# B 的跨模块 DTO 出口

目录与报价字段以 A 的 catalog 模块为准。B 的候选和选定模块直接引用其 DTO；`catalog.ts` 只转导出 A 的类型以兼容原有导入路径，不再定义 Shop/Dish/Offer 等字段，也没有价格算法。

`records.ts` 保留 B 消费的 RecordDTO 契约声明，记录业务由 C 实现；接入 C 时需要统一双方出口。B 的 SelectionRecords 端口位于 `modules/selections`，不在这里实现记录持久化。

候选的 CandidateCatalog 由 `createCandidateCatalog` 适配 A 的实际查询；选定的 SelectionCatalog 由 `createSelectionCatalog` 适配。两者均使用调用方传入的 Prisma 事务，不通过 HTTP 调用自己，也不复制报价规则。完整接线见候选和选定模块的 README。

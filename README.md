<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="frontend/public/chopick-dark.svg">
    <img src="frontend/public/chopick.svg" alt="筷选 Chopick" width="273" height="60">
  </picture>
</h1>

南京大学《人机交互课程》小组项目，帮助用户浏览餐饮选项、比较候选并记录用餐选择。

## 资料导航

C 记录模块的启动、验证及 A/B/D 交接见 [C记录模块开发说明](docs/正式材料/C记录模块开发说明.md)。一次记忆保存一家店的多道菜品，按整次编辑和删除。

| 内容 | 位置 | 使用说明 |
| --- | --- | --- |
| 个人外卖访谈执行稿 | [访谈提纲](docs/正式材料/访谈提纲.md) | 当前整理的正式材料 |
| 文献阅读总结 | [Markdown 版](docs/文献/人机交互文献总结.md) · [Word 版](docs/文献/人机交互文献总结.docx) | Markdown 为可协作编辑的正文，Word 为阅读和交付版本 |
| 文献书目信息 | [文献索引](docs/文献/人机交互文献索引.csv) | 保留 DOI、公开链接和阅读范围 |

## 协作方式

- `main`：经小组确认的阶段成果。
- `develop`：日常协作与材料整合。
- `docs/<成员>-<主题>`、`feature/<成员>-<主题>`、`fix/<成员>-<主题>`：从 `develop` 创建的任务分支，通过 PR 合并回 `develop`。
- 阶段验收后，通过 PR 将 `develop` 合并到 `main`。

具体命令与提交约定见 [协作指南](CONTRIBUTING.md)。

## 开发与验证

依次参阅[后端启动与验证](backend/README.md)和[前端启动与验证](frontend/README.md)。页面操作见[首页联调说明](frontend/src/preview/README.md)。

## 资料边界

仓库保存可供小组共享的材料。个人文献库定位信息、绝对文件路径、账户配置、原始录音、联系方式和未脱敏的访谈记录保留在仓库外，或存放在已忽略的 `.local/`、`private/`、`data/raw/` 目录。

文献索引使用 DOI 和公开原文链接定位资料。提交前运行 `python scripts/check_local_references.py`；GitHub 也会自动检查提交中的本机路径和文献管理器内部链接。

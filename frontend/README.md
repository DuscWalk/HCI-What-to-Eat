# 前端启动与验收

使用 Node.js 18.20.8。先按[后端说明](../backend/README.md)启动 `127.0.0.1:3000`，后端 `ALLOWED_ORIGINS` 保持 `http://localhost:5173`。然后在 `frontend/` 运行：

```sh
npm ci
npm run dev
```

在浏览器打开 `http://localhost:5173`。Vite 同源转发 `/api`，保留浏览器发出的 Origin；前端请求通过 HttpOnly Cookie 复用匿名会话。

默认进入个性化页。修改标签、推荐或授权设置后刷新，应看到服务端保存值。候选保留不可选；清空走 B 的正式接口，接口未挂载时显示失败。首页、候选、记录目前只预留导航位置。

```sh
npm run typecheck
npm run build
npm test
```

其他页面从 `src/api` 导入共享请求函数与类型。传入 `/me/settings` 这样的模块路径，不重复添加 `/api/v1`；对于 204 接口使用 `apiRequest<void>`。

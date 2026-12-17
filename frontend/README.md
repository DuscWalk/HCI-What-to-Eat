# 前端启动与验收

使用 Node.js 18.20.8。先按[后端说明](../backend/README.md)启动 `127.0.0.1:3000`，后端 `ALLOWED_ORIGINS` 保持 `http://localhost:5173`。然后在 `frontend/` 运行：

```sh
npm ci
npm run dev
```

在浏览器打开 `http://localhost:5173`。Vite 同源转发 `/api`，保留浏览器发出的 Origin；前端请求通过 HttpOnly Cookie 复用匿名会话。

`/` 默认进入首页，`/preview` 也可以打开同一应用。底部导航可切换首页、候选、记录和个性化。修改标签、推荐或授权设置后，可在个性化页查看服务端保存的值。

首页、商家详情和“帮我选”需要本地后端与数据库。请先按后端说明执行迁移、导入演示目录并启动服务。若默认端口已被占用，可运行 `npm run dev -- --host 127.0.0.1 --port 5174`，打开 `http://127.0.0.1:5174/`，同时将该地址加入后端 `ALLOWED_ORIGINS`。首页搜索、分类、排序及推荐分批由后端处理，页面读取数据库中的虚构商家和菜品，断开后端时显示失败与重试。图片来源见[联调说明](src/preview/README.md)。

```sh
npm run typecheck
npm run build
npm test
```

其他页面从 `src/api` 导入共享请求函数与类型。传入 `/me/settings` 这样的模块路径，不重复添加 `/api/v1`；对于 204 接口使用 `apiRequest<void>`。

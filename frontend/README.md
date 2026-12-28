# 前端启动与验收

使用 Node.js 18.20.8。先按[后端说明](../backend/README.md)启动 `127.0.0.1:3000`，后端 `ALLOWED_ORIGINS` 保持 `http://localhost:5173`。然后在 `frontend/` 运行：

```sh
npm ci
npm run dev
```

打开 `http://localhost:5173/` 或 `http://localhost:5173/preview`。两个入口运行同一个应用。Vite 同源转发 `/api`，保留请求的 Origin。

电脑投屏时可打开 `http://localhost:5173/?demo=phone`。宽窗口会居中显示手机边框，窄于 620 像素时会自动铺满窗口。调整窗口宽度时可以继续操作当前页面。仅供页面展示。

若端口已被占用，可运行 `npm run dev -- --host 127.0.0.1 --port 5174`，同时将 `http://127.0.0.1:5174` 加入后端的 `ALLOWED_ORIGINS`。页面操作和图片来源见[首页联调说明](src/preview/README.md)。

```sh
npm run typecheck
npm run build
npm test
```

其他页面从 `src/api` 导入共享请求函数与类型。传入 `/me/settings` 这样的模块路径，不重复添加 `/api/v1`；对于 204 接口使用 `apiRequest<void>`。

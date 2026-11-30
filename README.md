# Travel Atlas

个人旅行规划平台。前端 `web/`（React + TypeScript + Vite + Tailwind），后端 `server/`（Node + Hono + SQLite）。

## 运行（开两个终端）

```bash
# 终端 1：后端  → http://localhost:8787
cd server
npm run dev

# 终端 2：前端  → http://localhost:5173
cd web
npm run dev
```

前端通过 Vite 代理把 `/api` 转发到后端，API 密钥只保存在 `server/.env`，浏览器拿不到。

## 配置 API 密钥

复制 `server/.env.example` 为 `server/.env`，按文件里的链接注册免费账号后填入密钥。没有填写的数据源会显示"未配置"，不会用假数据代替。

## 检查

```bash
cd server && npm test && npm run typecheck
cd web && npm run build
```

## 数据

数据库和上传的照片保存在 `server/data/`（已加入 .gitignore）。备份这个文件夹即可保留全部数据。

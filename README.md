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

## 放到网上（让朋友也能用，免费、不用信用卡）

Travel Atlas 跑在这台电脑上，用 ngrok 的免费账号给它一个固定的公开网址。电脑要开着、程序要运行，朋友才能打开。

### 第一次设置（约 10 分钟）

1. 到 https://ngrok.com 用邮箱免费注册（不用信用卡）。
2. 下载 Windows 版 ngrok，解压后把 `ngrok.exe` 放到一个固定的文件夹，并把这个文件夹加入系统 PATH（或者直接放进 `C:\Windows`）。
3. 在 ngrok 网站的 **Your Authtoken** 页面复制命令，在终端里运行一次：`ngrok config add-authtoken 你的token`（token 只保存在你自己电脑上，不要发给别人）。
4. 在 ngrok 网站的 **Domains** 页面可以看到你的免费固定网址（例如 `xxxx.ngrok-free.app`），每次启动都是同一个。
5. （建议）在 `server/.env` 加一行 `SIGNUP_CODE=你自己定的注册码`。设置后，只有拿到注册码的人才能注册；你自己的账号不受影响。
6. 在 `server/.env` 加一行 `APP_URL=https://你的网址.ngrok-free.app`（第 4 步看到的网址）。这样你在本机用 localhost 打开时，生成的邀请链接也是朋友能打开的网址。

### 每次启动

1. 先关掉开发用的两个终端（`npm run dev`），因为正式模式也用 8787 端口。
2. 双击项目根目录的 **`start-travel-atlas.bat`**。它会：打包网页 → 打开 ngrok 隧道窗口 → 启动服务器（停掉会自动重启）。
3. 自己在这台电脑上用 http://localhost:8787 打开；朋友用你的 ngrok 网址打开，注册（需要的话填注册码）就能用。

### 开机自动启动（可选）

按 `Win + R` 输入 `shell:startup` 回车，把 `start-travel-atlas.bat` 的**快捷方式**放进去。另外在 Windows 设置里把"睡眠"改成"从不"，否则电脑睡着时朋友打不开。

### 需要知道的

- 免费 ngrok：访客第一次打开会看到一个 ngrok 提示页，点 **Visit Site** 即可（同一浏览器 7 天内不再出现）；每月约 2 万次请求、1 GB 流量，自己和几个朋友用足够（景点照片直接从 Wikimedia 加载，不占这个流量）。
- 数据库每天自动备份一份到 `server/data/backups/`，保留最近 7 天；管理员也可以在「数据与备份」页手动导出。
- 和朋友一起编辑：在行程页点「共享」，生成「可编辑」或「只能查看」的链接，用 WhatsApp / 微信发给朋友。朋友打开链接、注册或登录后就加入了这个行程（用链接注册不需要注册码）。链接 14 天有效，可以随时关闭或换新。
- 管理员（第一个账号）可以在「数据与备份」页看到所有账号，必要时删除。
- 规划、AI 对话和回忆是个人的，只有自己能看到；行程只有被邀请的人能看到。

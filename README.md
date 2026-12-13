# 寻鹿 SeekOffer 网站

本分支 `codex/site-architecture` 是网站与 Cloudflare Worker 的统一候选源码。它不是线上部署回执。前端为 Next.js 静态导出；动态请求由 Worker 处理，业务数据在 D1，身份由 Clerk 验证。无需 Supabase 或 CloudBase 网站配置。

- [架构、模块职责与变更路径](docs/site-architecture.md)
- [Worker 发布规则、读预算与故障处理](workers/seekoffer-api/PRODUCTION.md)
- [路由清单](lib/site-pages.json) · [共享接口约定](lib/site-contract.ts) · [后台权限](lib/admin-policy.ts)

## 本地启动

在此目录使用 Node.js 24 和 npm。完整浏览器检查需要已安装的 Chrome、Edge 或 Chromium；无法自动发现时设置 `CHROME_BIN` 指向浏览器程序。

```sh
npm ci
npm ci --prefix workers/seekoffer-api
npm run check:release
npm start
```

打开 [本地网站](http://127.0.0.1:3303/)。预览依赖刚校验过的 `.next-web`，运行时在 `127.0.0.1:8787` 启动临时 Worker 和 D1。停止后临时库不保留。无需填入密钥，也不要复制生产环境文件。浏览器的本机缓存和草稿独立于临时库。预览不提供真实账号、真实购买、填表授权或外部消息发送。

本地检查和预览共用 8787 端口，不要同时启动。已改动源码、公开配置或导出文件时，先停预览并重新构建。日常编辑可在预览运行时另开终端执行 `npm run dev`，使用 127.0.0.1:3000 的热更新页面和同一个本地 API。开发目录为 `.next-web-dev`。

## 验证命令

| 命令 | 覆盖范围 |
| --- | --- |
| `npm test` | 网站契约、组件逻辑、通知导入与传输测试 |
| `npm run check:api` | Worker 类型、鉴权、预算、数据、支付、填表绑定等套件和正式入口 dry run |
| `npm run build` | 校验下载包与路由，构建网站，检查静态导出和首屏大小，写入构建摘要 |
| `npm run check:site` | 网站类型检查、lint、测试、后台审计、API 套件与网站构建 |
| `npm run test:browser` | 对已通过构建校验的导出，运行本机隔离浏览器流程 |
| `npm run check:release` | `check:site` + `test:browser`，提交网站改动前的完整入口 |

仅测试入口使用合成账号和订单。构建摘要保存在 `artifacts/web-build/verified.json`，浏览器截图保存在 `artifacts/site-browser/`，均不进仓库和站点。网站检查不等于桌面端打包、微信发布、线上身份验收、真实支付或正式数据迁移。线上发布需另行确认。
